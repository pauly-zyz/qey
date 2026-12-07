// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {AgentVault} from "../src/AgentVault.sol";
import {VaultFactory} from "../src/VaultFactory.sol";
import {Policy} from "../src/libraries/Policy.sol";
import {OperationLib} from "../src/libraries/OperationLib.sol";
import {IFeeManager} from "../src/interfaces/IFeeManager.sol";
import {TestKeyset} from "./utils/TestKeyset.sol";

contract VaultHandler is Test {
    AgentVault public vault;
    TestKeyset public agentKs;
    TestKeyset public ownerKs;
    address public guardian;
    address public recipient;

    uint256 public nextAgentLeaf;
    uint256 public nextOwnerLeaf;
    uint256 public successes;

    // Ghost state
    uint256[] public spendTimes;
    uint256[] public spendAmounts;
    bool public reuseAccepted;
    bool public frozenOpAccepted;
    bool public guardianMovedFunds;

    struct Signed {
        OperationLib.Operation op;
        bytes sig;
        bytes32[] proof;
    }

    Signed[] internal executed;

    constructor(AgentVault v, TestKeyset a, TestKeyset o, address g, address r) {
        vault = v;
        agentKs = a;
        ownerKs = o;
        guardian = g;
        recipient = r;
    }

    function spendCount() external view returns (uint256) {
        return spendTimes.length;
    }

    function agentSpend(uint256 amountSeed, uint256 warpSeed) external {
        vm.warp(block.timestamp + (warpSeed % 6 hours));
        if (nextAgentLeaf >= 64) return;
        uint256 amount = amountSeed % 1.2 ether;
        OperationLib.Operation memory op = OperationLib.Operation({
            opType: 1,
            keysetId: 2,
            leafIndex: nextAgentLeaf,
            target: recipient,
            value: amount,
            data: "",
            maxRelayerFee: 0,
            deadline: type(uint64).max
        });
        (bytes memory sig, bytes32[] memory proof) = agentKs.sign(op);
        bool wasFrozen = vault.frozen();
        try vault.executeAgentOp(op, sig, proof, 0) returns (bool ok) {
            nextAgentLeaf++;
            successes++;
            if (wasFrozen) frozenOpAccepted = true;
            if (ok && amount > 0) {
                spendTimes.push(block.timestamp);
                spendAmounts.push(amount);
            }
            executed.push();
            Signed storage s = executed[executed.length - 1];
            s.op = op;
            s.sig = sig;
            s.proof = proof;
        } catch {
            // Rejected (policy / frozen). The leaf is NOT consumed on-chain; a production SDK would
            // still burn it locally. Here we burn it too, never re-signing the same leaf.
            nextAgentLeaf++;
        }
    }

    function replay(uint256 idx) external {
        if (executed.length == 0) return;
        Signed storage s = executed[idx % executed.length];
        try vault.executeAgentOp(s.op, s.sig, s.proof, 0) {
            reuseAccepted = true;
        } catch {}
    }

    function guardianFreeze() external {
        uint256 bal = address(vault).balance;
        vm.prank(guardian);
        vault.freeze();
        if (address(vault).balance != bal) guardianMovedFunds = true;
    }

    function guardianTriesOwnerOp(uint256 amount) external {
        uint256 bal = address(vault).balance;
        OperationLib.Operation memory op = OperationLib.Operation({
            opType: 19,
            keysetId: 1,
            leafIndex: 0,
            target: guardian,
            value: amount % 5 ether,
            data: abi.encode(address(0)),
            maxRelayerFee: 0,
            deadline: type(uint64).max
        });
        vm.prank(guardian);
        try vault.executeOwnerOp(op, new bytes(2144), new bytes32[](4), 0) {} catch {}
        vm.prank(guardian);
        try vault.executeAgentOp(op, new bytes(2144), new bytes32[](6), 0) {} catch {}
        if (address(vault).balance != bal) guardianMovedFunds = true;
    }

    function ownerUnfreeze() external {
        if (nextOwnerLeaf >= 15) return;
        OperationLib.Operation memory op = OperationLib.Operation({
            opType: 20,
            keysetId: 1,
            leafIndex: nextOwnerLeaf++,
            target: address(0),
            value: 0,
            data: "",
            maxRelayerFee: 0,
            deadline: type(uint64).max
        });
        (bytes memory sig, bytes32[] memory proof) = ownerKs.sign(op);
        vault.executeOwnerOp(op, sig, proof, 0);
    }
}

contract VaultInvariantsTest is Test {
    VaultFactory internal factory;
    AgentVault internal vault;
    VaultHandler internal handler;
    uint128 internal constant DAILY = 3 ether;

    function setUp() public {
        vm.warp(1_800_000_000);
        factory = new VaultFactory(address(this), IFeeManager(address(0)), type(uint256).max, type(uint256).max);
        address predicted = factory.predictAddress(address(this), bytes32(0));
        TestKeyset ownerKs = new TestKeyset(block.chainid, predicted, 1, keccak256("io"), 4);
        TestKeyset agentKs = new TestKeyset(block.chainid, predicted, 2, keccak256("ia"), 6);
        address guardian = makeAddr("guardian");
        address recipient = makeAddr("recipient");

        AgentVault.PolicyParams memory p;
        p.config = Policy.Config({expiry: 0, paused: false, allowAnyNativeRecipient: false, maxRelayerFee: 0});
        p.limits = new Policy.TokenLimitUpdate[](1);
        p.limits[0] = Policy.TokenLimitUpdate(address(0), 1 ether, DAILY);
        p.allows = new Policy.AllowUpdate[](1);
        p.allows[0] = Policy.AllowUpdate(recipient, bytes4(0), true);

        vault = factory.createVault(
            bytes32(0),
            AgentVault.KeysetParams(ownerKs.root(), 4),
            AgentVault.KeysetParams(agentKs.root(), 6),
            guardian,
            p,
            false
        );
        vm.deal(address(vault), 1000 ether);
        handler = new VaultHandler(vault, agentKs, ownerKs, guardian, recipient);
        targetContract(address(handler));
    }

    /// forge-config: default.invariant.runs = 16
    /// forge-config: default.invariant.depth = 40
    /// forge-config: ci.invariant.runs = 64
    /// forge-config: ci.invariant.depth = 60
    /// forge-config: deep.invariant.runs = 500
    /// forge-config: deep.invariant.depth = 100
    function invariant_dailyLimitNeverExceeded() public view {
        uint256 n = handler.spendCount();
        for (uint256 i = 0; i < n; ++i) {
            uint256 ti = handler.spendTimes(i);
            uint256 sum;
            for (uint256 j = 0; j <= i; ++j) {
                uint256 tj = handler.spendTimes(j);
                if (tj + 24 hours > ti) sum += handler.spendAmounts(j);
            }
            assertLe(sum, DAILY, "rolling 24h spend exceeded dailyLimit");
        }
    }

    /// forge-config: default.invariant.runs = 16
    /// forge-config: default.invariant.depth = 40
    /// forge-config: deep.invariant.runs = 300
    /// forge-config: deep.invariant.depth = 100
    function invariant_leafNeverReused() public view {
        assertFalse(handler.reuseAccepted());
    }

    /// forge-config: default.invariant.runs = 16
    /// forge-config: default.invariant.depth = 40
    /// forge-config: deep.invariant.runs = 300
    /// forge-config: deep.invariant.depth = 100
    function invariant_frozenRejectsAgentOps() public view {
        assertFalse(handler.frozenOpAccepted());
    }

    /// forge-config: default.invariant.runs = 16
    /// forge-config: default.invariant.depth = 40
    /// forge-config: deep.invariant.runs = 300
    /// forge-config: deep.invariant.depth = 100
    function invariant_guardianCannotMoveFunds() public view {
        assertFalse(handler.guardianMovedFunds());
    }

    /// forge-config: default.invariant.runs = 16
    /// forge-config: default.invariant.depth = 40
    /// forge-config: deep.invariant.runs = 300
    /// forge-config: deep.invariant.depth = 100
    function invariant_usedCountMatchesBitmap() public view {
        AgentVault.Keyset memory k = vault.getKeyset(2);
        assertEq(k.used, handler.successes());
        uint256 bits = vault.usedBitmapWord(2, 0);
        uint256 pop;
        while (bits != 0) {
            pop += bits & 1;
            bits >>= 1;
        }
        assertEq(pop, k.used);
    }
}
