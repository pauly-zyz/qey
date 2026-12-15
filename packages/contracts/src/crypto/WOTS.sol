// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title WOTS
/// @notice Verifier for QKEY's WOTS+ one-time signatures (keccak256, n = 32, w = 16, len = 67).
/// @dev Specification: docs/CRYPTO.md. Every hash is a tweakable hash bound to a per-leaf tweak that
///      commits to (chainId, vault, keysetId, leafIndex), plus the chain index and step, so a hash
///      evaluation can never be reused across positions, leaves, keysets, vaults or chains.
library WOTS {
    /// @notice Bytes per hash output.
    uint256 internal constant N = 32;
    /// @notice Winternitz parameter.
    uint256 internal constant W = 16;
    /// @notice Number of message digits (256 / log2(w)).
    uint256 internal constant LEN1 = 64;
    /// @notice Number of checksum digits.
    uint256 internal constant LEN2 = 3;
    /// @notice Total number of hash chains.
    uint256 internal constant LEN = 67;
    /// @notice Signature length in bytes (LEN * N).
    uint256 internal constant SIG_BYTES = 2144;

    /// @notice Domain tag for the per-leaf tweak.
    bytes32 internal constant LEAF_TAG = keccak256("QKEY.WOTS.LEAF.v1");
    /// @notice Domain byte (top byte of the address word) for chain-step evaluations.
    uint256 internal constant DOMAIN_CHAIN = 0x01;
    /// @notice Domain byte for public-key compression.
    uint256 internal constant DOMAIN_PK = 0x02;

    error InvalidSignatureLength(uint256 length);

    /// @notice Computes the tweak that binds every hash of one WOTS+ leaf to its context.
    function leafTweak(uint256 chainId, address vault, uint256 keysetId, uint256 leafIndex)
        internal
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(LEAF_TAG, chainId, vault, keysetId, leafIndex));
    }

    /// @notice Recomputes the compressed WOTS+ public key from a signature over `digest`.
    /// @dev The caller authenticates the result by checking it against a Merkle root. A wrong
    ///      signature yields an unrelated public key, never a revert (except for a bad length).
    /// @param tweak Output of {leafTweak}.
    /// @param digest 32-byte message (the EIP-712 operation digest).
    /// @param sig 67 concatenated 32-byte chain values.
    /// @return pk keccak256(tweak || DOMAIN_PK << 248 || pk_0 || ... || pk_66).
    function recoverPublicKey(bytes32 tweak, bytes32 digest, bytes calldata sig) internal pure returns (bytes32 pk) {
        if (sig.length != SIG_BYTES) revert InvalidSignatureLength(sig.length);
        assembly ("memory-safe") {
            // Scratch memory past the free memory pointer (not allocated, so memory-safe).
            // buf:   [tweak | address word | x]           (96 bytes) for chain steps
            // pkBuf: [tweak | DOMAIN_PK word | pk_0..66] (2208 bytes) for compression
            let buf := mload(0x40)
            let pkBuf := add(buf, 0x60)
            mstore(buf, tweak)
            mstore(pkBuf, tweak)
            mstore(add(pkBuf, 0x20), shl(248, DOMAIN_PK))
            let chainDomain := shl(248, DOMAIN_CHAIN)
            let csum := 0
            for { let i := 0 } lt(i, 67) { i := add(i, 1) } {
                let d
                switch lt(i, 64)
                case 1 {
                    // Message digit i: nibble i of the digest, most significant first.
                    d := and(shr(sub(252, shl(2, i)), digest), 15)
                    csum := add(csum, sub(15, d))
                }
                default {
                    // Checksum digit (i - 64): nibbles of csum, most significant first (shift 8, 4, 0).
                    d := and(shr(shl(2, sub(66, i)), csum), 15)
                }
                let x := calldataload(add(sig.offset, shl(5, i)))
                let adrs := or(chainDomain, shl(8, i))
                for { let j := d } lt(j, 15) { j := add(j, 1) } {
                    mstore(add(buf, 0x20), or(adrs, j))
                    mstore(add(buf, 0x40), x)
                    x := keccak256(buf, 0x60)
                }
                mstore(add(pkBuf, add(0x40, shl(5, i))), x)
            }
            pk := keccak256(pkBuf, 2208)
        }
    }
}
