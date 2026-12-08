import type { Address, Hex } from "viem";
import type { Operation } from "./crypto/operation.js";

/** JSON form of an Operation (bigints as decimal strings). Shared by SDK, relayer and MCP. */
export interface SerializedOperation {
  opType: number;
  keysetId: string;
  leafIndex: string;
  target: Address;
  value: string;
  data: Hex;
  maxRelayerFee: string;
  deadline: string;
}

export type OpKind = "agent" | "owner";

export interface SubmitOpRequest {
  kind: OpKind;
  chainId: string;
  vault: Address;
  op: SerializedOperation;
  signature: Hex;
  proof: Hex[];
}

export type OpStatus = "queued" | "submitted" | "confirmed" | "failed" | "rejected";

export interface OpRecord {
  id: string;
  status: OpStatus;
  kind: OpKind;
  vault: Address;
  keysetId: string;
  leafIndex: string;
  createdAt: string;
  updatedAt: string;
  txHash?: Hex;
  blockNumber?: string;
  /** For agent ops: whether the inner target call succeeded. */
  callSuccess?: boolean;
  relayerFee?: string;
  error?: string;
}

export interface QuoteResponse {
  chainId: string;
  relayer: Address;
  /** Suggested maxRelayerFee in wei for the requested op kind. */
  maxRelayerFee: string;
  gasPrice: string;
  gasLimit: string;
  validUntil: string;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  version: string;
  chainId: string;
  relayer: Address;
  balance: string;
  lowBalance: boolean;
  blockNumber: string;
}

export function serializeOperation(op: Operation): SerializedOperation {
  return {
    opType: op.opType,
    keysetId: op.keysetId.toString(),
    leafIndex: op.leafIndex.toString(),
    target: op.target,
    value: op.value.toString(),
    data: op.data,
    maxRelayerFee: op.maxRelayerFee.toString(),
    deadline: op.deadline.toString(),
  };
}

export function deserializeOperation(s: SerializedOperation): Operation {
  return {
    opType: s.opType,
    keysetId: BigInt(s.keysetId),
    leafIndex: BigInt(s.leafIndex),
    target: s.target,
    value: BigInt(s.value),
    data: s.data,
    maxRelayerFee: BigInt(s.maxRelayerFee),
    deadline: BigInt(s.deadline),
  };
}

/** Minimal fetch-based client for the QKEY relayer HTTP API (v1). */
export class RelayerClient {
  constructor(
    readonly baseUrl: string,
    private readonly opts: { apiKey?: string; fetch?: typeof fetch; timeoutMs?: number } = {},
  ) {}

  health(): Promise<HealthResponse> {
    return this.#req("GET", "/v1/health");
  }

  quote(vault: Address, kind: OpKind): Promise<QuoteResponse> {
    return this.#req("GET", `/v1/quote?vault=${vault}&kind=${kind}`);
  }

  submit(req: SubmitOpRequest): Promise<OpRecord> {
    return this.#req("POST", "/v1/ops", req);
  }

  getOp(id: string): Promise<OpRecord> {
    return this.#req("GET", `/v1/ops/${encodeURIComponent(id)}`);
  }

  /** Polls until the op is confirmed, failed or rejected. */
  async waitForOp(id: string, { timeoutMs = 60_000, intervalMs = 500 } = {}): Promise<OpRecord> {
    const until = Date.now() + timeoutMs;
    for (;;) {
      const r = await this.getOp(id);
      if (r.status === "confirmed" || r.status === "failed" || r.status === "rejected") return r;
      if (Date.now() > until)
        throw new Error(`timed out waiting for op ${id} (last status ${r.status})`);
      await new Promise((res) => setTimeout(res, intervalMs));
    }
  }

  async #req<T>(method: string, path: string, body?: unknown): Promise<T> {
    const f = this.opts.fetch ?? fetch;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.opts.timeoutMs ?? 30_000);
    try {
      const res = await f(this.baseUrl.replace(/\/$/, "") + path, {
        method,
        headers: {
          ...(body ? { "content-type": "application/json" } : {}),
          ...(this.opts.apiKey ? { authorization: `Bearer ${this.opts.apiKey}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      });
      const text = await res.text();
      const json = text ? JSON.parse(text) : {};
      if (!res.ok) throw new RelayerError(res.status, json?.error ?? text, json);
      return json as T;
    } finally {
      clearTimeout(timer);
    }
  }
}

export class RelayerError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: unknown,
  ) {
    super(`relayer error ${status}: ${message}`);
    this.name = "RelayerError";
  }
}
