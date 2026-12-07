// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title KeysetMerkle
/// @notice Positional binary Merkle tree over compressed WOTS+ public keys.
/// @dev Leaf and internal nodes use distinct one-byte prefixes (0x00 / 0x01) to rule out
///      second-preimage attacks that reinterpret an internal node as a leaf. Spec: docs/CRYPTO.md.
library KeysetMerkle {
    /// @notice Smallest supported tree height (16 leaves).
    uint8 internal constant MIN_HEIGHT = 4;
    /// @notice Largest supported tree height (1024 leaves).
    uint8 internal constant MAX_HEIGHT = 10;

    error InvalidProofLength(uint256 expected, uint256 actual);
    error LeafIndexOutOfRange(uint256 leafIndex, uint256 leafCount);

    /// @notice Hash of a leaf: keccak256(0x00 || pk).
    function hashLeaf(bytes32 pk) internal pure returns (bytes32 h) {
        assembly ("memory-safe") {
            mstore8(0x00, 0x00)
            mstore(0x01, pk)
            h := keccak256(0x00, 0x21)
        }
    }

    /// @notice Hash of an internal node: keccak256(0x01 || left || right).
    function hashNode(bytes32 left, bytes32 right) internal pure returns (bytes32 h) {
        assembly ("memory-safe") {
            let ptr := mload(0x40)
            mstore8(ptr, 0x01)
            mstore(add(ptr, 0x01), left)
            mstore(add(ptr, 0x21), right)
            h := keccak256(ptr, 0x41)
        }
    }

    /// @notice Computes the root implied by `pk` at `leafIndex` with authentication path `proof`.
    /// @dev Reverts unless `proof.length == height` and `leafIndex < 2**height`.
    function computeRoot(bytes32 pk, uint256 leafIndex, uint8 height, bytes32[] calldata proof)
        internal
        pure
        returns (bytes32 node)
    {
        if (proof.length != height) revert InvalidProofLength(height, proof.length);
        uint256 leafCount = uint256(1) << height;
        if (leafIndex >= leafCount) revert LeafIndexOutOfRange(leafIndex, leafCount);
        node = hashLeaf(pk);
        uint256 index = leafIndex;
        for (uint256 i = 0; i < proof.length; ++i) {
            node = (index & 1 == 0) ? hashNode(node, proof[i]) : hashNode(proof[i], node);
            index >>= 1;
        }
    }
}
