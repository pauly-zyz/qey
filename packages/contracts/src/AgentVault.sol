// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ERC721Holder} from "@openzeppelin/contracts/token/ERC721/utils/ERC721Holder.sol";
import {ERC1155Holder} from "@openzeppelin/contracts/token/ERC1155/utils/ERC1155Holder.sol";

import {OperationLib} from "./libraries/OperationLib.sol";
import {Policy} from "./libraries/Policy.sol";
import {WotsAuth} from "./crypto/WotsAuth.sol";
import {KeysetMerkle} from "./crypto/KeysetMerkle.sol";
import {IFeeManager} from "./interfaces/IFeeManager.sol";
import {IVaultFactory} from "./interfaces/IVaultFactory.sol";

/// @title AgentVault
/// @notice Smart-contract wallet for an AI agent. Every operation is authorized by a one-time
///         WOTS+ signature (hash-based) from a Merkle-committed keyset; agent operations must also
///         satisfy the owner's Policy. Owner administration uses a separate owner keyset. An
///         optional ECDSA guardian may only freeze the vault.
/// @dev Non-upgradeable, no delegatecall. Deployed by VaultFactory via CREATE2 and initialized in
///      the same transaction. Specification: docs/CRYPTO.md, docs/SECURITY.md.
contract AgentVault is ReentrancyGuard, ERC721Holder, ERC1155Holder {
    using SafeERC20 for IERC20;
    using Policy for Policy.State;

    // ------------------------------------------------------------------ constants

    uint8 public constant OP_AGENT_CALL = 1;
    uint8 public constant OP_OWNER_REFILL = 16;
    uint8 public constant OP_OWNER_REVOKE = 17;
    uint8 public constant OP_OWNER_SET_POLICY = 18;
    uint8 public constant OP_OWNER_WITHDRAW = 19;
    uint8 public constant OP_OWNER_UNFREEZE = 20;
    uint8 public constant OP_OWNER_ROTATE_OWNER_KEYSET = 21;
    uint8 public constant OP_OWNER_SET_GUARDIAN = 22;
    uint8 public constant OP_OWNER_CALL = 23;

    uint8 public constant KIND_OWNER = 1;
    uint8 public constant KIND_AGENT = 2;

    /// @notice Bytes of revert data kept in events for failed agent calls.
    uint256 internal constant MAX_RETURN_BYTES = 256;

    // ------------------------------------------------------------------ types

    struct Keyset {
        bytes32 root;
        uint8 height;
        uint8 kind;
        bool revoked;
        uint32 used;
    }

    /// @notice Parameters for registering a keyset (refill / rotation / initialization).
    struct KeysetParams {
        bytes32 root;
        uint8 height;
    }

    /// @notice Initial policy, applied at creation.
    struct PolicyParams {
        Policy.Config config;
        Policy.TokenLimitUpdate[] limits;
        Policy.AllowUpdate[] allows;
    }

    // ------------------------------------------------------------------ storage

    /// @notice Factory that deployed this vault (fee manager and guarded-launch settings).
    address public immutable factory;

    bool public initialized;
    bool public frozen;
    address public guardian;
    uint256 public ownerKeysetId;
    uint256 public activeAgentKeysetId;
    uint256 public nextKeysetId;

    mapping(uint256 keysetId => Keyset) internal _keysets;
    mapping(uint256 keysetId => mapping(uint256 word => uint256 bits)) internal _usedBitmap;
    Policy.State internal _policy;

    // ------------------------------------------------------------------ events

    event Initialized(uint256 ownerKeysetId, uint256 agentKeysetId, address indexed guardian);
    event KeysetRegistered(uint256 indexed keysetId, uint8 indexed kind, bytes32 root, uint8 height);
    event KeysetRevoked(uint256 indexed keysetId);
    event LeafUsed(uint256 indexed keysetId, uint256 indexed leafIndex);
    event AgentOpExecuted(
        uint256 indexed keysetId,
        uint256 indexed leafIndex,
        address indexed target,
        uint256 value,
        bytes4 selector,
        bool success,
        bytes returnData
    );
    event OwnerOpExecuted(uint256 indexed keysetId, uint256 indexed leafIndex, uint8 indexed opType);
    event RelayerPaid(address indexed relayer, uint256 amount);
    event Frozen(address indexed by);
    event Unfrozen();
    event GuardianSet(address indexed guardian);
    event Withdrawn(address indexed token, address indexed to, uint256 amount);
    event Received(address indexed from, uint256 amount);

    // ------------------------------------------------------------------ errors

    error NotFactory();
    error AlreadyInitialized();
    error NotGuardian();
    error VaultFrozen();
    error InvalidOpType(uint8 opType);
    error WrongKeyset(uint256 keysetId);
    error KeysetIsRevoked(uint256 keysetId);
    error Expired(uint256 deadline);
    error InvalidSignature();
    error LeafAlreadyUsed(uint256 keysetId, uint256 leafIndex);
    error RelayerFeeTooHigh(uint256 fee, uint256 max);
    error RelayerPaymentFailed();
    error SelfCall();
    error InvalidKeysetParams();
    error UnexpectedKeysetId(uint256 expected, uint256 actual);
    error LastOwnerLeafReserved();
    error InsufficientGas();
    error OwnerCallFailed(bytes returnData);
    error TransferFailed();
    error DepositCapExceeded(uint256 balance, uint256 cap);
    error FeeTooHigh(uint256 fee, uint256 maxFee);

    // ------------------------------------------------------------------ construction

    constructor() {
        factory = msg.sender;
    }

    /// @notice One-time initialization by the factory in the deployment transaction.
    function initialize(
        KeysetParams calldata ownerKeyset,
        KeysetParams calldata agentKeyset,
        address guardian_,
        PolicyParams calldata policy
    ) external {
        if (msg.sender != factory) revert NotFactory();
        if (initialized) revert AlreadyInitialized();
        initialized = true;
        nextKeysetId = 1;

        ownerKeysetId = _registerKeyset(ownerKeyset, KIND_OWNER);
        if (agentKeyset.root != bytes32(0)) {
            activeAgentKeysetId = _registerKeyset(agentKeyset, KIND_AGENT);
        }
        guardian = guardian_;
        if (guardian_ != address(0)) emit GuardianSet(guardian_);
        _policy.apply_(policy.config, policy.limits, policy.allows);
        emit Initialized(ownerKeysetId, activeAgentKeysetId, guardian_);
    }

    // ------------------------------------------------------------------ agent operations

    /// @notice Executes an agent call authorized by one agent-keyset leaf and the policy.
    /// @dev Order: authenticate -> mark leaf used -> policy accounting -> call -> pay relayer.
    ///      Policy violations revert (relayers simulate first). A failing target call does NOT
    ///      revert: the leaf stays consumed, spend accounting is rolled back, the relayer is paid.
    /// @param op Signed operation (opType must be OP_AGENT_CALL).
    /// @param signature WOTS+ signature (2144 bytes).
    /// @param proof Merkle authentication path of the leaf.
    /// @param relayerFee Native token requested by msg.sender, <= min(op.maxRelayerFee, policy.maxRelayerFee).
    function executeAgentOp(
        OperationLib.Operation calldata op,
        bytes calldata signature,
        bytes32[] calldata proof,
        uint256 relayerFee
    ) external nonReentrant returns (bool success) {
        if (frozen) revert VaultFrozen();
        _policy.checkActive();
        if (op.opType != OP_AGENT_CALL) revert InvalidOpType(op.opType);
        uint256 keysetId = activeAgentKeysetId;
        if (keysetId == 0 || op.keysetId != keysetId) revert WrongKeyset(op.keysetId);

        _authenticateAndConsume(op, signature, proof);

        uint256 maxFee = _min(op.maxRelayerFee, _policy.config.maxRelayerFee);
        if (relayerFee > maxFee) revert RelayerFeeTooHigh(relayerFee, maxFee);
        if (op.target == address(this)) revert SelfCall();

        success = _executeAgentCall(op);
        _payRelayer(relayerFee);
    }

    // ------------------------------------------------------------------ owner operations

    /// @notice Executes an owner administration operation authorized by one owner-keyset leaf.
    /// @dev Allowed while frozen (the owner must be able to recover). The last unused owner leaf may
    ///      only be spent on OP_OWNER_ROTATE_OWNER_KEYSET so the vault can never lose its admin.
    function executeOwnerOp(
        OperationLib.Operation calldata op,
        bytes calldata signature,
        bytes32[] calldata proof,
        uint256 relayerFee
    ) external nonReentrant {
        uint8 t = op.opType;
        if (t < OP_OWNER_REFILL || t > OP_OWNER_CALL) revert InvalidOpType(t);
        if (op.keysetId != ownerKeysetId) revert WrongKeyset(op.keysetId);
        if (relayerFee > op.maxRelayerFee) revert RelayerFeeTooHigh(relayerFee, op.maxRelayerFee);

        Keyset storage ks = _authenticateAndConsume(op, signature, proof);
        if (ks.used == (uint256(1) << ks.height) && t != OP_OWNER_ROTATE_OWNER_KEYSET) {
            revert LastOwnerLeafReserved();
        }

        if (t == OP_OWNER_REFILL) {
            _ownerRefill(op.data);
        } else if (t == OP_OWNER_REVOKE) {
            _revoke(abi.decode(op.data, (uint256)));
        } else if (t == OP_OWNER_SET_POLICY) {
            _setPolicy(op.data);
        } else if (t == OP_OWNER_WITHDRAW) {
            _withdraw(abi.decode(op.data, (address)), op.target, op.value);
        } else if (t == OP_OWNER_UNFREEZE) {
            frozen = false;
            emit Unfrozen();
        } else if (t == OP_OWNER_ROTATE_OWNER_KEYSET) {
            _rotateOwnerKeyset(op.data);
        } else if (t == OP_OWNER_SET_GUARDIAN) {
            guardian = op.target;
            emit GuardianSet(op.target);
        } else {
            // OP_OWNER_CALL
            if (op.target == address(this)) revert SelfCall();
            (bool ok, bytes memory ret) = _call(op.target, op.value, op.data);
            if (!ok) revert OwnerCallFailed(ret);
        }
        emit OwnerOpExecuted(op.keysetId, op.leafIndex, t);
        _payRelayer(relayerFee);
    }

    // ------------------------------------------------------------------ guardian

    /// @notice Emergency stop for agent operations. Callable only by the guardian. Cannot move funds.
    function freeze() external {
        if (msg.sender != guardian || msg.sender == address(0)) revert NotGuardian();
        frozen = true;
        emit Frozen(msg.sender);
    }

    // ------------------------------------------------------------------ receive

    receive() external payable {
        uint256 cap = IVaultFactory(factory).maxVaultNativeBalance();
        if (address(this).balance > cap) revert DepositCapExceeded(address(this).balance, cap);
        emit Received(msg.sender, msg.value);
    }

    // ------------------------------------------------------------------ views

    function getKeyset(uint256 keysetId) external view returns (Keyset memory) {
        return _keysets[keysetId];
    }

    function isLeafUsed(uint256 keysetId, uint256 leafIndex) public view returns (bool) {
        return (_usedBitmap[keysetId][leafIndex >> 8] >> (leafIndex & 0xff)) & 1 == 1;
    }

    /// @notice Raw used-leaf bitmap word (256 leaves per word) for fast off-chain sync.
    function usedBitmapWord(uint256 keysetId, uint256 word) external view returns (uint256) {
        return _usedBitmap[keysetId][word];
    }

    function remainingLeaves(uint256 keysetId) external view returns (uint256) {
        Keyset memory k = _keysets[keysetId];
        if (k.root == bytes32(0) || k.revoked) return 0;
        return (uint256(1) << k.height) - k.used;
    }

    function policyConfig() external view returns (Policy.Config memory) {
        return _policy.config;
    }

    function tokenLimit(address token) external view returns (Policy.TokenLimit memory) {
        return _policy.limits[token];
    }

    function remainingDaily(address token) external view returns (uint256) {
        return _policy.remaining(token);
    }

    function spentInWindow(address token) external view returns (uint256) {
        return _policy.windowSpent(token);
    }

    function isAllowed(address target, bytes4 selector) external view returns (bool) {
        return _policy.allowed[target][selector];
    }

    function domainSeparator() external view returns (bytes32) {
        return OperationLib.domainSeparator(block.chainid, address(this));
    }

    function operationDigest(OperationLib.Operation calldata op) external view returns (bytes32) {
        return OperationLib.digest(op, block.chainid, address(this));
    }

    // ------------------------------------------------------------------ internals

    /// @dev Policy accounting + call. Split out of executeAgentOp to limit stack depth.
    function _executeAgentCall(OperationLib.Operation calldata op) internal returns (bool success) {
        (address token, uint256 tokenAmount) = _policy.checkCall(op.target, op.data);
        _policy.spend(Policy.NATIVE, op.value);
        if (token != address(0)) _policy.spend(token, tokenAmount);

        bytes memory ret;
        (success, ret) = _call(op.target, op.value, op.data);
        if (!success) {
            _policy.unspend(Policy.NATIVE, op.value);
            if (token != address(0)) _policy.unspend(token, tokenAmount);
        }
        bytes4 selector = op.data.length >= 4 ? bytes4(op.data[:4]) : bytes4(0);
        emit AgentOpExecuted(op.keysetId, op.leafIndex, op.target, op.value, selector, success, ret);
    }

    function _setPolicy(bytes calldata data) internal {
        (Policy.Config memory c, Policy.TokenLimitUpdate[] memory l, Policy.AllowUpdate[] memory a) =
            abi.decode(data, (Policy.Config, Policy.TokenLimitUpdate[], Policy.AllowUpdate[]));
        _policy.apply_(c, l, a);
    }

    function _rotateOwnerKeyset(bytes calldata data) internal {
        (KeysetParams memory p, uint256 expectedId) = abi.decode(data, (KeysetParams, uint256));
        if (expectedId != nextKeysetId) revert UnexpectedKeysetId(expectedId, nextKeysetId);
        uint256 old = ownerKeysetId;
        _keysets[old].revoked = true;
        emit KeysetRevoked(old);
        ownerKeysetId = _registerKeyset(p, KIND_OWNER);
    }

    function _authenticateAndConsume(
        OperationLib.Operation calldata op,
        bytes calldata signature,
        bytes32[] calldata proof
    ) internal returns (Keyset storage ks) {
        if (block.timestamp > op.deadline) revert Expired(op.deadline);
        ks = _keysets[op.keysetId];
        if (ks.revoked) revert KeysetIsRevoked(op.keysetId);

        bytes32 digest = OperationLib.digest(op, block.chainid, address(this));
        bool ok = WotsAuth.verify(
            block.chainid, address(this), op.keysetId, op.leafIndex, digest, signature, proof, ks.root, ks.height
        );
        if (!ok) revert InvalidSignature();

        // Mark the leaf used BEFORE any external interaction.
        uint256 word = op.leafIndex >> 8;
        uint256 bit = uint256(1) << (op.leafIndex & 0xff);
        uint256 bits = _usedBitmap[op.keysetId][word];
        if (bits & bit != 0) revert LeafAlreadyUsed(op.keysetId, op.leafIndex);
        _usedBitmap[op.keysetId][word] = bits | bit;
        unchecked {
            ks.used += 1;
        }
        emit LeafUsed(op.keysetId, op.leafIndex);
    }

    function _registerKeyset(KeysetParams memory p, uint8 kind) internal returns (uint256 id) {
        if (p.root == bytes32(0) || p.height < KeysetMerkle.MIN_HEIGHT || p.height > KeysetMerkle.MAX_HEIGHT) {
            revert InvalidKeysetParams();
        }
        id = nextKeysetId++;
        _keysets[id] = Keyset({root: p.root, height: p.height, kind: kind, revoked: false, used: 0});
        emit KeysetRegistered(id, kind, p.root, p.height);
    }

    /// @dev data = abi.encode(KeysetParams keyset, uint256 expectedKeysetId, bool payWithQkey, uint256 maxFee)
    function _ownerRefill(bytes calldata data) internal {
        (KeysetParams memory p, uint256 expectedId, bool payWithQkey, uint256 maxFee) =
            abi.decode(data, (KeysetParams, uint256, bool, uint256));
        if (expectedId != nextKeysetId) revert UnexpectedKeysetId(expectedId, nextKeysetId);

        // Effects first, then the (trusted, factory-pinned) fee manager interaction.
        uint256 previous = activeAgentKeysetId;
        if (previous != 0 && !_keysets[previous].revoked) {
            _keysets[previous].revoked = true;
            emit KeysetRevoked(previous);
        }
        activeAgentKeysetId = _registerKeyset(p, KIND_AGENT);

        IFeeManager fm = IVaultFactory(factory).feeManager();
        if (address(fm) != address(0)) {
            uint256 fee = fm.quoteRefill(payWithQkey);
            if (fee > maxFee) revert FeeTooHigh(fee, maxFee);
            if (fee != 0) {
                if (payWithQkey) {
                    IERC20(fm.qkeyToken()).forceApprove(address(fm), fee);
                    fm.collectRefillFee(true);
                    IERC20(fm.qkeyToken()).forceApprove(address(fm), 0);
                } else {
                    fm.collectRefillFee{value: fee}(false);
                }
            }
        }
    }

    function _revoke(uint256 keysetId) internal {
        Keyset storage k = _keysets[keysetId];
        if (k.kind != KIND_AGENT) revert WrongKeyset(keysetId);
        k.revoked = true;
        if (activeAgentKeysetId == keysetId) activeAgentKeysetId = 0;
        emit KeysetRevoked(keysetId);
    }

    function _withdraw(address token, address to, uint256 amount) internal {
        if (token == address(0)) {
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert TransferFailed();
        } else {
            IERC20(token).safeTransfer(to, amount);
        }
        emit Withdrawn(token, to, amount);
    }

    /// @dev Low-level call that copies at most MAX_RETURN_BYTES of return data and detects
    ///      relayer gas griefing: if the call failed after consuming (almost) all forwarded gas,
    ///      the whole transaction reverts instead of burning the leaf.
    function _call(address target, uint256 value, bytes calldata data)
        internal
        returns (bool success, bytes memory ret)
    {
        bytes memory d = data;
        uint256 gasBefore = gasleft();
        uint256 retLen;
        assembly ("memory-safe") {
            success := call(gas(), target, value, add(d, 0x20), mload(d), 0, 0)
            retLen := returndatasize()
        }
        if (!success && gasleft() <= gasBefore / 63) revert InsufficientGas();
        if (retLen > MAX_RETURN_BYTES) retLen = MAX_RETURN_BYTES;
        ret = new bytes(retLen);
        assembly ("memory-safe") {
            returndatacopy(add(ret, 0x20), 0, retLen)
        }
    }

    function _payRelayer(uint256 fee) internal {
        if (fee == 0) return;
        (bool ok,) = msg.sender.call{value: fee}("");
        if (!ok) revert RelayerPaymentFailed();
        emit RelayerPaid(msg.sender, fee);
    }

    function _min(uint256 a, uint256 b) internal pure returns (uint256) {
        return a < b ? a : b;
    }
}
