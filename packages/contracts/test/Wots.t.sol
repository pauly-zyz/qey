// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CryptoHarness} from "./harness/CryptoHarness.sol";
import {WotsSigner} from "./utils/WotsSigner.sol";
import {WOTS} from "../src/crypto/WOTS.sol";
import {KeysetMerkle} from "../src/crypto/KeysetMerkle.sol";

contract WotsTest is Test {
    CryptoHarness internal h;

    function setUp() public {
        h = new CryptoHarness();
    }

    function _ctx(bytes32 seed) internal pure returns (WotsSigner.Ctx memory) {
        return WotsSigner.Ctx({chainId: 99_801, vault: address(0xBEEF), keysetId: 2, seed: seed});
    }

    function _verify(
        WotsSigner.Ctx memory c,
        uint256 leafIndex,
        bytes32 digest,
        bytes memory sig,
        bytes32[] memory proof,
        bytes32 root
    ) internal view returns (bool) {
        bytes32 tweak = h.leafTweak(c.chainId, c.vault, c.keysetId, leafIndex);
        bytes32 pk = h.recoverPublicKey(tweak, digest, sig);
        return h.computeRoot(pk, leafIndex, 4, proof) == root;
    }

    /// forge-config: default.fuzz.runs = 32
    /// forge-config: ci.fuzz.runs = 128
    /// forge-config: deep.fuzz.runs = 2000
    function testFuzz_signVerify(bytes32 seed, bytes32 digest, uint8 leafRaw) public view {
        WotsSigner.Ctx memory c = _ctx(seed);
        uint256 leafIndex = leafRaw % 16;
        (bytes32 root, bytes32[] memory proof) = WotsSigner.tree(c, 4, leafIndex);
        bytes memory sig = WotsSigner.sign(c, leafIndex, digest);
        assertTrue(_verify(c, leafIndex, digest, sig, proof, root));
    }

    /// forge-config: default.fuzz.runs = 32
    /// forge-config: ci.fuzz.runs = 128
    /// forge-config: deep.fuzz.runs = 2000
    function testFuzz_tamperedRejected(
        bytes32 seed,
        bytes32 digest,
        uint8 leafRaw,
        uint16 bytePos,
        uint8 bit,
        bytes32 otherDigest
    ) public view {
        vm.assume(otherDigest != digest);
        WotsSigner.Ctx memory c = _ctx(seed);
        uint256 leafIndex = leafRaw % 16;
        (bytes32 root, bytes32[] memory proof) = WotsSigner.tree(c, 4, leafIndex);
        bytes memory sig = WotsSigner.sign(c, leafIndex, digest);

        // Different message.
        assertFalse(_verify(c, leafIndex, otherDigest, sig, proof, root));
        // Different leaf index (proof for another position).
        assertFalse(_verify(c, (leafIndex + 1) % 16, digest, sig, proof, root));
        // Flipped signature bit.
        bytes memory bad = bytes.concat(sig);
        bad[bytePos % bad.length] ^= bytes1(uint8(1) << (bit % 8));
        assertFalse(_verify(c, leafIndex, digest, bad, proof, root));
        // Other vault (context binding).
        WotsSigner.Ctx memory c2 = c;
        c2.vault = address(0xCAFE);
        assertFalse(_verify(c2, leafIndex, digest, sig, proof, root));
    }

    function test_rejectsBadSignatureLength() public {
        vm.expectRevert(abi.encodeWithSelector(WOTS.InvalidSignatureLength.selector, 2143));
        h.recoverPublicKey(bytes32(0), bytes32(0), new bytes(2143));
    }

    function test_rejectsBadProofLength() public {
        vm.expectRevert(abi.encodeWithSelector(KeysetMerkle.InvalidProofLength.selector, 4, 3));
        h.computeRoot(bytes32(0), 0, 4, new bytes32[](3));
    }

    function test_rejectsLeafOutOfRange() public {
        vm.expectRevert(abi.encodeWithSelector(KeysetMerkle.LeafIndexOutOfRange.selector, 16, 16));
        h.computeRoot(bytes32(0), 16, 4, new bytes32[](4));
    }

    function test_merklePrefixesDiffer() public pure {
        bytes32 a = keccak256("a");
        bytes32 b = keccak256("b");
        assertTrue(KeysetMerkle.hashLeaf(a) != keccak256(abi.encodePacked(a)));
        assertTrue(KeysetMerkle.hashNode(a, b) != KeysetMerkle.hashNode(b, a));
        assertEq(KeysetMerkle.hashLeaf(a), keccak256(abi.encodePacked(bytes1(0x00), a)));
        assertEq(KeysetMerkle.hashNode(a, b), keccak256(abi.encodePacked(bytes1(0x01), a, b)));
    }

    /// @dev Gas benchmark (library execution only). Message digit value d costs 15 - d chain steps,
    ///      and the checksum balances it, so all-0xff digests are cheapest and all-zero most expensive.
    function test_gas_verify() public {
        WotsSigner.Ctx memory c = _ctx(keccak256("gas"));
        (bytes32 root, bytes32[] memory proof) = WotsSigner.tree(c, 4, 3);
        bytes32 tweak = h.leafTweak(c.chainId, c.vault, c.keysetId, 3);
        bytes32[3] memory digests = [bytes32(0), bytes32(type(uint256).max), keccak256("typical")];
        string[3] memory labels = ["verify_h4_worst_digest_zero", "verify_h4_best_digest_ff", "verify_h4_typical"];
        for (uint256 k = 0; k < 3; ++k) {
            bytes memory sig = WotsSigner.sign(c, 3, digests[k]);
            (bytes32 r, uint256 gasUsed) = h.measureVerify(tweak, digests[k], sig, 3, 4, proof);
            assertEq(r, root);
            vm.snapshotValue(labels[k], gasUsed);
        }
        // Average over random digests.
        uint256 total;
        for (uint256 k = 0; k < 16; ++k) {
            bytes32 d = keccak256(abi.encode("avg", k));
            bytes memory sig = WotsSigner.sign(c, 3, d);
            (, uint256 gasUsed) = h.measureVerify(tweak, d, sig, 3, 4, proof);
            total += gasUsed;
        }
        vm.snapshotValue("verify_h4_avg16", total / 16);
    }
}
