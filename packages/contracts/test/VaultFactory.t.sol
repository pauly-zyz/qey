// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {VaultTestBase} from "./utils/VaultTestBase.sol";
import {TestKeyset} from "./utils/TestKeyset.sol";
import {AgentVault} from "../src/AgentVault.sol";
import {VaultFactory} from "../src/VaultFactory.sol";
import {IFeeManager} from "../src/interfaces/IFeeManager.sol";
import {OperationLib} from "../src/libraries/OperationLib.sol";
import {MockERC20, MockFeeManager} from "./mocks/Mocks.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract VaultFactoryTest is VaultTestBase {
    function test_predictAndRegistry() public view {
        assertTrue(factory.isVault(address(vault)));
        assertEq(factory.vaultCount(), 1);
        assertTrue(factory.predictAddress(creator, SALT) != factory.predictAddress(guardian, SALT));
        assertTrue(factory.predictAddress(creator, SALT) != factory.predictAddress(creator, bytes32(0)));
    }

    function test_sameSaltSameCreatorReverts() public {
        AgentVault.KeysetParams memory o = AgentVault.KeysetParams(ownerKs.root(), 4);
        AgentVault.KeysetParams memory a = AgentVault.KeysetParams(0, 0);
        AgentVault.PolicyParams memory p = _defaultPolicy();
        vm.prank(creator);
        vm.expectRevert();
        factory.createVault(SALT, o, a, address(0), p, false);
    }

    function test_vaultWithoutAgentKeyset() public {
        AgentVault.KeysetParams memory o = AgentVault.KeysetParams(keccak256("o"), 5);
        AgentVault.KeysetParams memory a = AgentVault.KeysetParams(0, 0);
        AgentVault.PolicyParams memory p = _defaultPolicy();
        vm.prank(creator);
        AgentVault v = factory.createVault(bytes32(uint256(7)), o, a, address(0), p, false);
        assertEq(v.activeAgentKeysetId(), 0);
        assertEq(v.nextKeysetId(), 2);
        assertEq(v.guardian(), address(0));
    }

    function test_invalidOwnerKeysetRejected() public {
        AgentVault.KeysetParams memory o = AgentVault.KeysetParams(0, 4);
        AgentVault.KeysetParams memory a = AgentVault.KeysetParams(0, 0);
        AgentVault.PolicyParams memory p = _defaultPolicy();
        vm.prank(creator);
        vm.expectRevert(AgentVault.InvalidKeysetParams.selector);
        factory.createVault(bytes32(uint256(8)), o, a, address(0), p, false);
        o = AgentVault.KeysetParams(keccak256("o"), 3);
        vm.prank(creator);
        vm.expectRevert(AgentVault.InvalidKeysetParams.selector);
        factory.createVault(bytes32(uint256(8)), o, a, address(0), p, false);
    }

    function test_vaultCap() public {
        factory.setGuardedLaunch(type(uint256).max, 1);
        AgentVault.KeysetParams memory o = AgentVault.KeysetParams(keccak256("o"), 4);
        AgentVault.KeysetParams memory a = AgentVault.KeysetParams(0, 0);
        AgentVault.PolicyParams memory p = _defaultPolicy();
        vm.expectRevert(VaultFactory.VaultCapReached.selector);
        factory.createVault(bytes32(uint256(9)), o, a, address(0), p, false);
    }

    function test_onlyOwnerSetsGuardedLaunch() public {
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, creator));
        factory.setGuardedLaunch(1, 1);
    }

    function test_noFeeManagerRejectsValue() public {
        AgentVault.KeysetParams memory o = AgentVault.KeysetParams(keccak256("o"), 4);
        AgentVault.KeysetParams memory a = AgentVault.KeysetParams(0, 0);
        AgentVault.PolicyParams memory p = _defaultPolicy();
        vm.deal(address(this), 1 ether);
        vm.expectRevert(abi.encodeWithSelector(VaultFactory.UnexpectedFee.selector, 1, 0));
        factory.createVault{value: 1}(bytes32(uint256(10)), o, a, address(0), p, false);
    }
}

/// @notice Fee hooks with a mock fee manager (FeeManager itself is tested in FeeManager.t.sol).
contract VaultFactoryFeeTest is VaultTestBase {
    MockFeeManager internal fm;
    MockERC20 internal qkey;

    function _feeManager() internal override returns (IFeeManager) {
        qkey = new MockERC20();
        fm = new MockFeeManager(address(qkey), 0.1 ether, 50e18, 0.05 ether, 20e18);
        return fm;
    }

    function setUp() public override {
        vm.warp(1_800_000_000);
        token = new MockERC20();
        factory = new VaultFactory(address(this), _feeManager(), type(uint256).max, type(uint256).max);
        vm.deal(creator, 1 ether);
        // Pay the creation fee in the native token.
        address predicted = factory.predictAddress(creator, SALT);
        ownerKs = new TestKeyset(block.chainid, predicted, 1, keccak256("o"), 4);
        AgentVault.KeysetParams memory o = AgentVault.KeysetParams(ownerKs.root(), 4);
        AgentVault.KeysetParams memory a = AgentVault.KeysetParams(0, 0);
        AgentVault.PolicyParams memory p = _defaultPolicy();
        vm.prank(creator);
        vault = factory.createVault{value: 0.1 ether}(SALT, o, a, address(0), p, false);
        vm.deal(address(vault), 1 ether);
    }

    function test_createFeeNative() public view {
        assertEq(address(fm).balance, 0.1 ether);
    }

    function test_createFeeWrongValue() public {
        AgentVault.KeysetParams memory o = AgentVault.KeysetParams(keccak256("x"), 4);
        AgentVault.KeysetParams memory a = AgentVault.KeysetParams(0, 0);
        AgentVault.PolicyParams memory p = _defaultPolicy();
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(VaultFactory.UnexpectedFee.selector, 1, 0.1 ether));
        factory.createVault{value: 1}(bytes32(uint256(1)), o, a, address(0), p, false);
    }

    function test_createFeeQkey() public {
        qkey.mint(creator, 100e18);
        vm.prank(creator);
        qkey.approve(address(fm), 50e18);
        AgentVault.KeysetParams memory o = AgentVault.KeysetParams(keccak256("x"), 4);
        AgentVault.KeysetParams memory a = AgentVault.KeysetParams(0, 0);
        AgentVault.PolicyParams memory p = _defaultPolicy();
        vm.prank(creator);
        factory.createVault(bytes32(uint256(2)), o, a, address(0), p, true);
        assertEq(qkey.balanceOf(address(fm)), 50e18);
    }

    function test_refillFeeNative() public {
        _execOwner(
            _ownerOp(
                16,
                address(0),
                0,
                abi.encode(AgentVault.KeysetParams(keccak256("k"), 4), uint256(2), false, uint256(0.05 ether))
            )
        );
        assertEq(address(fm).balance, 0.15 ether);
        assertEq(vault.activeAgentKeysetId(), 2);
    }

    function test_refillFeeQkey() public {
        qkey.mint(address(vault), 20e18);
        _execOwner(
            _ownerOp(
                16,
                address(0),
                0,
                abi.encode(AgentVault.KeysetParams(keccak256("k"), 4), uint256(2), true, uint256(20e18))
            )
        );
        assertEq(qkey.balanceOf(address(fm)), 20e18);
        assertEq(qkey.allowance(address(vault), address(fm)), 0);
    }

    function test_refillFeeTooHigh() public {
        bytes memory data =
            abi.encode(AgentVault.KeysetParams(keccak256("k"), 4), uint256(2), false, uint256(0.01 ether));
        OperationLib.Operation memory op = _ownerOp(16, address(0), 0, data);
        (bytes memory sig, bytes32[] memory proof) = ownerKs.sign(op);
        vm.expectRevert(abi.encodeWithSelector(AgentVault.FeeTooHigh.selector, 0.05 ether, 0.01 ether));
        vault.executeOwnerOp(op, sig, proof, 0);
    }
}
