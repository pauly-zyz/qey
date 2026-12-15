// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {WOTS} from "../../src/crypto/WOTS.sol";
import {KeysetMerkle} from "../../src/crypto/KeysetMerkle.sol";

/// @dev Reference WOTS+ signer in Solidity (tests only). Mirrors packages/sdk/src/crypto/wots.ts.
library WotsSigner {
    bytes32 internal constant SK_TAG = keccak256("QKEY.WOTS.SK.v1");

    struct Ctx {
        uint256 chainId;
        address vault;
        uint256 keysetId;
        bytes32 seed;
    }

    function sk(Ctx memory c, uint256 leafIndex, uint256 i) internal pure returns (bytes32) {
        return keccak256(abi.encode(SK_TAG, c.seed, c.keysetId, leafIndex, i));
    }

    function step(bytes32 tweak, uint256 i, uint256 j, bytes32 x) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(tweak, bytes32((uint256(1) << 248) | (i << 8) | j), x));
    }

    function chainFn(bytes32 tweak, uint256 i, bytes32 x, uint256 start, uint256 steps)
        internal
        pure
        returns (bytes32)
    {
        for (uint256 j = start; j < start + steps; ++j) {
            x = step(tweak, i, j, x);
        }
        return x;
    }

    function digits(bytes32 digest) internal pure returns (uint256[67] memory d) {
        uint256 csum;
        for (uint256 i = 0; i < 64; ++i) {
            d[i] = (uint256(digest) >> (252 - 4 * i)) & 15;
            csum += 15 - d[i];
        }
        d[64] = (csum >> 8) & 15;
        d[65] = (csum >> 4) & 15;
        d[66] = csum & 15;
    }

    function publicKey(Ctx memory c, uint256 leafIndex) internal pure returns (bytes32) {
        bytes32 tweak = WOTS.leafTweak(c.chainId, c.vault, c.keysetId, leafIndex);
        bytes memory buf = abi.encodePacked(tweak, bytes32(uint256(2) << 248));
        for (uint256 i = 0; i < 67; ++i) {
            buf = bytes.concat(buf, chainFn(tweak, i, sk(c, leafIndex, i), 0, 15));
        }
        return keccak256(buf);
    }

    function sign(Ctx memory c, uint256 leafIndex, bytes32 digest) internal pure returns (bytes memory sig) {
        bytes32 tweak = WOTS.leafTweak(c.chainId, c.vault, c.keysetId, leafIndex);
        uint256[67] memory d = digits(digest);
        for (uint256 i = 0; i < 67; ++i) {
            sig = bytes.concat(sig, chainFn(tweak, i, sk(c, leafIndex, i), 0, d[i]));
        }
    }

    /// @dev Builds the full tree; returns root and the proof for `leafIndex`.
    function tree(Ctx memory c, uint8 height, uint256 leafIndex)
        internal
        pure
        returns (bytes32 root, bytes32[] memory proof)
    {
        uint256 n = uint256(1) << height;
        bytes32[] memory level = new bytes32[](n);
        for (uint256 i = 0; i < n; ++i) {
            level[i] = KeysetMerkle.hashLeaf(publicKey(c, i));
        }
        proof = new bytes32[](height);
        uint256 idx = leafIndex;
        for (uint256 h = 0; h < height; ++h) {
            proof[h] = level[idx ^ 1];
            bytes32[] memory next = new bytes32[](level.length / 2);
            for (uint256 i = 0; i < next.length; ++i) {
                next[i] = KeysetMerkle.hashNode(level[2 * i], level[2 * i + 1]);
            }
            level = next;
            idx >>= 1;
        }
        root = level[0];
    }
}
