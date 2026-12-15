// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {AgentVault} from "./AgentVault.sol";
import {IFeeManager} from "./interfaces/IFeeManager.sol";
import {IVaultFactory} from "./interfaces/IVaultFactory.sol";

/// @title VaultFactory
/// @notice Deploys AgentVaults with CREATE2. The address depends only on (creator, salt), so the
///         owner keyset (which is bound to the vault address) can be generated before deployment.
/// @dev The owner (intended: TimelockController controlled by a multisig) can only adjust the
///      guarded-launch caps; it has no power over existing vaults' funds or keys.
contract VaultFactory is IVaultFactory, Ownable2Step {
    /// @notice Fee manager (immutable; address(0) = no fees).
    IFeeManager public immutable feeManager;

    /// @inheritdoc IVaultFactory
    uint256 public maxVaultNativeBalance;
    /// @notice Maximum number of vaults (guarded launch). type(uint256).max = unlimited.
    uint256 public maxVaults;
    uint256 public vaultCount;

    mapping(address vault => bool) public isVault;

    event VaultCreated(address indexed vault, address indexed creator, bytes32 indexed salt, bytes32 ownerRoot);
    event GuardedLaunchSet(uint256 maxVaultNativeBalance, uint256 maxVaults);

    error VaultCapReached();
    error UnexpectedFee(uint256 sent, uint256 required);

    constructor(address initialOwner, IFeeManager feeManager_, uint256 maxVaultNativeBalance_, uint256 maxVaults_)
        Ownable(initialOwner)
    {
        feeManager = feeManager_;
        maxVaultNativeBalance = maxVaultNativeBalance_;
        maxVaults = maxVaults_;
        emit GuardedLaunchSet(maxVaultNativeBalance_, maxVaults_);
    }

    /// @notice Adjusts guarded-launch caps. Use type(uint256).max to lift a cap.
    function setGuardedLaunch(uint256 maxVaultNativeBalance_, uint256 maxVaults_) external onlyOwner {
        maxVaultNativeBalance = maxVaultNativeBalance_;
        maxVaults = maxVaults_;
        emit GuardedLaunchSet(maxVaultNativeBalance_, maxVaults_);
    }

    /// @notice Creates and initializes a vault. With native fees, msg.value must equal the quote;
    ///         with $QKEY fees, approve the fee manager first and send no value.
    function createVault(
        bytes32 salt,
        AgentVault.KeysetParams calldata ownerKeyset,
        AgentVault.KeysetParams calldata agentKeyset,
        address guardian,
        AgentVault.PolicyParams calldata policy,
        bool payWithQkey
    ) external payable returns (AgentVault vault) {
        if (vaultCount >= maxVaults) revert VaultCapReached();
        unchecked {
            ++vaultCount;
        }

        vault = new AgentVault{salt: _salt(msg.sender, salt)}();
        isVault[address(vault)] = true;
        vault.initialize(ownerKeyset, agentKeyset, guardian, policy);
        if (address(feeManager) != address(0)) {
            uint256 fee = feeManager.quoteCreate(payWithQkey);
            uint256 expectedValue = payWithQkey ? 0 : fee;
            if (msg.value != expectedValue) revert UnexpectedFee(msg.value, expectedValue);
            if (fee != 0) feeManager.collectCreateFee{value: msg.value}(msg.sender, payWithQkey);
        } else if (msg.value != 0) {
            revert UnexpectedFee(msg.value, 0);
        }

        emit VaultCreated(address(vault), msg.sender, salt, ownerKeyset.root);
    }

    /// @notice Address a vault created by `creator` with `salt` will have.
    function predictAddress(address creator, bytes32 salt) public view returns (address) {
        bytes32 h = keccak256(
            abi.encodePacked(
                bytes1(0xff), address(this), _salt(creator, salt), keccak256(type(AgentVault).creationCode)
            )
        );
        return address(uint160(uint256(h)));
    }

    function _salt(address creator, bytes32 salt) internal pure returns (bytes32) {
        return keccak256(abi.encode(creator, salt));
    }
}
