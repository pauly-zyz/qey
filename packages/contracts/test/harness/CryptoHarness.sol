// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {WOTS} from "../../src/crypto/WOTS.sol";
import {KeysetMerkle} from "../../src/crypto/KeysetMerkle.sol";
import {WotsAuth} from "../../src/crypto/WotsAuth.sol";
import {OperationLib} from "../../src/libraries/OperationLib.sol";

/// @dev Exposes the crypto libraries with calldata arguments for tests and gas measurement.
contract CryptoHarness {
    function leafTweak(uint256 chainId, address vault, uint256 keysetId, uint256 leafIndex)
        external
        pure
        returns (bytes32)
    {
        return WOTS.leafTweak(chainId, vault, keysetId, leafIndex);
    }

    function recoverPublicKey(bytes32 tweak, bytes32 digest, bytes calldata sig) external pure returns (bytes32) {
        return WOTS.recoverPublicKey(tweak, digest, sig);
    }

    function computeRoot(bytes32 pk, uint256 leafIndex, uint8 height, bytes32[] calldata proof)
        external
        pure
        returns (bytes32)
    {
        return KeysetMerkle.computeRoot(pk, leafIndex, height, proof);
    }

    function digest(OperationLib.Operation calldata op, uint256 chainId, address vault)
        external
        pure
        returns (bytes32)
    {
        return OperationLib.digest(op, chainId, vault);
    }

    function verifyOp(
        OperationLib.Operation calldata op,
        uint256 chainId,
        address vault,
        bytes calldata sig,
        bytes32[] calldata proof,
        bytes32 root,
        uint8 height
    ) external pure returns (bool) {
        bytes32 d = OperationLib.digest(op, chainId, vault);
        return WotsAuth.verify(chainId, vault, op.keysetId, op.leafIndex, d, sig, proof, root, height);
    }

    /// @dev Returns the computed root and the gas spent inside the libraries (excludes call overhead).
    function measureVerify(
        bytes32 tweak,
        bytes32 digest,
        bytes calldata sig,
        uint256 leafIndex,
        uint8 height,
        bytes32[] calldata proof
    ) external view returns (bytes32 root, uint256 gasUsed) {
        uint256 g = gasleft();
        bytes32 pk = WOTS.recoverPublicKey(tweak, digest, sig);
        root = KeysetMerkle.computeRoot(pk, leafIndex, height, proof);
        gasUsed = g - gasleft();
    }
}
