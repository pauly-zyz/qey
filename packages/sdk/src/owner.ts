import { encodeAbiParameters, getAddress, type Address, type Hex, type PublicClient } from "viem";
import { agentVaultAbi, vaultFactoryAbi } from "./abi/index.js";
import { OpType } from "./crypto/operation.js";
import { BaseClient, type SubmitResult } from "./client.js";
import { NATIVE } from "./policy.js";

export interface PolicyConfigInput {
  expiry: bigint; // 0 = never
  paused: boolean;
  allowAnyNativeRecipient: boolean;
  maxRelayerFee: bigint;
}

export interface TokenLimitInput {
  token: Address; // NATIVE (zero address) = native ETH
  maxPerTx: bigint;
  dailyLimit: bigint;
}

export interface AllowInput {
  target: Address;
  selector: Hex; // 4 bytes; 0x00000000 = plain native (ETH) transfer to `target`
  allowed: boolean;
}

export interface PolicyInput {
  config: PolicyConfigInput;
  limits: TokenLimitInput[];
  allows: AllowInput[];
}

const keysetParamsType = {
  type: "tuple",
  components: [
    { name: "root", type: "bytes32" },
    { name: "height", type: "uint8" },
  ],
} as const;
const configType = {
  type: "tuple",
  components: [
    { name: "expiry", type: "uint64" },
    { name: "paused", type: "bool" },
    { name: "allowAnyNativeRecipient", type: "bool" },
    { name: "maxRelayerFee", type: "uint128" },
  ],
} as const;
const limitsType = {
  type: "tuple[]",
  components: [
    { name: "token", type: "address" },
    { name: "maxPerTx", type: "uint128" },
    { name: "dailyLimit", type: "uint128" },
  ],
} as const;
const allowsType = {
  type: "tuple[]",
  components: [
    { name: "target", type: "address" },
    { name: "selector", type: "bytes4" },
    { name: "allowed", type: "bool" },
  ],
} as const;

export const encodeRefill = (p: {
  root: Hex;
  height: number;
  expectedKeysetId: bigint;
  payWithQkey: boolean;
  maxFee: bigint;
}): Hex =>
  encodeAbiParameters(
    [keysetParamsType, { type: "uint256" }, { type: "bool" }, { type: "uint256" }],
    [{ root: p.root, height: p.height }, p.expectedKeysetId, p.payWithQkey, p.maxFee],
  );

export const encodeRevoke = (keysetId: bigint): Hex =>
  encodeAbiParameters([{ type: "uint256" }], [keysetId]);

export const encodeSetPolicy = (p: PolicyInput): Hex =>
  encodeAbiParameters([configType, limitsType, allowsType], [p.config, p.limits, p.allows]);

export const encodeWithdraw = (token: Address): Hex =>
  encodeAbiParameters([{ type: "address" }], [token]);

export const encodeRotateOwner = (p: {
  root: Hex;
  height: number;
  expectedKeysetId: bigint;
}): Hex =>
  encodeAbiParameters(
    [keysetParamsType, { type: "uint256" }],
    [{ root: p.root, height: p.height }, p.expectedKeysetId],
  );

const ZERO: Address = NATIVE;

/** Owner-side client: WOTS+-signed administration with the owner keyset. */
export class OwnerClient extends BaseClient {
  protected readonly kind = "owner" as const;

  async nextKeysetId(): Promise<bigint> {
    return (await this.publicClient.readContract({
      address: this.vault,
      abi: agentVaultAbi,
      functionName: "nextKeysetId",
    })) as bigint;
  }

  async execute(opType: number, target: Address, value: bigint, data: Hex): Promise<SubmitResult> {
    await this.syncLeaves();
    const remaining = this.state.remaining();
    if (remaining <= 1 && opType !== OpType.OwnerRotateOwnerKeyset) {
      throw new Error("only one owner key left: it is reserved for rotating the owner keyset");
    }
    const maxRelayerFee = await this.maxFee(null);
    const { leafIndex, signed } = await this.reserveAndSign({
      opType,
      target,
      value,
      data,
      maxRelayerFee,
    });
    if (this.submitter?.type === "relayer") {
      const q = await this.submitter.relayer.quote(this.vault, "owner");
      await this.simulateOnChain(signed, q.relayer, maxRelayerFee);
    }
    return this.submit(signed, leafIndex);
  }

  refill(p: {
    root: Hex;
    height: number;
    expectedKeysetId: bigint;
    payWithQkey?: boolean;
    maxFee?: bigint;
  }) {
    return this.execute(
      OpType.OwnerRefill,
      ZERO,
      0n,
      encodeRefill({ payWithQkey: false, maxFee: 0n, ...p }),
    );
  }

  revoke(keysetId: bigint) {
    return this.execute(OpType.OwnerRevoke, ZERO, 0n, encodeRevoke(keysetId));
  }

  setPolicy(p: PolicyInput) {
    return this.execute(OpType.OwnerSetPolicy, ZERO, 0n, encodeSetPolicy(p));
  }

  withdraw(p: { to: Address; amount: bigint; token?: Address }) {
    return this.execute(
      OpType.OwnerWithdraw,
      getAddress(p.to),
      p.amount,
      encodeWithdraw(p.token ?? NATIVE),
    );
  }

  unfreeze() {
    return this.execute(OpType.OwnerUnfreeze, ZERO, 0n, "0x");
  }

  rotateOwnerKeyset(p: { root: Hex; height: number; expectedKeysetId: bigint }) {
    return this.execute(OpType.OwnerRotateOwnerKeyset, ZERO, 0n, encodeRotateOwner(p));
  }

  setGuardian(guardian: Address) {
    return this.execute(OpType.OwnerSetGuardian, getAddress(guardian), 0n, "0x");
  }

  ownerCall(p: { target: Address; value: bigint; data: Hex }) {
    return this.execute(OpType.OwnerCall, getAddress(p.target), p.value, p.data);
  }
}

/** Arguments for VaultFactory.createVault, shaped for viem. */
export function createVaultArgs(p: {
  salt: Hex;
  ownerRoot: Hex;
  ownerHeight: number;
  agentRoot?: Hex;
  agentHeight?: number;
  guardian?: Address;
  policy: PolicyInput;
  payWithQkey?: boolean;
}) {
  return [
    p.salt,
    { root: p.ownerRoot, height: p.ownerHeight },
    { root: p.agentRoot ?? (`0x${"00".repeat(32)}` as Hex), height: p.agentHeight ?? 0 },
    p.guardian ?? ZERO,
    { config: p.policy.config, limits: p.policy.limits, allows: p.policy.allows },
    p.payWithQkey ?? false,
  ] as const;
}

export async function predictVaultAddress(
  publicClient: PublicClient,
  factory: Address,
  creator: Address,
  salt: Hex,
): Promise<Address> {
  return (await publicClient.readContract({
    address: factory,
    abi: vaultFactoryAbi,
    functionName: "predictAddress",
    args: [creator, salt],
  })) as Address;
}
