// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {WotsSigner} from "./WotsSigner.sol";
import {KeysetMerkle} from "../../src/crypto/KeysetMerkle.sol";
import {OperationLib} from "../../src/libraries/OperationLib.sol";

/// @dev A keyset whose Merkle levels are cached in storage so signing is cheap after setup.
contract TestKeyset {
    WotsSigner.Ctx public ctx;
    uint8 public height;
    bytes32[][] internal levels;

    constructor(uint256 chainId, address vault, uint256 keysetId, bytes32 seed, uint8 height_) {
        ctx = WotsSigner.Ctx({chainId: chainId, vault: vault, keysetId: keysetId, seed: seed});
        height = height_;
        uint256 n = uint256(1) << height_;
        bytes32[] memory level = new bytes32[](n);
        for (uint256 i = 0; i < n; ++i) {
            level[i] = KeysetMerkle.hashLeaf(WotsSigner.publicKey(ctx, i));
        }
        levels.push(level);
        while (level.length > 1) {
            bytes32[] memory next = new bytes32[](level.length / 2);
            for (uint256 i = 0; i < next.length; ++i) {
                next[i] = KeysetMerkle.hashNode(level[2 * i], level[2 * i + 1]);
            }
            levels.push(next);
            level = next;
        }
    }

    function root() public view returns (bytes32) {
        return levels[height][0];
    }

    function keysetId() external view returns (uint256) {
        return ctx.keysetId;
    }

    function proof(uint256 leafIndex) public view returns (bytes32[] memory p) {
        p = new bytes32[](height);
        uint256 idx = leafIndex;
        for (uint256 h = 0; h < height; ++h) {
            p[h] = levels[h][idx ^ 1];
            idx >>= 1;
        }
    }

    function signDigest(uint256 leafIndex, bytes32 digest) public view returns (bytes memory) {
        return WotsSigner.sign(ctx, leafIndex, digest);
    }

    /// @notice Signs `op` for (chainId, vault) of this keyset. Returns signature and proof.
    function sign(OperationLib.Operation memory op) external view returns (bytes memory sig, bytes32[] memory p) {
        bytes32 d = _digest(op);
        sig = signDigest(op.leafIndex, d);
        p = proof(op.leafIndex);
    }

    function _digest(OperationLib.Operation memory op) internal view returns (bytes32) {
        bytes32 ds = OperationLib.domainSeparator(ctx.chainId, ctx.vault);
        bytes32 sh = keccak256(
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
        );
        return keccak256(abi.encodePacked(hex"1901", ds, sh));
    }
}
