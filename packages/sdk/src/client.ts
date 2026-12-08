import {
  encodeFunctionData,
  erc20Abi,
  getAddress,
  type Address,
  type Hex,
  type PublicClient,
  type WalletClient,
} from "viem";
import { agentVaultAbi } from "./abi/index.js";
import type { Keyset } from "./crypto/keyset.js";
import { OpType, operationDigest, type Operation } from "./crypto/operation.js";
import {
  NATIVE,
  simulatePolicy,
  spentAssets,
  selectorOf,
  type CallIntent,
  type PolicySnapshot,
  type SimulationResult,
} from "./policy.js";
import { RelayerClient, serializeOperation, type OpRecord } from "./relayer-api.js";
import type { LeafStateManager } from "./state/manager.js";

export interface SignedOperation {
  kind: "agent" | "owner";
  chainId: bigint;
  vault: Address;
  op: Operation;
  signature: Hex;
  proof: Hex[];
}

export interface SubmitResult {
  leafIndex: number;
  signed: SignedOperation;
  /** Relayer record (relayer path) */
  record?: OpRecord;
  /** Transaction hash (direct path or once known) */
  txHash?: Hex;
}

/** How signed operations reach the chain. */
export type Submitter =
  | { type: "relayer"; relayer: RelayerClient; waitForConfirmation?: boolean }
  | { type: "direct"; wallet: WalletClient };

export interface ClientOptions {
  publicClient: PublicClient;
  vault: Address;
  keyset: Keyset;
  state: LeafStateManager;
  submitter?: Submitter;
  /** Seconds until a signed operation expires (default 600). */
  deadlineSeconds?: number;
  /** Tokens included in status/limit reports in addition to native HYPE. */
  trackedTokens?: Address[];
}

export class PolicyViolationError extends Error {
  constructor(readonly result: SimulationResult) {
    super(`operation rejected by local policy check: ${result.reasons.join("; ")}`);
    this.name = "PolicyViolationError";
  }
}

export interface AssetStatus {
  token: Address;
  symbol: string;
  decimals: number;
  balance: bigint;
  maxPerTx: bigint;
  dailyLimit: bigint;
  remainingDaily: bigint;
}

export interface VaultStatus {
  vault: Address;
  chainId: bigint;
  frozen: boolean;
  paused: boolean;
  expiry: bigint;
  maxRelayerFee: bigint;
  keysetId: bigint;
  activeAgentKeysetId: bigint;
  keysetActive: boolean;
  keysLeftOnChain: bigint;
  keysLeftLocal: number;
  keysTotal: number;
  lowKeys: boolean;
  assets: AssetStatus[];
}

/** Shared signing/submission flow for agent and owner clients. */
abstract class BaseClient {
  readonly publicClient: PublicClient;
  readonly vault: Address;
  readonly keyset: Keyset;
  readonly state: LeafStateManager;
  readonly submitter?: Submitter;
  readonly deadlineSeconds: number;

  constructor(opts: ClientOptions) {
    this.publicClient = opts.publicClient;
    this.vault = getAddress(opts.vault);
    this.keyset = opts.keyset;
    this.state = opts.state;
    this.submitter = opts.submitter;
    this.deadlineSeconds = opts.deadlineSeconds ?? 600;
    if (getAddress(this.keyset.info.vault) !== this.vault)
      throw new Error("keyset belongs to another vault");
  }

  protected abstract readonly kind: "agent" | "owner";

  /** Pulls the on-chain used-leaf bitmap into local state. */
  async syncLeaves(): Promise<void> {
    const words = Math.ceil(this.keyset.size / 256);
    const reads = await Promise.all(
      Array.from({ length: words }, (_, w) =>
        this.publicClient.readContract({
          address: this.vault,
          abi: agentVaultAbi,
          functionName: "usedBitmapWord",
          args: [this.keyset.info.keysetId, BigInt(w)],
        }),
      ),
    );
    await this.state.syncFromChain(reads as bigint[]);
  }

  protected async chainTime(): Promise<bigint> {
    const block = await this.publicClient.getBlock();
    return block.timestamp;
  }

  /** Reserves a leaf (durably burned BEFORE signing), then signs. */
  protected async reserveAndSign(
    fields: Omit<Operation, "keysetId" | "leafIndex" | "deadline">,
  ): Promise<{ leafIndex: number; signed: SignedOperation }> {
    const deadline = (await this.chainTime()) + BigInt(this.deadlineSeconds);
    const leafIndex = await this.state.reserve();
    const op: Operation = {
      ...fields,
      keysetId: this.keyset.info.keysetId,
      leafIndex: BigInt(leafIndex),
      deadline,
    };
    const digest = (await this.publicClient.readContract({
      address: this.vault,
      abi: agentVaultAbi,
      functionName: "operationDigest",
      args: [op],
    })) as Hex;
    // Cross-check the on-chain digest with the local implementation before signing.
    const local = operationDigest(op, this.keyset.info.chainId, this.vault);
    if (local !== digest)
      throw new Error("digest mismatch between SDK and vault (wrong chain or contract?)");
    const s = this.keyset.signDigest(leafIndex, digest);
    return {
      leafIndex,
      signed: {
        kind: this.kind,
        chainId: this.keyset.info.chainId,
        vault: this.vault,
        op,
        signature: s.signature,
        proof: s.proof,
      },
    };
  }

  /** eth_call simulation of the vault entry point from `from`. Throws with the revert reason. */
  async simulateOnChain(
    signed: SignedOperation,
    from: Address,
    relayerFee: bigint,
  ): Promise<boolean | void> {
    const fn = signed.kind === "agent" ? "executeAgentOp" : "executeOwnerOp";
    const { result } = await this.publicClient.simulateContract({
      address: this.vault,
      abi: agentVaultAbi,
      functionName: fn,
      args: [signed.op, signed.signature, signed.proof, relayerFee],
      account: from,
    });
    return result as boolean | void;
  }

  /** Submits through the configured submitter. */
  protected async submit(signed: SignedOperation, leafIndex: number): Promise<SubmitResult> {
    const sub = this.submitter;
    if (!sub) return { leafIndex, signed };
    if (sub.type === "relayer") {
      let record = await sub.relayer.submit({
        kind: signed.kind,
        chainId: signed.chainId.toString(),
        vault: signed.vault,
        op: serializeOperation(signed.op),
        signature: signed.signature,
        proof: signed.proof,
      });
      if (sub.waitForConfirmation !== false) record = await sub.relayer.waitForOp(record.id);
      return { leafIndex, signed, record, txHash: record.txHash };
    }
    const account = sub.wallet.account;
    if (!account) throw new Error("wallet client has no account");
    const fn = signed.kind === "agent" ? "executeAgentOp" : "executeOwnerOp";
    const { request } = await this.publicClient.simulateContract({
      address: this.vault,
      abi: agentVaultAbi,
      functionName: fn,
      args: [signed.op, signed.signature, signed.proof, 0n],
      account,
    });
    const txHash = await sub.wallet.writeContract(request);
    await this.publicClient.waitForTransactionReceipt({ hash: txHash });
    return { leafIndex, signed, txHash };
  }

  protected async maxFee(policyCap: bigint | null): Promise<bigint> {
    const sub = this.submitter;
    if (sub?.type !== "relayer") return 0n;
    const q = await sub.relayer.quote(this.vault, this.kind);
    const quoted = BigInt(q.maxRelayerFee);
    return policyCap === null || quoted < policyCap ? quoted : policyCap;
  }
}

/** Agent-side client: status, local policy simulation, transfers and calls. */
export class QkeyClient extends BaseClient {
  protected readonly kind = "agent" as const;
  readonly trackedTokens: Address[];

  constructor(opts: ClientOptions) {
    super(opts);
    this.trackedTokens = (opts.trackedTokens ?? []).map(getAddress);
  }

  private read<T>(functionName: string, args: readonly unknown[] = []): Promise<T> {
    return this.publicClient.readContract({
      address: this.vault,
      abi: agentVaultAbi,
      functionName: functionName as never,
      args: args as never,
    }) as Promise<T>;
  }

  async getStatus(): Promise<VaultStatus> {
    await this.syncLeaves();
    const [frozen, config, activeId, keysLeft] = await Promise.all([
      this.read<boolean>("frozen"),
      this.read<{
        expiry: bigint;
        paused: boolean;
        allowAnyNativeRecipient: boolean;
        maxRelayerFee: bigint;
      }>("policyConfig"),
      this.read<bigint>("activeAgentKeysetId"),
      this.read<bigint>("remainingLeaves", [this.keyset.info.keysetId]),
    ]);
    const assets = await Promise.all(
      [NATIVE, ...this.trackedTokens].map((t) => this.assetStatus(t)),
    );
    const local = this.state.remaining();
    return {
      vault: this.vault,
      chainId: this.keyset.info.chainId,
      frozen,
      paused: config.paused,
      expiry: BigInt(config.expiry),
      maxRelayerFee: BigInt(config.maxRelayerFee),
      keysetId: this.keyset.info.keysetId,
      activeAgentKeysetId: activeId,
      keysetActive: activeId === this.keyset.info.keysetId,
      keysLeftOnChain: keysLeft,
      keysLeftLocal: local,
      keysTotal: this.keyset.size,
      lowKeys: local < this.keyset.size * 0.2,
      assets,
    };
  }

  async assetStatus(token: Address): Promise<AssetStatus> {
    const [limit, remainingDaily] = await Promise.all([
      this.read<{ maxPerTx: bigint; dailyLimit: bigint }>("tokenLimit", [token]),
      this.read<bigint>("remainingDaily", [token]),
    ]);
    if (token === NATIVE) {
      const balance = await this.publicClient.getBalance({ address: this.vault });
      return {
        token,
        symbol: "HYPE",
        decimals: 18,
        balance,
        maxPerTx: BigInt(limit.maxPerTx),
        dailyLimit: BigInt(limit.dailyLimit),
        remainingDaily,
      };
    }
    const [balance, symbol, decimals] = await Promise.all([
      this.publicClient.readContract({
        address: token,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [this.vault],
      }),
      this.publicClient
        .readContract({ address: token, abi: erc20Abi, functionName: "symbol" })
        .catch(() => "?"),
      this.publicClient
        .readContract({ address: token, abi: erc20Abi, functionName: "decimals" })
        .catch(() => 18),
    ]);
    return {
      token,
      symbol,
      decimals: Number(decimals),
      balance,
      maxPerTx: BigInt(limit.maxPerTx),
      dailyLimit: BigInt(limit.dailyLimit),
      remainingDaily,
    };
  }

  /** Reads the policy state relevant to `call` (one round of RPC reads). */
  async policySnapshot(call: CallIntent): Promise<PolicySnapshot> {
    const assets = spentAssets(call).map((a) => a.token);
    const [now, frozen, config, activeId, allowed, statuses] = await Promise.all([
      this.chainTime(),
      this.read<boolean>("frozen"),
      this.read<{
        expiry: bigint;
        paused: boolean;
        allowAnyNativeRecipient: boolean;
        maxRelayerFee: bigint;
      }>("policyConfig"),
      this.read<bigint>("activeAgentKeysetId"),
      this.read<boolean>("isAllowed", [call.target, selectorOf(call.data)]),
      Promise.all(assets.map((t) => this.assetStatus(t))),
    ]);
    const limits: PolicySnapshot["limits"] = {};
    const balances: Record<string, bigint> = {};
    for (const a of statuses) {
      limits[a.token.toLowerCase()] = {
        maxPerTx: a.maxPerTx,
        dailyLimit: a.dailyLimit,
        remainingDaily: a.remainingDaily,
      };
      balances[a.token.toLowerCase()] = a.balance;
    }
    return {
      now,
      frozen,
      paused: config.paused,
      expiry: BigInt(config.expiry),
      allowAnyNativeRecipient: config.allowAnyNativeRecipient,
      maxRelayerFee: BigInt(config.maxRelayerFee),
      activeAgentKeysetId: activeId,
      allowed,
      limits,
      balances,
    };
  }

  /** Local policy pre-check (no leaf is used). */
  async simulate(call: CallIntent): Promise<SimulationResult> {
    const snap = await this.policySnapshot(call);
    const res = simulatePolicy(call, snap);
    if (snap.activeAgentKeysetId !== this.keyset.info.keysetId) {
      res.ok = false;
      res.reasons.push(
        `this key file (keyset ${this.keyset.info.keysetId}) is not the active agent keyset (${snap.activeAgentKeysetId})`,
      );
    }
    if (this.state.remaining() === 0) {
      res.ok = false;
      res.reasons.push("no unused keys left in this key file (owner must refill)");
    }
    return res;
  }

  /** Executes an arbitrary agent call: pre-check, reserve leaf, sign, simulate, submit. */
  async call(call: CallIntent): Promise<SubmitResult> {
    await this.syncLeaves();
    const sim = await this.simulate(call);
    if (!sim.ok) throw new PolicyViolationError(sim);
    const snap = await this.policySnapshot(call);
    const maxRelayerFee = await this.maxFee(snap.maxRelayerFee);
    const { leafIndex, signed } = await this.reserveAndSign({
      opType: OpType.AgentCall,
      target: getAddress(call.target),
      value: call.value,
      data: call.data,
      maxRelayerFee,
    });
    // From here on the leaf is burned locally whatever happens.
    if (this.submitter?.type === "relayer") {
      const q = await this.submitter.relayer.quote(this.vault, "agent");
      await this.simulateOnChain(signed, q.relayer, maxRelayerFee);
    }
    return this.submit(signed, leafIndex);
  }

  /**
   * Reserves a leaf and signs an agent call WITHOUT submitting it (offline signing, custom
   * relaying). The leaf is burned locally even if the signed operation is never used.
   */
  async signCall(
    call: CallIntent,
    maxRelayerFee: bigint,
  ): Promise<{ leafIndex: number; signed: SignedOperation }> {
    await this.syncLeaves();
    return this.reserveAndSign({
      opType: OpType.AgentCall,
      target: getAddress(call.target),
      value: call.value,
      data: call.data,
      maxRelayerFee,
    });
  }

  /** Transfers native HYPE (token omitted) or an ERC-20 token. */
  transfer(p: { to: Address; amount: bigint; token?: Address }): Promise<SubmitResult> {
    if (!p.token || p.token === NATIVE)
      return this.call({ target: p.to, value: p.amount, data: "0x" });
    return this.call({
      target: p.token,
      value: 0n,
      data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [p.to, p.amount] }),
    });
  }
}

export { BaseClient };

/** @deprecated Renamed to {@link QkeyClient}; kept so code written for @qey/sdk 0.1.x keeps working. */
export const QeyClient = QkeyClient;
/** @deprecated Renamed to {@link QkeyClient}. */
export type QeyClient = QkeyClient;
