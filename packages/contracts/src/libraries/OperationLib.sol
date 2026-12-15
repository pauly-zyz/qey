// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title OperationLib
/// @notice EIP-712 encoding of QKEY vault operations. The resulting digest is the message signed
///         with a single WOTS+ leaf. Spec: docs/CRYPTO.md.
library OperationLib {
    /// @notice A signed vault operation.
    /// @param opType Operation kind (see {OpType}); agent and owner operations share this struct.
    /// @param keysetId Keyset the signing leaf belongs to.
    /// @param leafIndex Index of the one-time leaf within the keyset.
    /// @param target Call target (agent call) or op-specific address (owner ops).
    /// @param value Native-token value (agent call) or op-specific amount.
    /// @param data Calldata (agent call) or ABI-encoded owner-op parameters.
    /// @param maxRelayerFee Maximum native token the vault may pay the submitting relayer.
    /// @param deadline Unix timestamp after which the operation is invalid.
    struct Operation {
        uint8 opType;
        uint256 keysetId;
        uint256 leafIndex;
        address target;
        uint256 value;
        bytes data;
        uint256 maxRelayerFee;
        uint256 deadline;
    }

    string internal constant NAME = "QKEY Agent Vault";
    string internal constant VERSION = "1";

    bytes32 internal constant DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 internal constant OPERATION_TYPEHASH = keccak256(
        "Operation(uint8 opType,uint256 keysetId,uint256 leafIndex,address target,uint256 value,bytes data,uint256 maxRelayerFee,uint256 deadline)"
    );

    /// @notice EIP-712 domain separator for `vault` on `chainId`.
    function domainSeparator(uint256 chainId, address vault) internal pure returns (bytes32) {
        return keccak256(abi.encode(DOMAIN_TYPEHASH, keccak256(bytes(NAME)), keccak256(bytes(VERSION)), chainId, vault));
    }

    /// @notice EIP-712 struct hash of `op`.
    function structHash(Operation calldata op) internal pure returns (bytes32) {
        return keccak256(
            abi.encode(
                OPERATION_TYPEHASH,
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
    }

    /// @notice Final digest: keccak256("\x19\x01" || domainSeparator || structHash).
    function digest(Operation calldata op, uint256 chainId, address vault) internal pure returns (bytes32 d) {
        bytes32 ds = domainSeparator(chainId, vault);
        bytes32 sh = structHash(op);
        assembly ("memory-safe") {
            let ptr := mload(0x40)
            mstore(ptr, hex"1901")
            mstore(add(ptr, 0x02), ds)
            mstore(add(ptr, 0x22), sh)
            d := keccak256(ptr, 0x42)
        }
    }
}
