import { hashTypedData, keccak256, type Address, type Hex } from "viem";

/** Operation types. Must match AgentVault.sol. */
export const OpType = {
  AgentCall: 1,
  OwnerRefill: 16,
  OwnerRevoke: 17,
  OwnerSetPolicy: 18,
  OwnerWithdraw: 19,
  OwnerUnfreeze: 20,
  OwnerRotateOwnerKeyset: 21,
  OwnerSetGuardian: 22,
  OwnerCall: 23,
} as const;
export type OpType = (typeof OpType)[keyof typeof OpType];

/** A vault operation, signed with exactly one WOTS+ leaf. */
export interface Operation {
  opType: number;
  keysetId: bigint;
  leafIndex: bigint;
  target: Address;
  value: bigint;
  data: Hex;
  maxRelayerFee: bigint;
  deadline: bigint;
}

/** Protocol constant fixed by the deployed mainnet contracts (it predates the QKEY rename): never change. */
export const EIP712_DOMAIN_NAME = "QEY Agent Vault";
export const EIP712_DOMAIN_VERSION = "1";

export const OPERATION_TYPES = {
  Operation: [
    { name: "opType", type: "uint8" },
    { name: "keysetId", type: "uint256" },
    { name: "leafIndex", type: "uint256" },
    { name: "target", type: "address" },
    { name: "value", type: "uint256" },
    { name: "data", type: "bytes" },
    { name: "maxRelayerFee", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

/** EIP-712 digest of an operation for `vault` on `chainId` (mirrors OperationLib.digest). */
export function operationDigest(op: Operation, chainId: bigint, vault: Address): Hex {
  return hashTypedData({
    domain: {
      name: EIP712_DOMAIN_NAME,
      version: EIP712_DOMAIN_VERSION,
      chainId,
      verifyingContract: vault,
    },
    types: OPERATION_TYPES,
    primaryType: "Operation",
    message: op,
  });
}

export const dataHash = (data: Hex): Hex => keccak256(data);
