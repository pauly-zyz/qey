// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {FeeManager} from "../src/fees/FeeManager.sol";
import {RelayerRegistry} from "../src/fees/RelayerRegistry.sol";
import {TimelockOwned} from "../src/fees/TimelockOwned.sol";
import {QKEYToken} from "../src/token/QKEYToken.sol";
import {VaultFactory} from "../src/VaultFactory.sol";
import {AgentVault} from "../src/AgentVault.sol";
import {Policy} from "../src/libraries/Policy.sol";
import {OperationLib} from "../src/libraries/OperationLib.sol";
import {TestKeyset} from "./utils/TestKeyset.sol";
import {RejectingReceiver} from "./mocks/Mocks.sol";

contract PlainToken is ERC20 {
    constructor() ERC20("Plain", "PLN") {}

    function mint(address to, uint256 a) external {
        _mint(to, a);
    }
}

contract FakeTimelock {
    uint256 public getMinDelay;

    constructor(uint256 d) {
        getMinDelay = d;
    }
}

abstract contract FeeBase is Test {
    TimelockController internal timelock;
    FeeManager internal fm;
    RelayerRegistry internal registry;
    QKEYToken internal qkey;
    address internal multisig = makeAddr("multisig");
    address internal treasury = makeAddr("treasury");
    address internal buyback = makeAddr("buyback");

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        address[] memory proposers = new address[](1);
        proposers[0] = multisig;
        address[] memory executors = new address[](1);
        executors[0] = multisig;
        timelock = new TimelockController(48 hours, proposers, executors, address(0));
        registry = new RelayerRegistry(address(timelock), 1 ether);
        fm = new FeeManager(address(timelock), treasury, buyback, registry, 0.001 ether, 0.0005 ether, address(0));
        qkey = new QKEYToken(address(this));
        vm.startPrank(address(timelock));
        fm.setQkeyPricing(address(qkey), 100_000e18, 2000); // 1 ETH = 100,000 QKEY, 20% discount
        registry.addRewardToken(address(qkey));
        vm.stopPrank();
    }
}

contract FeeManagerTest is FeeBase {
    function test_defaults() public view {
        assertEq(fm.createFeeNative(), 0.001 ether);
        assertEq(fm.refillFeeNative(), 0.0005 ether);
        (uint16 b, uint16 t, uint16 r) = fm.split();
        assertEq(b, 5000);
        assertEq(t, 3000);
        assertEq(r, 2000);
        assertEq(fm.quoteCreate(true), 80e18); // 0.001 ETH * 100,000 * 0.8
        assertEq(fm.quoteRefill(true), 40e18);
        assertEq(fm.quoteRefill(false), 0.0005 ether);
        assertEq(fm.owner(), address(timelock));
    }

    function test_ownerMustBeTimelock() public {
        vm.expectRevert(abi.encodeWithSelector(TimelockOwned.OwnerNotTimelock.selector, address(this)));
        new FeeManager(address(this), treasury, buyback, registry, 0, 0, address(0));
        FakeTimelock short = new FakeTimelock(47 hours);
        vm.expectRevert(abi.encodeWithSelector(TimelockOwned.OwnerNotTimelock.selector, address(short)));
        new FeeManager(address(short), treasury, buyback, registry, 0, 0, address(0));
        vm.expectRevert(abi.encodeWithSelector(TimelockOwned.OwnerNotTimelock.selector, address(qkey)));
        new FeeManager(address(qkey), treasury, buyback, registry, 0, 0, address(0));
        FakeTimelock ok = new FakeTimelock(48 hours);
        new FeeManager(address(ok), treasury, buyback, registry, 0, 0, address(0));
    }

    function test_transferOwnershipRequiresTimelock() public {
        vm.prank(address(timelock));
        vm.expectRevert(abi.encodeWithSelector(TimelockOwned.OwnerNotTimelock.selector, multisig));
        fm.transferOwnership(multisig);
        FakeTimelock next = new FakeTimelock(72 hours);
        vm.prank(address(timelock));
        fm.transferOwnership(address(next));
        assertEq(fm.pendingOwner(), address(next));
        vm.prank(address(timelock));
        vm.expectRevert(abi.encodeWithSelector(TimelockOwned.OwnerNotTimelock.selector, address(0)));
        fm.renounceOwnership();
    }

    function test_hardCaps() public {
        vm.startPrank(address(timelock));
        vm.expectRevert(FeeManager.FeeAboveCap.selector);
        fm.setFees(0.01 ether + 1, 0);
        vm.expectRevert(FeeManager.FeeAboveCap.selector);
        fm.setFees(0, 0.005 ether + 1);
        vm.expectRevert(FeeManager.FeeAboveCap.selector);
        fm.setQkeyPricing(address(qkey), 1, 5001);
        vm.expectRevert(FeeManager.InvalidSplit.selector);
        fm.setSplit(FeeManager.Split(4000, 3000, 2000));
        vm.expectRevert(FeeManager.InvalidSplit.selector);
        fm.setSplit(FeeManager.Split(0, 6000, 4000));
        fm.setSplit(FeeManager.Split(10_000, 0, 0));
        fm.setFees(0.01 ether, 0.005 ether);
        vm.expectRevert(FeeManager.InvalidAddress.selector);
        fm.setRecipients(address(0), buyback, registry);
        vm.stopPrank();
    }

    function test_onlyOwnerAdmin() public {
        vm.expectRevert();
        fm.setFees(0, 0);
        vm.expectRevert();
        fm.setFactory(address(1));
    }

    function test_timelockFlow() public {
        bytes memory call = abi.encodeCall(FeeManager.setFees, (0.002 ether, 0.001 ether));
        vm.prank(multisig);
        timelock.schedule(address(fm), 0, call, bytes32(0), bytes32(0), 48 hours);
        vm.prank(multisig);
        vm.expectRevert();
        timelock.execute(address(fm), 0, call, bytes32(0), bytes32(0));
        vm.warp(block.timestamp + 48 hours);
        vm.prank(multisig);
        timelock.execute(address(fm), 0, call, bytes32(0), bytes32(0));
        assertEq(fm.createFeeNative(), 0.002 ether);
    }

    function test_factoryFixedAtDeployment() public {
        FeeManager f2 = new FeeManager(address(timelock), treasury, buyback, registry, 0, 0, address(0xF00D));
        assertEq(f2.factory(), address(0xF00D));
        vm.prank(address(timelock));
        vm.expectRevert(FeeManager.FactoryAlreadySet.selector);
        f2.setFactory(address(2));
    }

    function test_setFactoryOnce() public {
        vm.startPrank(address(timelock));
        vm.expectRevert(FeeManager.InvalidAddress.selector);
        fm.setFactory(address(0));
        fm.setFactory(address(1));
        vm.expectRevert(FeeManager.FactoryAlreadySet.selector);
        fm.setFactory(address(2));
        vm.stopPrank();
    }

    function test_collectCreateOnlyFactory() public {
        vm.expectRevert(FeeManager.NotFactory.selector);
        fm.collectCreateFee(address(this), true);
    }

    function test_collectRefillAndDistribute() public {
        vm.deal(address(this), 1 ether);
        fm.collectRefillFee{value: 0.0005 ether}(false);
        vm.expectRevert(abi.encodeWithSelector(FeeManager.WrongValue.selector, 1, 0.0005 ether));
        fm.collectRefillFee{value: 1}(false);
        qkey.mint(address(this), 100e18);
        qkey.approve(address(fm), 40e18);
        fm.collectRefillFee(true);
        vm.expectRevert(abi.encodeWithSelector(FeeManager.WrongValue.selector, 1, 0));
        fm.collectRefillFee{value: 1}(true);
        assertEq(fm.pendingNative(), 0.0005 ether);
        assertEq(fm.pendingQkey(), 40e18);

        // Stake so the relayer pool has a recipient.
        address rel = makeAddr("rel");
        vm.deal(rel, 2 ether);
        vm.prank(rel);
        registry.stake{value: 1 ether}("https://relayer.example");

        uint256 supplyBefore = qkey.totalSupply();
        fm.distribute();
        assertEq(buyback.balance, 0.000_25 ether);
        assertEq(treasury.balance, 0.000_15 ether);
        assertEq(address(registry).balance, 1 ether + 0.0001 ether);
        assertEq(qkey.totalSupply(), supplyBefore - 20e18, "50% burned");
        assertEq(qkey.balanceOf(treasury), 12e18);
        assertEq(registry.pendingReward(rel, address(qkey)), 8e18);
        assertEq(registry.pendingReward(rel, address(0)), 0.0001 ether);
        assertEq(fm.pendingNative(), 0);
        fm.distribute(); // no-op
    }

    function test_burnFallbackToDead() public {
        PlainToken plain = new PlainToken();
        vm.startPrank(address(timelock));
        fm.setQkeyPricing(address(plain), 100_000e18, 0);
        registry.addRewardToken(address(plain));
        vm.stopPrank();
        plain.mint(address(this), 100e18);
        plain.approve(address(fm), 50e18);
        fm.collectRefillFee(true);
        fm.distribute();
        assertEq(plain.balanceOf(fm.DEAD()), 25e18);
        // No stakers: relayer share is queued in the registry.
        assertEq(registry.queuedRewards(address(plain)), 10e18);
    }

    function test_qkeyDisabled() public {
        vm.prank(address(timelock));
        fm.setQkeyPricing(address(0), 0, 0);
        assertEq(fm.quoteRefill(true), 0);
        vm.expectRevert(FeeManager.QkeyPaymentsDisabled.selector);
        fm.collectRefillFee(true);
    }

    function test_changingTokenDistributesPending() public {
        qkey.mint(address(this), 100e18);
        qkey.approve(address(fm), 40e18);
        fm.collectRefillFee(true);
        vm.prank(address(timelock));
        fm.setQkeyPricing(address(0), 0, 0);
        assertEq(fm.pendingQkey(), 0);
        assertEq(qkey.balanceOf(treasury), 12e18);
    }

    function test_nativeSendFailureReverts() public {
        RejectingReceiver rr = new RejectingReceiver();
        vm.prank(address(timelock));
        fm.setRecipients(address(rr), buyback, registry);
        vm.deal(address(this), 1 ether);
        fm.collectRefillFee{value: 0.0005 ether}(false);
        vm.expectRevert("native transfer failed");
        fm.distribute();
    }
}

contract RelayerRegistryTest is FeeBase {
    address internal r1 = makeAddr("r1");
    address internal r2 = makeAddr("r2");

    function setUp() public override {
        super.setUp();
        vm.deal(r1, 10 ether);
        vm.deal(r2, 10 ether);
    }

    function test_stakeAndActive() public {
        vm.prank(r1);
        vm.expectRevert(RelayerRegistry.BelowMinStake.selector);
        registry.stake{value: 0.5 ether}("x");
        vm.prank(r1);
        registry.stake{value: 1 ether}("https://r1");
        assertTrue(registry.isActive(r1));
        assertFalse(registry.isActive(r2));
        assertEq(registry.totalStaked(), 1 ether);
        (,,, string memory ep) = registry.relayers(r1);
        assertEq(ep, "https://r1");
    }

    function test_proRataRewards() public {
        vm.prank(r1);
        registry.stake{value: 1 ether}("a");
        vm.prank(r2);
        registry.stake{value: 3 ether}("b");
        registry.notifyRewardNative{value: 0}();
        vm.deal(address(this), 4 ether);
        registry.notifyRewardNative{value: 4 ether}();
        assertEq(registry.pendingReward(r1, address(0)), 1 ether);
        assertEq(registry.pendingReward(r2, address(0)), 3 ether);
        uint256 before = r1.balance;
        vm.prank(r1);
        registry.claim();
        assertEq(r1.balance, before + 1 ether);
        assertEq(registry.pendingReward(r1, address(0)), 0);
    }

    function test_queuedRewardsFlushOnFirstStake() public {
        vm.deal(address(this), 1 ether);
        registry.notifyRewardNative{value: 1 ether}();
        assertEq(registry.queuedRewards(address(0)), 1 ether);
        vm.prank(r1);
        registry.stake{value: 1 ether}("a");
        assertEq(registry.pendingReward(r1, address(0)), 1 ether);
    }

    function test_tokenRewards() public {
        vm.prank(r1);
        registry.stake{value: 1 ether}("a");
        qkey.mint(address(this), 10e18);
        qkey.approve(address(registry), 10e18);
        registry.notifyRewardToken(address(qkey), 10e18);
        vm.prank(r1);
        registry.claim();
        assertEq(qkey.balanceOf(r1), 10e18);
        vm.expectRevert(abi.encodeWithSelector(RelayerRegistry.UnknownRewardToken.selector, address(0)));
        registry.notifyRewardToken(address(0), 1);
    }

    function test_unstakeDelay() public {
        vm.prank(r1);
        registry.stake{value: 3 ether}("a");
        vm.prank(r1);
        vm.expectRevert(RelayerRegistry.BelowMinStake.selector);
        registry.requestUnstake(2.5 ether);
        vm.prank(r1);
        vm.expectRevert(RelayerRegistry.InsufficientStake.selector);
        registry.requestUnstake(4 ether);
        vm.prank(r1);
        registry.requestUnstake(3 ether);
        assertEq(registry.totalStaked(), 0);
        vm.prank(r1);
        vm.expectRevert(abi.encodeWithSelector(RelayerRegistry.StillLocked.selector, uint64(block.timestamp + 7 days)));
        registry.withdraw();
        vm.warp(block.timestamp + 7 days);
        uint256 before = r1.balance;
        vm.prank(r1);
        registry.withdraw();
        assertEq(r1.balance, before + 3 ether);
        vm.prank(r1);
        vm.expectRevert(RelayerRegistry.NothingToWithdraw.selector);
        registry.withdraw();
    }

    function test_unstakingStopsEarning() public {
        vm.prank(r1);
        registry.stake{value: 1 ether}("a");
        vm.prank(r2);
        registry.stake{value: 1 ether}("b");
        vm.prank(r1);
        registry.requestUnstake(1 ether);
        vm.deal(address(this), 1 ether);
        registry.notifyRewardNative{value: 1 ether}();
        assertEq(registry.pendingReward(r1, address(0)), 0);
        assertEq(registry.pendingReward(r2, address(0)), 1 ether);
    }

    function test_admin() public {
        vm.startPrank(address(timelock));
        registry.setMinStake(2 ether);
        assertEq(registry.minStake(), 2 ether);
        vm.expectRevert(abi.encodeWithSelector(RelayerRegistry.UnknownRewardToken.selector, address(qkey)));
        registry.addRewardToken(address(qkey));
        registry.addRewardToken(address(1));
        registry.addRewardToken(address(2));
        registry.addRewardToken(address(3));
        vm.expectRevert(RelayerRegistry.TooManyRewardTokens.selector);
        registry.addRewardToken(address(4));
        vm.stopPrank();
        assertEq(registry.rewardTokenCount(), 5);
    }

    function test_claimToRejectingReceiverReverts() public {
        RejectingReceiver rr = new RejectingReceiver();
        vm.deal(address(rr), 2 ether);
        vm.prank(address(rr));
        registry.stake{value: 1 ether}("rr");
        vm.deal(address(this), 1 ether);
        registry.notifyRewardNative{value: 1 ether}();
        vm.prank(address(rr));
        vm.expectRevert(RelayerRegistry.TransferFailed.selector);
        registry.claim();
    }
}

/// @notice End-to-end: real FeeManager wired into VaultFactory; vault creation and refill fees.
contract FeeIntegrationTest is FeeBase {
    VaultFactory internal factory;
    address internal creator = makeAddr("creator");

    function setUp() public override {
        super.setUp();
        factory = new VaultFactory(address(timelock), fm, type(uint256).max, type(uint256).max);
        vm.prank(address(timelock));
        fm.setFactory(address(factory));
    }

    function _policy() internal pure returns (AgentVault.PolicyParams memory p) {
        p.config = Policy.Config(0, false, false, 0);
    }

    function test_createWithNativeAndQkeyThenRefill() public {
        vm.deal(creator, 1 ether);
        address predicted = factory.predictAddress(creator, bytes32(0));
        TestKeyset ownerKs = new TestKeyset(block.chainid, predicted, 1, keccak256("fo"), 4);
        AgentVault.KeysetParams memory o = AgentVault.KeysetParams(ownerKs.root(), 4);
        AgentVault.KeysetParams memory none = AgentVault.KeysetParams(0, 0);
        AgentVault.PolicyParams memory p = _policy();
        vm.prank(creator);
        AgentVault v = factory.createVault{value: 0.001 ether}(bytes32(0), o, none, address(0), p, false);
        assertEq(fm.pendingNative(), 0.001 ether);

        qkey.mint(creator, 80e18);
        vm.prank(creator);
        qkey.approve(address(fm), 80e18);
        vm.prank(creator);
        factory.createVault(bytes32(uint256(1)), o, none, address(0), p, true);
        assertEq(fm.pendingQkey(), 80e18);

        // Refill paid in QKEY from the vault's own balance.
        qkey.mint(address(v), 40e18);
        OperationLib.Operation memory op = OperationLib.Operation({
            opType: 16,
            keysetId: 1,
            leafIndex: 0,
            target: address(0),
            value: 0,
            data: abi.encode(AgentVault.KeysetParams(keccak256("agent"), 5), uint256(2), true, uint256(40e18)),
            maxRelayerFee: 0,
            deadline: block.timestamp + 1 hours
        });
        (bytes memory sig, bytes32[] memory proof) = ownerKs.sign(op);
        v.executeOwnerOp(op, sig, proof, 0);
        assertEq(fm.pendingQkey(), 120e18);
        assertEq(v.activeAgentKeysetId(), 2);
    }
}
