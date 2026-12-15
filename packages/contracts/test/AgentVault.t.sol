// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {VaultTestBase} from "./utils/VaultTestBase.sol";
import {TestKeyset} from "./utils/TestKeyset.sol";
import {AgentVault} from "../src/AgentVault.sol";
import {Policy} from "../src/libraries/Policy.sol";
import {OperationLib} from "../src/libraries/OperationLib.sol";
import {MockTarget, ReentrantTarget, RejectingReceiver} from "./mocks/Mocks.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract AgentVaultTest is VaultTestBase {
    // ------------------------------------------------------------ initialization

    function test_initialState() public view {
        assertTrue(vault.initialized());
        assertEq(vault.ownerKeysetId(), 1);
        assertEq(vault.activeAgentKeysetId(), 2);
        assertEq(vault.nextKeysetId(), 3);
        assertEq(vault.guardian(), guardian);
        assertEq(vault.factory(), address(factory));
        assertEq(vault.remainingLeaves(1), 16);
        assertEq(vault.remainingLeaves(2), 16);
        AgentVault.Keyset memory k = vault.getKeyset(2);
        assertEq(k.root, agentKs.root());
        assertEq(k.kind, 2);
        assertEq(vault.tokenLimit(address(0)).dailyLimit, NATIVE_DAILY);
        assertTrue(vault.isAllowed(recipient, bytes4(0)));
        assertEq(vault.policyConfig().maxRelayerFee, MAX_RELAYER_FEE);
        assertEq(vault.domainSeparator(), OperationLib.domainSeparator(block.chainid, address(vault)));
    }

    function test_initializeOnlyFactoryOnce() public {
        AgentVault.PolicyParams memory p = _defaultPolicy();
        vm.expectRevert(AgentVault.NotFactory.selector);
        vault.initialize(AgentVault.KeysetParams(bytes32(uint256(1)), 4), AgentVault.KeysetParams(0, 0), address(0), p);
        vm.prank(address(factory));
        vm.expectRevert(AgentVault.AlreadyInitialized.selector);
        vault.initialize(AgentVault.KeysetParams(bytes32(uint256(1)), 4), AgentVault.KeysetParams(0, 0), address(0), p);
    }

    function test_operationDigestView() public {
        OperationLib.Operation memory op = _agentOp(recipient, 1, "");
        bytes32 expected = keccak256(
            abi.encodePacked(
                hex"1901",
                vault.domainSeparator(),
                keccak256(
                    abi.encode(
                        OperationLib.OPERATION_TYPEHASH,
                        op.opType,
                        op.keysetId,
                        op.leafIndex,
                        op.target,
                        op.value,
                        keccak256(op.data),
                        op.maxRelayerFee,
                        op.deadline
                    )
                )
            )
        );
        assertEq(vault.operationDigest(op), expected);
    }

    // ------------------------------------------------------------ agent: happy path

    function test_agentNativeTransfer() public {
        uint256 before = recipient.balance;
        OperationLib.Operation memory op = _agentOp(recipient, 0.5 ether, "");
        vm.expectEmit(true, true, false, false, address(vault));
        emit AgentVault.LeafUsed(2, 0);
        assertTrue(_execAgent(op, agentKs, 0.001 ether));
        assertEq(recipient.balance, before + 0.5 ether);
        assertEq(relayer.balance, 0.001 ether);
        assertTrue(vault.isLeafUsed(2, 0));
        assertEq(vault.usedBitmapWord(2, 0), 1);
        assertEq(vault.remainingLeaves(2), 15);
        assertEq(vault.remainingDaily(address(0)), NATIVE_DAILY - 0.5 ether);
        assertEq(vault.spentInWindow(address(0)), 0.5 ether);
    }

    function test_agentCallWithValue() public {
        OperationLib.Operation memory op = _agentOp(address(target), 0.2 ether, abi.encodeCall(MockTarget.ping, (7)));
        assertTrue(_execAgent(op));
        assertEq(target.counter(), 7);
        assertEq(target.received(), 0.2 ether);
    }

    function test_agentErc20TransferCounted() public {
        OperationLib.Operation memory op =
            _agentOp(address(token), 0, abi.encodeCall(IERC20.transfer, (recipient, 60e18)));
        assertTrue(_execAgent(op));
        assertEq(token.balanceOf(recipient), 60e18);
        assertEq(vault.remainingDaily(address(token)), TOKEN_DAILY - 60e18);
    }

    function test_agentErc20ApproveAndTransferFromCounted() public {
        assertTrue(_execAgent(_agentOp(address(token), 0, abi.encodeCall(IERC20.approve, (recipient, 50e18)))));
        assertEq(vault.spentInWindow(address(token)), 50e18);
        assertTrue(
            _execAgent(
                _agentOp(address(token), 0, abi.encodeCall(IERC20.transferFrom, (address(vault), recipient, 10e18)))
            ) == false // vault has no allowance for itself -> call fails, accounting rolled back
        );
        assertEq(vault.spentInWindow(address(token)), 50e18);
    }

    // ------------------------------------------------------------ agent: one-time leaves

    function test_leafReuseRejected() public {
        OperationLib.Operation memory op = _agentOp(recipient, 0.1 ether, "");
        (bytes memory sig, bytes32[] memory proof) = agentKs.sign(op);
        vm.prank(relayer);
        vault.executeAgentOp(op, sig, proof, 0);
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(AgentVault.LeafAlreadyUsed.selector, 2, 0));
        vault.executeAgentOp(op, sig, proof, 0);
    }

    function test_leafReuseWithDifferentMessageRejected() public {
        OperationLib.Operation memory op = _agentOp(recipient, 0.1 ether, "");
        _execAgent(op);
        op.value = 0.2 ether; // same leaf, new message (signer misuse) -> still rejected by bitmap
        _expectAgentRevert(op, abi.encodeWithSelector(AgentVault.LeafAlreadyUsed.selector, 2, 0));
    }

    function test_keysetExhaustionStopsAgent() public {
        for (uint256 i = 0; i < 16; ++i) {
            _execAgent(_agentOp(address(target), 0, abi.encodeCall(MockTarget.ping, (1))));
        }
        assertEq(vault.remainingLeaves(2), 0);
        // Leaf index 16 does not exist in a height-4 tree.
        OperationLib.Operation memory op = _agentOp(address(target), 0, abi.encodeCall(MockTarget.ping, (1)));
        op.leafIndex = 15;
        _expectAgentRevert(op, abi.encodeWithSelector(AgentVault.LeafAlreadyUsed.selector, 2, 15));
    }

    // ------------------------------------------------------------ agent: authentication failures

    function test_invalidSignatureRejected() public {
        OperationLib.Operation memory op = _agentOp(recipient, 0.1 ether, "");
        (bytes memory sig, bytes32[] memory proof) = agentKs.sign(op);
        sig[5] ^= 0x01;
        vm.prank(relayer);
        vm.expectRevert(AgentVault.InvalidSignature.selector);
        vault.executeAgentOp(op, sig, proof, 0);
    }

    function test_tamperedOpRejected() public {
        OperationLib.Operation memory op = _agentOp(recipient, 0.1 ether, "");
        (bytes memory sig, bytes32[] memory proof) = agentKs.sign(op);
        op.target = makeAddr("attacker");
        vm.prank(relayer);
        vm.expectRevert(AgentVault.InvalidSignature.selector);
        vault.executeAgentOp(op, sig, proof, 0);
    }

    function test_ownerKeysetCannotSignAgentOps() public {
        OperationLib.Operation memory op = _agentOp(recipient, 0.1 ether, "");
        op.keysetId = 1;
        (bytes memory sig, bytes32[] memory proof) = ownerKs.sign(op);
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(AgentVault.WrongKeyset.selector, 1));
        vault.executeAgentOp(op, sig, proof, 0);
    }

    function test_agentKeysetCannotSignOwnerOps() public {
        OperationLib.Operation memory op = _ownerOp(20, address(0), 0, "");
        op.keysetId = 2;
        (bytes memory sig, bytes32[] memory proof) = agentKs.sign(op);
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(AgentVault.WrongKeyset.selector, 2));
        vault.executeOwnerOp(op, sig, proof, 0);
    }

    function test_wrongOpTypeRejected() public {
        OperationLib.Operation memory op = _agentOp(recipient, 0.1 ether, "");
        op.opType = 2;
        _expectAgentRevert(op, abi.encodeWithSelector(AgentVault.InvalidOpType.selector, 2));
        OperationLib.Operation memory o = _ownerOp(15, address(0), 0, "");
        (bytes memory sig, bytes32[] memory proof) = ownerKs.sign(o);
        vm.expectRevert(abi.encodeWithSelector(AgentVault.InvalidOpType.selector, 15));
        vault.executeOwnerOp(o, sig, proof, 0);
        o.opType = 24;
        vm.expectRevert(abi.encodeWithSelector(AgentVault.InvalidOpType.selector, 24));
        vault.executeOwnerOp(o, sig, proof, 0);
    }

    function test_deadline() public {
        OperationLib.Operation memory op = _agentOp(recipient, 0.1 ether, "");
        op.deadline = block.timestamp - 1;
        _expectAgentRevert(op, abi.encodeWithSelector(AgentVault.Expired.selector, op.deadline));
    }

    // ------------------------------------------------------------ agent: policy

    function test_frozenRejectsAgentOps() public {
        vm.prank(guardian);
        vault.freeze();
        _expectAgentRevert(_agentOp(recipient, 0.1 ether, ""), abi.encodeWithSelector(AgentVault.VaultFrozen.selector));
    }

    function test_pausedRejectsAgentOps() public {
        AgentVault.PolicyParams memory p = _defaultPolicy();
        p.config.paused = true;
        _execOwner(
            _ownerOp(
                18, address(0), 0, abi.encode(p.config, new Policy.TokenLimitUpdate[](0), new Policy.AllowUpdate[](0))
            )
        );
        _expectAgentRevert(_agentOp(recipient, 0.1 ether, ""), abi.encodeWithSelector(Policy.PolicyPaused.selector));
    }

    function test_policyExpiry() public {
        uint64 expiry = vault.policyConfig().expiry;
        vm.warp(uint256(expiry) + 1);
        _expectAgentRevert(
            _agentOp(recipient, 0.1 ether, ""), abi.encodeWithSelector(Policy.PolicyExpired.selector, expiry)
        );
    }

    function test_allowlist() public {
        address stranger = makeAddr("stranger");
        _expectAgentRevert(
            _agentOp(stranger, 0.1 ether, ""),
            abi.encodeWithSelector(Policy.TargetNotAllowed.selector, stranger, bytes4(0))
        );
        bytes memory data = abi.encodeCall(MockTarget.bigReturn, ());
        _expectAgentRevert(
            _agentOp(address(target), 0, data),
            abi.encodeWithSelector(Policy.TargetNotAllowed.selector, address(target), MockTarget.bigReturn.selector)
        );
        _expectAgentRevert(
            _agentOp(address(target), 0, hex"0102"), abi.encodeWithSelector(Policy.MalformedCalldata.selector)
        );
    }

    function test_allowAnyNativeRecipient() public {
        AgentVault.PolicyParams memory p = _defaultPolicy();
        p.config.allowAnyNativeRecipient = true;
        _execOwner(
            _ownerOp(
                18, address(0), 0, abi.encode(p.config, new Policy.TokenLimitUpdate[](0), new Policy.AllowUpdate[](0))
            )
        );
        address stranger = makeAddr("stranger");
        assertTrue(_execAgent(_agentOp(stranger, 0.1 ether, "")));
        assertEq(stranger.balance, 0.1 ether);
    }

    function test_maxPerTx() public {
        _expectAgentRevert(
            _agentOp(recipient, NATIVE_PER_TX + 1, ""),
            abi.encodeWithSelector(Policy.ExceedsMaxPerTx.selector, address(0), NATIVE_PER_TX + 1, NATIVE_PER_TX)
        );
        _expectAgentRevert(
            _agentOp(address(token), 0, abi.encodeCall(IERC20.transfer, (recipient, TOKEN_PER_TX + 1))),
            abi.encodeWithSelector(Policy.ExceedsMaxPerTx.selector, address(token), TOKEN_PER_TX + 1, TOKEN_PER_TX)
        );
    }

    function test_dailyLimitRolling() public {
        for (uint256 i = 0; i < 3; ++i) {
            _execAgent(_agentOp(recipient, 1 ether, ""));
        }
        _expectAgentRevert(
            _agentOp(recipient, 1, ""), abi.encodeWithSelector(Policy.ExceedsDailyLimit.selector, address(0), 1, 0)
        );
        // 24 hours later the earliest spend may still be inside the conservative window.
        vm.warp(block.timestamp + 24 hours);
        assertLe(vault.remainingDaily(address(0)), NATIVE_DAILY);
        // After 26 hours everything has rolled out.
        vm.warp(block.timestamp + 2 hours);
        assertEq(vault.remainingDaily(address(0)), NATIVE_DAILY);
        assertTrue(_execAgent(_agentOp(recipient, 1 ether, "")));
    }

    function test_tokenNotEnabled() public {
        AgentVault.PolicyParams memory p = _defaultPolicy();
        Policy.TokenLimitUpdate[] memory l = new Policy.TokenLimitUpdate[](1);
        l[0] = Policy.TokenLimitUpdate(address(0), 0, 0);
        _execOwner(_ownerOp(18, address(0), 0, abi.encode(p.config, l, new Policy.AllowUpdate[](0))));
        _expectAgentRevert(
            _agentOp(recipient, 1, ""), abi.encodeWithSelector(Policy.TokenNotEnabled.selector, address(0))
        );
    }

    function test_invalidLimitRejected() public {
        AgentVault.PolicyParams memory p = _defaultPolicy();
        Policy.TokenLimitUpdate[] memory l = new Policy.TokenLimitUpdate[](1);
        l[0] = Policy.TokenLimitUpdate(address(0), 2, 1);
        OperationLib.Operation memory op =
            _ownerOp(18, address(0), 0, abi.encode(p.config, l, new Policy.AllowUpdate[](0)));
        (bytes memory sig, bytes32[] memory proof) = ownerKs.sign(op);
        vm.expectRevert(abi.encodeWithSelector(Policy.InvalidLimit.selector, address(0)));
        vault.executeOwnerOp(op, sig, proof, 0);
    }

    function test_malformedErc20Calldata() public {
        bytes memory short = abi.encodePacked(Policy.ERC20_TRANSFER, uint256(1));
        _expectAgentRevert(
            _agentOp(address(token), 0, short), abi.encodeWithSelector(Policy.MalformedCalldata.selector)
        );
        bytes memory shortFrom = abi.encodePacked(Policy.ERC20_TRANSFER_FROM, uint256(1), uint256(2));
        _expectAgentRevert(
            _agentOp(address(token), 0, shortFrom), abi.encodeWithSelector(Policy.MalformedCalldata.selector)
        );
    }

    function test_selfCallRejected() public {
        AgentVault.PolicyParams memory p = _defaultPolicy();
        p.config.allowAnyNativeRecipient = true;
        _execOwner(
            _ownerOp(
                18, address(0), 0, abi.encode(p.config, new Policy.TokenLimitUpdate[](0), new Policy.AllowUpdate[](0))
            )
        );
        _expectAgentRevert(_agentOp(address(vault), 0, ""), abi.encodeWithSelector(AgentVault.SelfCall.selector));
    }

    // ------------------------------------------------------------ agent: failure semantics

    function test_failedCallBurnsLeafAndRollsBack() public {
        OperationLib.Operation memory op = _agentOp(address(target), 0.5 ether, abi.encodeCall(MockTarget.fail, ()));
        assertFalse(_execAgent(op, agentKs, 0.001 ether));
        assertTrue(vault.isLeafUsed(2, 0));
        assertEq(vault.spentInWindow(address(0)), 0);
        assertEq(relayer.balance, 0.001 ether);
    }

    function test_gasGriefingReverts() public {
        OperationLib.Operation memory op = _agentOp(address(target), 0, abi.encodeCall(MockTarget.burnGas, ()));
        (bytes memory sig, bytes32[] memory proof) = agentKs.sign(op);
        vm.prank(relayer);
        vm.expectRevert(AgentVault.InsufficientGas.selector);
        vault.executeAgentOp{gas: 600_000}(op, sig, proof, 0);
        assertFalse(vault.isLeafUsed(2, 0));
    }

    function test_relayerFeeCaps() public {
        OperationLib.Operation memory op = _agentOp(recipient, 0.1 ether, "");
        op.maxRelayerFee = 1 ether; // above policy cap
        (bytes memory sig, bytes32[] memory proof) = agentKs.sign(op);
        vm.prank(relayer);
        vm.expectRevert(
            abi.encodeWithSelector(AgentVault.RelayerFeeTooHigh.selector, MAX_RELAYER_FEE + 1, MAX_RELAYER_FEE)
        );
        vault.executeAgentOp(op, sig, proof, MAX_RELAYER_FEE + 1);

        OperationLib.Operation memory op2 = _agentOp(recipient, 0.1 ether, "");
        op2.maxRelayerFee = 0.002 ether; // below policy cap
        (sig, proof) = agentKs.sign(op2);
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(AgentVault.RelayerFeeTooHigh.selector, 0.003 ether, 0.002 ether));
        vault.executeAgentOp(op2, sig, proof, 0.003 ether);
    }

    function test_relayerPaymentFailureReverts() public {
        RejectingReceiver rr = new RejectingReceiver();
        OperationLib.Operation memory op = _agentOp(recipient, 0.1 ether, "");
        (bytes memory sig, bytes32[] memory proof) = agentKs.sign(op);
        vm.prank(address(rr));
        vm.expectRevert(AgentVault.RelayerPaymentFailed.selector);
        vault.executeAgentOp(op, sig, proof, 0.001 ether);
    }

    function test_reentrancyBlocked() public {
        ReentrantTarget rt = new ReentrantTarget();
        // Inner op: a valid agent op signed with leaf 1, replayed from within the call.
        OperationLib.Operation memory inner = _agentOp(recipient, 0.1 ether, "");
        (bytes memory isig, bytes32[] memory iproof) = agentKs.sign(inner);
        rt.arm(address(vault), abi.encodeCall(AgentVault.executeAgentOp, (inner, isig, iproof, 0)));

        AgentVault.PolicyParams memory p = _defaultPolicy();
        Policy.AllowUpdate[] memory a = new Policy.AllowUpdate[](1);
        a[0] = Policy.AllowUpdate(address(rt), ReentrantTarget.attack.selector, true);
        _execOwner(_ownerOp(18, address(0), 0, abi.encode(p.config, new Policy.TokenLimitUpdate[](0), a)));

        OperationLib.Operation memory outer = _agentOp(address(rt), 0, abi.encodeCall(ReentrantTarget.attack, ()));
        vm.recordLogs();
        assertFalse(_execAgent(outer)); // inner reentry reverts -> outer call reports failure
        assertFalse(vault.isLeafUsed(2, 0));
        assertTrue(vault.isLeafUsed(2, 1));
        // The inner signature remains valid and can be used once, normally.
        vm.prank(relayer);
        assertTrue(vault.executeAgentOp(inner, isig, iproof, 0));
        assertEq(ReentrancyGuard.ReentrancyGuardReentrantCall.selector, bytes4(0x3ee5aeb5));
    }

    function test_returnDataTruncated() public {
        AgentVault.PolicyParams memory p = _defaultPolicy();
        Policy.AllowUpdate[] memory a = new Policy.AllowUpdate[](1);
        a[0] = Policy.AllowUpdate(address(target), MockTarget.bigReturn.selector, true);
        _execOwner(_ownerOp(18, address(0), 0, abi.encode(p.config, new Policy.TokenLimitUpdate[](0), a)));
        assertTrue(_execAgent(_agentOp(address(target), 0, abi.encodeCall(MockTarget.bigReturn, ()))));
    }

    // ------------------------------------------------------------ replay protection

    function test_crossVaultReplayRejected() public {
        AgentVault vaultA = vault;
        OperationLib.Operation memory op = _agentOp(recipient, 0.1 ether, "");
        (bytes memory sig, bytes32[] memory proof) = agentKs.sign(op);

        // Second vault with the SAME keyset roots would still not accept vault A's signature,
        // because both the digest and the leaf tweak bind the vault address.
        address creator2 = makeAddr("creator2");
        address predicted = factory.predictAddress(creator2, SALT);
        AgentVault.KeysetParams memory o = AgentVault.KeysetParams(ownerKs.root(), 4);
        AgentVault.KeysetParams memory a = AgentVault.KeysetParams(agentKs.root(), 4);
        AgentVault.PolicyParams memory p = _defaultPolicy();
        vm.prank(creator2);
        AgentVault vaultB = factory.createVault(SALT, o, a, address(0), p, false);
        assertEq(address(vaultB), predicted);
        vm.deal(address(vaultB), 1 ether);
        vm.prank(relayer);
        vm.expectRevert(AgentVault.InvalidSignature.selector);
        vaultB.executeAgentOp(op, sig, proof, 0);

        vm.prank(relayer);
        assertTrue(vaultA.executeAgentOp(op, sig, proof, 0));
    }

    function test_crossChainReplayRejected() public {
        OperationLib.Operation memory op = _agentOp(recipient, 0.1 ether, "");
        (bytes memory sig, bytes32[] memory proof) = agentKs.sign(op);
        vm.chainId(4663);
        vm.prank(relayer);
        vm.expectRevert(AgentVault.InvalidSignature.selector);
        vault.executeAgentOp(op, sig, proof, 0);
    }

    // ------------------------------------------------------------ guardian

    function test_onlyGuardianFreezes() public {
        vm.expectRevert(AgentVault.NotGuardian.selector);
        vault.freeze();
        vm.prank(guardian);
        vm.expectEmit(true, false, false, false, address(vault));
        emit AgentVault.Frozen(guardian);
        vault.freeze();
        assertTrue(vault.frozen());
    }

    function test_noGuardianMeansNobodyFreezes() public {
        _execOwner(_ownerOp(22, address(0), 0, ""));
        assertEq(vault.guardian(), address(0));
        vm.prank(address(0));
        vm.expectRevert(AgentVault.NotGuardian.selector);
        vault.freeze();
    }

    // ------------------------------------------------------------ owner operations

    function test_ownerWithdrawNativeAndToken() public {
        address to = makeAddr("to");
        _execOwner(_ownerOp(19, to, 2 ether, abi.encode(address(0))));
        assertEq(to.balance, 2 ether);
        _execOwner(_ownerOp(19, to, 5e18, abi.encode(address(token))));
        assertEq(token.balanceOf(to), 5e18);
    }

    function test_ownerWithdrawNativeFailure() public {
        RejectingReceiver rr = new RejectingReceiver();
        OperationLib.Operation memory op = _ownerOp(19, address(rr), 1 ether, abi.encode(address(0)));
        (bytes memory sig, bytes32[] memory proof) = ownerKs.sign(op);
        vm.expectRevert(AgentVault.TransferFailed.selector);
        vault.executeOwnerOp(op, sig, proof, 0);
    }

    function test_ownerOpsWorkWhileFrozen() public {
        vm.prank(guardian);
        vault.freeze();
        address to = makeAddr("to");
        _execOwner(_ownerOp(19, to, 1 ether, abi.encode(address(0))));
        assertEq(to.balance, 1 ether);
        _execOwner(_ownerOp(20, address(0), 0, ""));
        assertFalse(vault.frozen());
        assertTrue(_execAgent(_agentOp(recipient, 0.1 ether, "")));
    }

    function test_refill() public {
        TestKeyset newKs = new TestKeyset(block.chainid, address(vault), 3, keccak256("agent2"), 4);
        _execOwner(
            _ownerOp(
                16, address(0), 0, abi.encode(AgentVault.KeysetParams(newKs.root(), 4), uint256(3), false, uint256(0))
            )
        );
        assertEq(vault.activeAgentKeysetId(), 3);
        assertTrue(vault.getKeyset(2).revoked);
        assertEq(vault.remainingLeaves(2), 0);
        // Old keyset no longer accepted.
        OperationLib.Operation memory old = _agentOp(recipient, 0.1 ether, "");
        old.keysetId = 2;
        _expectAgentRevert(old, abi.encodeWithSelector(AgentVault.WrongKeyset.selector, 2));
        agentLeaf = 0;
        OperationLib.Operation memory op = _agentOp(recipient, 0.1 ether, "");
        assertEq(op.keysetId, 3);
        assertTrue(_execAgent(op, newKs, 0));
    }

    function test_refillUnexpectedKeysetId() public {
        OperationLib.Operation memory op = _ownerOp(
            16, address(0), 0, abi.encode(AgentVault.KeysetParams(keccak256("r"), 4), uint256(9), false, uint256(0))
        );
        (bytes memory sig, bytes32[] memory proof) = ownerKs.sign(op);
        vm.expectRevert(abi.encodeWithSelector(AgentVault.UnexpectedKeysetId.selector, 9, 3));
        vault.executeOwnerOp(op, sig, proof, 0);
    }

    function test_refillInvalidParams() public {
        OperationLib.Operation memory op = _ownerOp(
            16, address(0), 0, abi.encode(AgentVault.KeysetParams(keccak256("r"), 11), uint256(3), false, uint256(0))
        );
        (bytes memory sig, bytes32[] memory proof) = ownerKs.sign(op);
        vm.expectRevert(AgentVault.InvalidKeysetParams.selector);
        vault.executeOwnerOp(op, sig, proof, 0);
    }

    function test_revoke() public {
        _execOwner(_ownerOp(17, address(0), 0, abi.encode(uint256(2))));
        assertEq(vault.activeAgentKeysetId(), 0);
        assertTrue(vault.getKeyset(2).revoked);
        OperationLib.Operation memory op = _agentOp(recipient, 0.1 ether, "");
        op.keysetId = 2;
        _expectAgentRevert(op, abi.encodeWithSelector(AgentVault.WrongKeyset.selector, 2));
    }

    function test_revokeOwnerKeysetNotAllowed() public {
        OperationLib.Operation memory op = _ownerOp(17, address(0), 0, abi.encode(uint256(1)));
        (bytes memory sig, bytes32[] memory proof) = ownerKs.sign(op);
        vm.expectRevert(abi.encodeWithSelector(AgentVault.WrongKeyset.selector, 1));
        vault.executeOwnerOp(op, sig, proof, 0);
    }

    function test_rotateOwnerKeyset() public {
        TestKeyset newOwner = new TestKeyset(block.chainid, address(vault), 3, keccak256("owner2"), 4);
        _execOwner(_ownerOp(21, address(0), 0, abi.encode(AgentVault.KeysetParams(newOwner.root(), 4), uint256(3))));
        assertEq(vault.ownerKeysetId(), 3);
        assertTrue(vault.getKeyset(1).revoked);
        // Old owner keyset rejected.
        OperationLib.Operation memory op = _ownerOp(20, address(0), 0, "");
        op.keysetId = 1;
        (bytes memory sig, bytes32[] memory proof) = ownerKs.sign(op);
        vm.expectRevert(abi.encodeWithSelector(AgentVault.WrongKeyset.selector, 1));
        vault.executeOwnerOp(op, sig, proof, 0);
        // New owner keyset works.
        ownerLeaf = 0;
        _execOwner(_ownerOp(20, address(0), 0, ""), newOwner, 0);
    }

    function test_rotateUnexpectedId() public {
        OperationLib.Operation memory op =
            _ownerOp(21, address(0), 0, abi.encode(AgentVault.KeysetParams(keccak256("x"), 4), uint256(7)));
        (bytes memory sig, bytes32[] memory proof) = ownerKs.sign(op);
        vm.expectRevert(abi.encodeWithSelector(AgentVault.UnexpectedKeysetId.selector, 7, 3));
        vault.executeOwnerOp(op, sig, proof, 0);
    }

    function test_lastOwnerLeafReservedForRotation() public {
        for (uint256 i = 0; i < 15; ++i) {
            _execOwner(_ownerOp(20, address(0), 0, ""));
        }
        OperationLib.Operation memory op = _ownerOp(20, address(0), 0, "");
        (bytes memory sig, bytes32[] memory proof) = ownerKs.sign(op);
        vm.expectRevert(AgentVault.LastOwnerLeafReserved.selector);
        vault.executeOwnerOp(op, sig, proof, 0);

        ownerLeaf = 15;
        TestKeyset newOwner = new TestKeyset(block.chainid, address(vault), 3, keccak256("owner2"), 4);
        _execOwner(_ownerOp(21, address(0), 0, abi.encode(AgentVault.KeysetParams(newOwner.root(), 4), uint256(3))));
        assertEq(vault.ownerKeysetId(), 3);
    }

    function test_setGuardian() public {
        address g2 = makeAddr("g2");
        _execOwner(_ownerOp(22, g2, 0, ""));
        assertEq(vault.guardian(), g2);
        vm.prank(guardian);
        vm.expectRevert(AgentVault.NotGuardian.selector);
        vault.freeze();
    }

    function test_ownerCall() public {
        _execOwner(_ownerOp(23, address(target), 0.3 ether, abi.encodeCall(MockTarget.ping, (5))));
        assertEq(target.counter(), 5);
        assertEq(target.received(), 0.3 ether);

        OperationLib.Operation memory op = _ownerOp(23, address(target), 0, abi.encodeCall(MockTarget.fail, ()));
        (bytes memory sig, bytes32[] memory proof) = ownerKs.sign(op);
        vm.expectRevert();
        vault.executeOwnerOp(op, sig, proof, 0);

        OperationLib.Operation memory self = _ownerOp(23, address(vault), 0, "");
        (sig, proof) = ownerKs.sign(self);
        vm.expectRevert(AgentVault.SelfCall.selector);
        vault.executeOwnerOp(self, sig, proof, 0);
    }

    function test_ownerRelayerFee() public {
        OperationLib.Operation memory op = _ownerOp(20, address(0), 0, "");
        _execOwner(op, ownerKs, 0.005 ether);
        assertEq(relayer.balance, 0.005 ether);
        OperationLib.Operation memory op2 = _ownerOp(20, address(0), 0, "");
        (bytes memory sig, bytes32[] memory proof) = ownerKs.sign(op2);
        vm.expectRevert(abi.encodeWithSelector(AgentVault.RelayerFeeTooHigh.selector, 1 ether, MAX_RELAYER_FEE));
        vault.executeOwnerOp(op2, sig, proof, 1 ether);
    }

    function test_revokedOwnerKeysetRejectedEvenIfIdMatches() public {
        // Defensive: _authenticateAndConsume checks `revoked` for any keyset.
        OperationLib.Operation memory op = _agentOp(recipient, 0.1 ether, "");
        _execOwner(_ownerOp(17, address(0), 0, abi.encode(uint256(2))));
        op.keysetId = 2;
        _expectAgentRevert(op, abi.encodeWithSelector(AgentVault.WrongKeyset.selector, 2));
    }

    // ------------------------------------------------------------ receive / NFTs

    function test_receiveAndDepositCap() public {
        vm.deal(address(this), 100 ether);
        (bool ok,) = address(vault).call{value: 1 ether}("");
        assertTrue(ok);
        factory.setGuardedLaunch(12 ether, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(AgentVault.DepositCapExceeded.selector, 13 ether, 12 ether));
        (ok,) = address(vault).call{value: 2 ether}("");
        // expectRevert on a low-level call: the call itself does not revert the test.
        ok;
    }

    function test_supportsTokenReceivers() public {
        assertTrue(vault.supportsInterface(0x4e2312e0)); // IERC1155Receiver
        assertEq(vault.onERC721Received(address(0), address(0), 0, ""), bytes4(0x150b7a02));
    }
}
