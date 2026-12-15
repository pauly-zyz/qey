// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {AgentVault} from "../../src/AgentVault.sol";
import {VaultFactory} from "../../src/VaultFactory.sol";
import {Policy} from "../../src/libraries/Policy.sol";
import {OperationLib} from "../../src/libraries/OperationLib.sol";
import {IFeeManager} from "../../src/interfaces/IFeeManager.sol";
import {TestKeyset} from "./TestKeyset.sol";
import {MockERC20, MockTarget} from "../mocks/Mocks.sol";

abstract contract VaultTestBase is Test {
    VaultFactory internal factory;
    AgentVault internal vault;
    TestKeyset internal ownerKs;
    TestKeyset internal agentKs;
    MockERC20 internal token;
    MockTarget internal target;

    address internal creator = makeAddr("creator");
    address internal guardian = makeAddr("guardian");
    address internal relayer = makeAddr("relayer");
    address internal recipient = makeAddr("recipient");
    bytes32 internal constant SALT = keccak256("salt");

    uint256 internal ownerLeaf;
    uint256 internal agentLeaf;

    uint128 internal constant NATIVE_PER_TX = 1 ether;
    uint128 internal constant NATIVE_DAILY = 3 ether;
    uint128 internal constant TOKEN_PER_TX = 100e18;
    uint128 internal constant TOKEN_DAILY = 250e18;
    uint128 internal constant MAX_RELAYER_FEE = 0.01 ether;
    uint256 internal constant DEADLINE = 2_000_000_000;

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        token = new MockERC20();
        target = new MockTarget();
        factory = new VaultFactory(address(this), _feeManager(), type(uint256).max, type(uint256).max);
        _createVault(creator, SALT);
    }

    function _feeManager() internal virtual returns (IFeeManager) {
        return IFeeManager(address(0));
    }

    function _defaultPolicy() internal view returns (AgentVault.PolicyParams memory p) {
        p.config = Policy.Config({
            expiry: uint64(block.timestamp + 365 days),
            paused: false,
            allowAnyNativeRecipient: false,
            maxRelayerFee: MAX_RELAYER_FEE
        });
        p.limits = new Policy.TokenLimitUpdate[](2);
        p.limits[0] = Policy.TokenLimitUpdate(address(0), NATIVE_PER_TX, NATIVE_DAILY);
        p.limits[1] = Policy.TokenLimitUpdate(address(token), TOKEN_PER_TX, TOKEN_DAILY);
        p.allows = new Policy.AllowUpdate[](7);
        p.allows[0] = Policy.AllowUpdate(recipient, bytes4(0), true);
        p.allows[1] = Policy.AllowUpdate(address(target), MockTarget.ping.selector, true);
        p.allows[2] = Policy.AllowUpdate(address(target), MockTarget.fail.selector, true);
        p.allows[3] = Policy.AllowUpdate(address(token), Policy.ERC20_TRANSFER, true);
        p.allows[4] = Policy.AllowUpdate(address(token), Policy.ERC20_APPROVE, true);
        p.allows[5] = Policy.AllowUpdate(address(target), MockTarget.burnGas.selector, true);
        p.allows[6] = Policy.AllowUpdate(address(token), Policy.ERC20_TRANSFER_FROM, true);
    }

    function _createVault(address creator_, bytes32 salt) internal {
        address predicted = factory.predictAddress(creator_, salt);
        ownerKs = new TestKeyset(block.chainid, predicted, 1, keccak256(abi.encode("owner", salt)), 4);
        agentKs = new TestKeyset(block.chainid, predicted, 2, keccak256(abi.encode("agent", salt)), 4);
        AgentVault.KeysetParams memory o = AgentVault.KeysetParams(ownerKs.root(), 4);
        AgentVault.KeysetParams memory a = AgentVault.KeysetParams(agentKs.root(), 4);
        AgentVault.PolicyParams memory p = _defaultPolicy();
        vm.prank(creator_);
        vault = factory.createVault(salt, o, a, guardian, p, false);
        assertEq(address(vault), predicted, "predicted address");
        vm.deal(address(vault), 10 ether);
        token.mint(address(vault), 1000e18);
        ownerLeaf = 0;
        agentLeaf = 0;
    }

    // ------------------------------------------------------------ op builders

    function _agentOp(address to, uint256 value, bytes memory data)
        internal
        returns (OperationLib.Operation memory op)
    {
        op = OperationLib.Operation({
            opType: 1,
            keysetId: vault.activeAgentKeysetId(),
            leafIndex: agentLeaf++,
            target: to,
            value: value,
            data: data,
            maxRelayerFee: MAX_RELAYER_FEE,
            deadline: DEADLINE
        });
    }

    function _ownerOp(uint8 opType, address to, uint256 value, bytes memory data)
        internal
        returns (OperationLib.Operation memory op)
    {
        op = OperationLib.Operation({
            opType: opType,
            keysetId: vault.ownerKeysetId(),
            leafIndex: ownerLeaf++,
            target: to,
            value: value,
            data: data,
            maxRelayerFee: MAX_RELAYER_FEE,
            deadline: DEADLINE
        });
    }

    function _execAgent(OperationLib.Operation memory op, TestKeyset ks, uint256 fee) internal returns (bool) {
        (bytes memory sig, bytes32[] memory proof) = ks.sign(op);
        vm.prank(relayer);
        return vault.executeAgentOp(op, sig, proof, fee);
    }

    function _execAgent(OperationLib.Operation memory op) internal returns (bool) {
        return _execAgent(op, agentKs, 0);
    }

    function _execOwner(OperationLib.Operation memory op, TestKeyset ks, uint256 fee) internal {
        (bytes memory sig, bytes32[] memory proof) = ks.sign(op);
        vm.prank(relayer);
        vault.executeOwnerOp(op, sig, proof, fee);
    }

    function _execOwner(OperationLib.Operation memory op) internal {
        _execOwner(op, ownerKs, 0);
    }

    function _expectAgentRevert(OperationLib.Operation memory op, bytes memory err) internal {
        (bytes memory sig, bytes32[] memory proof) = agentKs.sign(op);
        vm.prank(relayer);
        vm.expectRevert(err);
        vault.executeAgentOp(op, sig, proof, 0);
    }
}
