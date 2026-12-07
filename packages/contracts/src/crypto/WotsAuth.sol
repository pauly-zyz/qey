// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {WOTS} from "./WOTS.sol";
import {KeysetMerkle} from "./KeysetMerkle.sol";

/// @title WotsAuth
/// @notice Combines WOTS+ public-key recovery and Merkle authentication into one check.
library WotsAuth {
    /// @notice Returns true iff `sig` is a valid WOTS+ signature on `digest` by leaf `leafIndex`
    ///         of the keyset with Merkle `root` and `height`, in the context (chainId, vault, keysetId).
    /// @dev Reverts on malformed input (bad signature length, proof length or leaf index).
    function verify(
        uint256 chainId,
        address vault,
        uint256 keysetId,
        uint256 leafIndex,
        bytes32 digest,
        bytes calldata sig,
        bytes32[] calldata proof,
        bytes32 root,
        uint8 height
    ) internal pure returns (bool) {
        bytes32 tweak = WOTS.leafTweak(chainId, vault, keysetId, leafIndex);
        bytes32 pk = WOTS.recoverPublicKey(tweak, digest, sig);
        return KeysetMerkle.computeRoot(pk, leafIndex, height, proof) == root;
    }
}
