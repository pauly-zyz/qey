import { randomUUID } from "node:crypto";
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  decodeEventLog,
  getAddress,
  http,
  type Account,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type Transport,
  type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  agentVaultAbi,
  defineElysiumChain,
  deserializeOperation,
  vaultFactoryAbi,
  type HealthResponse,
  type OpKind,
  type OpRecord,
  type QuoteResponse,
  type SubmitOpRequest,
} from "@qey/sdk";
import type { RelayerConfig } from "./config.js";
import type { Metrics } from "./metrics.js";
import { OpStore, type StoredOp } from "./store.js";

export const RELAYER_VERSION = "0.1.0";

/** An error that maps directly to an HTTP response. */
export class RelayerHttpError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = "RelayerHttpError";
  }
}

export interface Logger {
  info(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

const silentLogger: Logger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** Extracts a readable revert reason (custom error name + args) from a viem error. */
export function revertReason(e: unknown): string {
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (r instanceof ContractFunctionRevertedError) {
      const name = r.data?.errorName ?? r.reason ?? "reverted";
      const args = r.data?.args
        ?.map((a) => (typeof a === "bigint" ? a.toString() : String(a)))
        .join(", ");
      return args ? `${name}(${args})` : name;
    }
    return e.shortMessage;
  }
  return e instanceof Error ? e.message : String(e);
}

function isRevert(e: unknown): boolean {
  return e instanceof BaseError && !!e.walk((x) => x instanceof ContractFunctionRevertedError);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface ServiceOptions {
  logger?: Logger;
  /** Override the RPC transport (tests). */
  transport?: Transport;
  /** Base delay for submission retries in ms. */
  retryBaseMs?: number;
}

/** Core relayer logic, independent of HTTP. */
export class RelayerService {
  readonly chain: Chain;
  readonly publicClient: PublicClient;
  readonly wallet: WalletClient<Transport, Chain, Account>;
  readonly account: Account;
  readonly store: OpStore;
  readonly log: Logger;
  lastBalance = 0n;
  private queue: string[] = [];
  private working = false;
  private nonce: number | null = null;
  private balanceTimer?: NodeJS.Timeout;
  private stopped = false;
  private readonly retryBaseMs: number;

  constructor(
    readonly config: RelayerConfig,
    privateKey: Hex,
    readonly metrics: Metrics,
    opts: ServiceOptions = {},
  ) {
    this.log = opts.logger ?? silentLogger;
    this.retryBaseMs = opts.retryBaseMs ?? 250;
    this.chain = defineElysiumChain({
      chainId: config.RELAYER_CHAIN_ID,
      name: `Elysium (${config.RELAYER_CHAIN_ID})`,
      rpcUrl: config.RELAYER_RPC_URL,
      testnet: true,
    });
    const t = opts.transport ?? http(config.RELAYER_RPC_URL, { retryCount: 3, retryDelay: 250 });
    this.publicClient = createPublicClient({
      chain: this.chain,
      transport: t,
      pollingInterval: 200,
    }) as PublicClient;
    this.account = privateKeyToAccount(privateKey);
    this.wallet = createWalletClient({ chain: this.chain, transport: t, account: this.account });
    this.store = new OpStore(config.RELAYER_DB_PATH);
  }

  get address(): Address {
    return this.account.address;
  }

  /** Verifies the RPC chain, resumes unfinished ops and starts the balance monitor. */
  async start(): Promise<void> {
    const id = await this.publicClient.getChainId();
    if (id !== this.config.RELAYER_CHAIN_ID) {
      throw new Error(`RPC chain id ${id} != RELAYER_CHAIN_ID ${this.config.RELAYER_CHAIN_ID}`);
    }
    await this.checkBalance();
    this.balanceTimer = setInterval(
      () => void this.checkBalance(),
      this.config.BALANCE_CHECK_SECONDS * 1000,
    );
    this.balanceTimer.unref();
    // Ops submitted before a restart: re-check receipts. Queued ones are retried.
    for (const op of this.store.byStatus("submitted")) void this.reconcile(op);
    for (const op of this.store.byStatus("queued")) this.enqueue(op.id);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.balanceTimer) clearInterval(this.balanceTimer);
    while (this.working) await sleep(20);
    this.store.close();
  }

  // ---------------------------------------------------------------- balance

  async checkBalance(): Promise<bigint> {
    try {
      this.lastBalance = await this.publicClient.getBalance({ address: this.address });
      this.metrics.balance.set(Number(this.lastBalance));
      if (this.lastBalance < this.config.MIN_BALANCE_WEI) {
        this.log.error(
          { balance: this.lastBalance.toString(), relayer: this.address },
          "relayer hot wallet balance low",
        );
        await this.alert(`QKEY relayer ${this.address} balance low: ${this.lastBalance} wei`);
      }
    } catch (e) {
      this.log.warn({ err: String(e) }, "balance check failed");
    }
    return this.lastBalance;
  }

  private async alert(text: string): Promise<void> {
    const url = this.config.ALERT_WEBHOOK_URL;
    if (!url) return;
    try {
      await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(5000),
      });
    } catch (e) {
      this.log.warn({ err: String(e) }, "alert webhook failed");
    }
  }

  async health(): Promise<HealthResponse> {
    const block = await this.publicClient.getBlockNumber();
    const low = this.lastBalance < this.config.MIN_BALANCE_WEI;
    return {
      status: low ? "degraded" : "ok",
      version: RELAYER_VERSION,
      chainId: String(this.config.RELAYER_CHAIN_ID),
      relayer: this.address,
      balance: this.lastBalance.toString(),
      lowBalance: low,
      blockNumber: block.toString(),
    };
  }

  // ---------------------------------------------------------------- quote

  async quote(vault: Address, kind: OpKind): Promise<QuoteResponse> {
    await this.assertVault(vault);
    const gasPrice = await this.publicClient.getGasPrice();
    const gas = kind === "agent" ? this.config.QUOTE_GAS_AGENT : this.config.QUOTE_GAS_OWNER;
    return {
      chainId: String(this.config.RELAYER_CHAIN_ID),
      relayer: this.address,
      maxRelayerFee: this.withMargin(gas * gasPrice).toString(),
      gasPrice: gasPrice.toString(),
      gasLimit: gas.toString(),
      validUntil: new Date(Date.now() + 60_000).toISOString(),
    };
  }

  private withMargin(cost: bigint): bigint {
    return (cost * BigInt(10_000 + this.config.FEE_MARGIN_BPS)) / 10_000n;
  }

  private async assertVault(vault: Address): Promise<void> {
    const ok = await this.publicClient.readContract({
      address: getAddress(this.config.RELAYER_FACTORY),
      abi: vaultFactoryAbi,
      functionName: "isVault",
      args: [vault],
    });
    if (!ok) {
      throw new RelayerHttpError(
        400,
        "vault is not registered in the QKEY VaultFactory",
        "UNKNOWN_VAULT",
      );
    }
  }

  // ---------------------------------------------------------------- submission

  /**
   * Validates, prices and simulates an operation, then queues it for submission.
   * Nothing reaches the chain unless the simulation (from the relayer's address, with the
   * exact fee) succeeds.
   */
  async submit(req: SubmitOpRequest): Promise<OpRecord> {
    this.metrics.opsReceived.inc({ kind: req.kind });
    const reject = (status: number, msg: string, code: string): never => {
      this.metrics.opsRejected.inc({ reason: code });
      throw new RelayerHttpError(status, msg, code);
    };
    if (this.stopped) reject(503, "relayer is shutting down", "STOPPING");
    if (this.lastBalance < this.config.HARD_MIN_BALANCE_WEI) {
      reject(503, "relayer balance too low; try again later or use another relayer", "LOW_BALANCE");
    }
    if (req.chainId !== String(this.config.RELAYER_CHAIN_ID)) {
      reject(400, "wrong chainId", "WRONG_CHAIN");
    }
    const vault = getAddress(req.vault);
    const op = deserializeOperation(req.op);
    const isAgent = req.kind === "agent";
    if (isAgent ? op.opType !== 1 : op.opType < 16 || op.opType > 23) {
      reject(400, "opType does not match kind", "BAD_OPTYPE");
    }
    const now = BigInt(Math.floor(Date.now() / 1000));
    if (op.deadline < now + BigInt(this.config.MIN_DEADLINE_SECONDS)) {
      reject(400, "deadline too close or expired", "DEADLINE");
    }
    try {
      await this.assertVault(vault);
    } catch (e) {
      if (e instanceof RelayerHttpError) reject(e.statusCode, e.message, e.code);
      throw e;
    }
    const since = new Date(Date.now() - 60_000).toISOString();
    if (this.store.countRecentForVault(vault, since) >= this.config.VAULT_OPS_PER_MINUTE) {
      reject(429, "too many operations for this vault", "VAULT_RATE_LIMIT");
    }

    const functionName = isAgent ? ("executeAgentOp" as const) : ("executeOwnerOp" as const);
    const base = [op, req.signature, req.proof] as const;

    // Estimate with fee 0, then ask for min(signed cap, policy cap, cost + margin).
    const gasPrice = await this.publicClient.getGasPrice();
    let gas = 0n;
    try {
      gas = await this.publicClient.estimateContractGas({
        address: vault,
        abi: agentVaultAbi,
        functionName,
        args: [...base, 0n],
        account: this.account,
      });
    } catch (e) {
      reject(422, `simulation failed: ${revertReason(e)}`, "SIMULATION_FAILED");
    }
    if (gas > this.config.MAX_GAS_PER_OP) {
      reject(422, `gas ${gas} exceeds relayer limit`, "GAS_LIMIT");
    }
    const cost = gas * gasPrice;
    let fee = this.withMargin(cost);
    if (op.maxRelayerFee < fee) fee = op.maxRelayerFee;
    if (isAgent) {
      const cfg = (await this.publicClient.readContract({
        address: vault,
        abi: agentVaultAbi,
        functionName: "policyConfig",
      })) as { maxRelayerFee: bigint };
      if (BigInt(cfg.maxRelayerFee) < fee) fee = BigInt(cfg.maxRelayerFee);
    }
    if (fee < cost && !this.config.ALLOW_UNPROFITABLE) {
      reject(
        402,
        `relayer fee cap ${fee} is below the estimated cost ${cost}; request /v1/quote and raise maxRelayerFee`,
        "FEE_TOO_LOW",
      );
    }

    try {
      await this.publicClient.simulateContract({
        address: vault,
        abi: agentVaultAbi,
        functionName,
        args: [...base, fee],
        account: this.account,
      });
    } catch (e) {
      reject(422, `simulation failed: ${revertReason(e)}`, "SIMULATION_FAILED");
    }

    const ts = new Date().toISOString();
    const rec: StoredOp = {
      id: randomUUID(),
      status: "queued",
      kind: req.kind,
      vault,
      keysetId: op.keysetId.toString(),
      leafIndex: op.leafIndex.toString(),
      createdAt: ts,
      updatedAt: ts,
      request: { ...req, vault },
      fee: fee.toString(),
    };
    if (!this.store.insert(rec)) reject(409, "this leaf was already submitted", "DUPLICATE");
    this.enqueue(rec.id);
    return publicRecord(rec);
  }

  getOp(id: string): OpRecord | null {
    const r = this.store.get(id);
    return r ? publicRecord(r) : null;
  }

  /** Resolves once the queue is empty and no submission is in flight (tests, shutdown). */
  async idle(): Promise<void> {
    while (this.working || this.queue.length) await sleep(20);
  }

  private enqueue(id: string): void {
    this.queue.push(id);
    this.metrics.queueDepth.set(this.queue.length);
    void this.work();
  }

  /** Serial worker: one transaction at a time keeps nonce management simple and safe. */
  private async work(): Promise<void> {
    if (this.working) return;
    this.working = true;
    try {
      while (this.queue.length && !this.stopped) {
        const id = this.queue.shift()!;
        this.metrics.queueDepth.set(this.queue.length);
        const op = this.store.get(id);
        if (op && op.status === "queued") await this.process(op);
      }
    } finally {
      this.working = false;
    }
  }

  private async nextNonce(): Promise<number> {
    if (this.nonce === null) {
      this.nonce = await this.publicClient.getTransactionCount({
        address: this.address,
        blockTag: "pending",
      });
    }
    return this.nonce;
  }

  private async process(op: StoredOp): Promise<void> {
    const req = op.request;
    const o = deserializeOperation(req.op);
    const functionName =
      req.kind === "agent" ? ("executeAgentOp" as const) : ("executeOwnerOp" as const);
    const args = [o, req.signature, req.proof, BigInt(op.fee)] as const;
    let lastErr: unknown;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        // Re-simulate right before sending: state may have changed since acceptance.
        const gas = await this.publicClient.estimateContractGas({
          address: req.vault,
          abi: agentVaultAbi,
          functionName,
          args,
          account: this.account,
        });
        const nonce = await this.nextNonce();
        const hash = await this.wallet.writeContract({
          address: req.vault,
          abi: agentVaultAbi,
          functionName,
          args,
          gas: (gas * 125n) / 100n,
          nonce,
        });
        this.nonce = nonce + 1;
        this.store.update(op.id, { status: "submitted", txHash: hash });
        await this.awaitReceipt(op.id, hash);
        return;
      } catch (e) {
        lastErr = e;
        if (isRevert(e)) {
          // Deterministic revert (leaf used meanwhile, vault frozen, ...): do not retry.
          this.store.update(op.id, { status: "rejected", error: revertReason(e) });
          this.metrics.opsRejected.inc({ reason: "REVERT_AT_SUBMIT" });
          return;
        }
        const cur = this.store.get(op.id);
        if (cur?.status === "submitted") {
          // Sent but receipt wait failed (timeout): keep it as submitted; reconcile later.
          this.log.warn({ id: op.id, err: String(e) }, "receipt wait failed");
          this.nonce = null;
          return;
        }
        if (/nonce/i.test(String((e as Error)?.message ?? e))) this.nonce = null;
        await sleep(this.retryBaseMs * 2 ** attempt);
      }
    }
    this.nonce = null;
    this.store.update(op.id, {
      status: "failed",
      error: `submission failed: ${revertReason(lastErr)}`,
    });
    this.metrics.opsFailed.inc();
  }

  private async awaitReceipt(id: string, hash: Hex): Promise<void> {
    const receipt = await this.publicClient.waitForTransactionReceipt({
      hash,
      timeout: this.config.RECEIPT_TIMEOUT_MS,
    });
    const op = this.store.get(id)!;
    if (receipt.status !== "success") {
      this.store.update(id, {
        status: "failed",
        blockNumber: receipt.blockNumber.toString(),
        error: "transaction reverted",
      });
      this.metrics.opsFailed.inc();
      return;
    }
    let callSuccess: boolean | undefined;
    let paid = 0n;
    for (const l of receipt.logs) {
      if (getAddress(l.address) !== getAddress(op.vault)) continue;
      try {
        const ev = decodeEventLog({ abi: agentVaultAbi, data: l.data, topics: l.topics });
        if (ev.eventName === "AgentOpExecuted") {
          callSuccess = (ev.args as unknown as { success: boolean }).success;
        }
        if (ev.eventName === "RelayerPaid")
          paid = (ev.args as unknown as { amount: bigint }).amount;
      } catch {
        /* not a vault event we care about */
      }
    }
    this.store.update(id, {
      status: "confirmed",
      blockNumber: receipt.blockNumber.toString(),
      ...(callSuccess === undefined ? {} : { callSuccess }),
      relayerFee: paid.toString(),
    });
    this.metrics.opsConfirmed.inc({ kind: op.kind, call_success: String(callSuccess ?? true) });
    this.metrics.gasUsed.observe(Number(receipt.gasUsed));
  }

  private async reconcile(op: StoredOp): Promise<void> {
    if (!op.txHash) return;
    try {
      await this.awaitReceipt(op.id, op.txHash);
    } catch (e) {
      this.log.warn({ id: op.id, err: String(e) }, "could not reconcile submitted op");
    }
  }
}

function publicRecord(r: StoredOp): OpRecord {
  const pub: OpRecord & Partial<Pick<StoredOp, "request" | "fee">> = { ...r };
  delete pub.request;
  delete pub.fee;
  return pub;
}
