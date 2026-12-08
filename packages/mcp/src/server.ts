import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  encodeFunctionData,
  erc20Abi,
  formatUnits,
  getAddress,
  isAddress,
  isHex,
  parseUnits,
  type Address,
  type Hex,
} from "viem";
import {
  NATIVE,
  PolicyViolationError,
  RelayerError,
  SDK_VERSION,
  agentVaultAbi,
  type AssetStatus,
  type CallIntent,
  type SimulationResult,
  type SubmitResult,
  type VaultStatus,
} from "@qey/sdk";
import type { VaultContext } from "./context.js";

export const MCP_VERSION = "0.2.0";

export interface ServerOptions {
  /** Lazily opens the vault context (key file, clients). Called at most once successfully. */
  open?: () => Promise<VaultContext>;
}

interface HistoryEntry {
  at: string;
  kind: "transfer" | "call";
  leafIndex: number;
  target: Address;
  status: string;
  txHash?: Hex;
  callSuccess?: boolean;
  error?: string;
}

const addressSchema = z
  .string()
  .refine((s) => isAddress(s, { strict: false }), "must be a 0x address")
  .describe("0x-prefixed address");
const amountSchema = z
  .string()
  .regex(/^\d+(\.\d+)?$/, "decimal amount, e.g. 0.5")
  .describe('Amount in whole token units as a decimal string, e.g. "0.5"');

/** Replaces any configured secret in `text`. */
export function redact(text: string, secrets: string[]): string {
  let out = text;
  for (const s of secrets) if (s) out = out.split(s).join("[redacted]");
  return out;
}

function fmt(amount: bigint, decimals: number, symbol: string): string {
  return `${formatUnits(amount, decimals)} ${symbol}`;
}

function assetLine(a: AssetStatus): string {
  const limit =
    a.dailyLimit === 0n
      ? "not spendable by the agent (no limit set)"
      : `remaining today ${fmt(a.remainingDaily, a.decimals, a.symbol)} of ${fmt(a.dailyLimit, a.decimals, a.symbol)}, max per tx ${fmt(a.maxPerTx, a.decimals, a.symbol)}`;
  return `- ${a.symbol} (${a.token === NATIVE ? "native" : a.token}): balance ${fmt(a.balance, a.decimals, a.symbol)}; ${limit}`;
}

/** Footer included in every tool result: keys left + remaining daily limits. */
function footer(s: VaultStatus): string {
  const limits = s.assets
    .filter((a) => a.dailyLimit > 0n)
    .map((a) => fmt(a.remainingDaily, a.decimals, a.symbol))
    .join(", ");
  const warn = s.lowKeys ? " (LOW - ask the owner to refill)" : "";
  return `Keys left: ${s.keysLeftLocal}/${s.keysTotal}${warn} | Remaining daily limit: ${limits || "none"}`;
}

function statusText(s: VaultStatus): string {
  const flags = [
    s.frozen ? "FROZEN by guardian (agent cannot act)" : null,
    s.paused ? "policy PAUSED by owner" : null,
    !s.keysetActive ? "this key file is NOT the active agent keyset" : null,
    s.expiry > 0n ? `policy expires at ${new Date(Number(s.expiry) * 1000).toISOString()}` : null,
  ].filter(Boolean);
  return [
    `Vault ${s.vault} on chain ${s.chainId}`,
    `State: ${flags.length ? flags.join("; ") : "active"}`,
    `Keys: ${s.keysLeftLocal} of ${s.keysTotal} left in this key file (${s.keysLeftOnChain} unused on-chain)`,
    `Max relayer fee per op: ${formatUnits(s.maxRelayerFee, 18)} HYPE`,
    "Assets:",
    ...s.assets.map(assetLine),
  ].join("\n");
}

function simText(r: SimulationResult, decimals: Map<string, [number, string]>): string {
  const spends = r.spends.map((sp) => {
    const [d, sym] = decimals.get(sp.token.toLowerCase()) ?? [18, sp.token];
    return `- spends ${fmt(sp.amount, d, sym)}; remaining today afterwards ${fmt(sp.remainingAfter, d, sym)}`;
  });
  return [
    r.ok ? "Policy check: ALLOWED" : "Policy check: REJECTED (no key was used)",
    ...r.reasons.map((x) => `- ${x}`),
    ...spends,
  ].join("\n");
}

/** Creates the QKEY MCP server. */
export function createServer(opts: ServerOptions = {}): McpServer {
  const server = new McpServer({ name: "qkey", version: MCP_VERSION });
  let ctxPromise: Promise<VaultContext> | null = null;
  let secrets: string[] = [];
  const history: HistoryEntry[] = [];
  // Serialise signing tools: one operation at a time per server process.
  let chain: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => undefined);
    return run;
  };

  const ctx = async (): Promise<VaultContext> => {
    if (!opts.open)
      throw new Error("QKEY vault is not configured (see QKEY_* environment variables)");
    ctxPromise ??= opts.open().then(
      (c) => {
        secrets = c.secrets;
        return c;
      },
      (e: unknown) => {
        ctxPromise = null;
        throw e;
      },
    );
    return ctxPromise;
  };

  const ok = (text: string) => ({
    content: [{ type: "text" as const, text: redact(text, secrets) }],
  });
  const fail = (e: unknown) => {
    let msg = e instanceof Error ? e.message : String(e);
    if (e instanceof RelayerError)
      msg = `relayer rejected the operation (${e.status}): ${e.message}`;
    return {
      isError: true,
      content: [{ type: "text" as const, text: redact(`Error: ${msg}`, secrets) }],
    };
  };
  const guard =
    <A>(fn: (args: A) => Promise<ReturnType<typeof ok>>) =>
    async (args: A) => {
      try {
        return await fn(args);
      } catch (e) {
        return fail(e);
      }
    };

  async function decimalsMap(c: VaultContext, tokens: Address[]) {
    const m = new Map<string, [number, string]>();
    for (const t of tokens) {
      const a = await c.client.assetStatus(t);
      m.set(t.toLowerCase(), [a.decimals, a.symbol]);
    }
    return m;
  }

  async function buildTransfer(c: VaultContext, to: string, amount: string, token?: string) {
    const tok = token ? getAddress(token) : NATIVE;
    const a = await c.client.assetStatus(tok);
    const raw = parseUnits(amount, a.decimals);
    if (raw === 0n) throw new Error("amount must be greater than zero");
    const intent: CallIntent =
      tok === NATIVE
        ? { target: getAddress(to), value: raw, data: "0x" }
        : {
            target: tok,
            value: 0n,
            data: encodeFunctionData({
              abi: erc20Abi,
              functionName: "transfer",
              args: [getAddress(to), raw],
            }),
          };
    return { intent, asset: a, raw };
  }

  async function execute(
    c: VaultContext,
    kind: HistoryEntry["kind"],
    intent: CallIntent,
    describe: string,
  ) {
    const sim = await c.client.simulate(intent);
    if (!sim.ok) throw new PolicyViolationError(sim);
    let res: SubmitResult;
    try {
      res = await c.client.call(intent);
    } catch (e) {
      history.push({
        at: new Date().toISOString(),
        kind,
        leafIndex: -1,
        target: intent.target,
        status: "error",
        error: redact(e instanceof Error ? e.message : String(e), secrets),
      });
      throw e;
    }
    const rec = res.record;
    history.push({
      at: new Date().toISOString(),
      kind,
      leafIndex: res.leafIndex,
      target: intent.target,
      status: rec?.status ?? "submitted",
      ...(res.txHash ? { txHash: res.txHash } : {}),
      ...(rec?.callSuccess === undefined ? {} : { callSuccess: rec.callSuccess }),
      ...(rec?.error ? { error: rec.error } : {}),
    });
    const status = await c.client.getStatus();
    const link =
      res.txHash && c.explorerUrl
        ? `\nExplorer: ${c.explorerUrl.replace(/\/$/, "")}/tx/${res.txHash}`
        : "";
    const outcome =
      rec?.status === "confirmed"
        ? rec.callSuccess === false
          ? "CONFIRMED, but the target call FAILED (the key is used; no funds moved except the relayer fee)"
          : "CONFIRMED"
        : (rec?.status ?? "SUBMITTED").toUpperCase();
    return ok(
      [
        `${describe}: ${outcome}`,
        `Key used: leaf #${res.leafIndex}`,
        res.txHash ? `Transaction: ${res.txHash}${link}` : null,
        rec?.relayerFee ? `Relayer fee: ${formatUnits(BigInt(rec.relayerFee), 18)} HYPE` : null,
        rec?.error ? `Relayer note: ${rec.error}` : null,
        footer(status),
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }

  server.registerTool(
    "qkey_status",
    {
      title: "QKEY vault status",
      description:
        "Shows the agent vault: balances, remaining daily limits per token, keys (one-time signatures) left, and whether the vault is frozen/paused. Read-only; uses no key.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    guard(async () => {
      const c = await ctx();
      const s = await c.client.getStatus();
      let gas = "";
      if (c.gasPayer) {
        const bal = await c.publicClient.getBalance({ address: c.gasPayer });
        gas = `\nGas wallet (pays gas only, cannot move vault funds): ${c.gasPayer}, ${formatUnits(bal, 18)} HYPE${bal < 10n ** 15n ? " (LOW - top it up)" : ""}`;
      }
      return ok(`${statusText(s)}${gas}\n${footer(s)}`);
    }),
  );

  server.registerTool(
    "qkey_simulate",
    {
      title: "Simulate a QKEY transaction",
      description:
        "Checks a transfer (to, amount, token) or a raw call (target, value, data) against the owner's policy WITHOUT using a key. Use before qkey_transfer / qkey_call when unsure.",
      inputSchema: {
        to: addressSchema.optional().describe("Recipient (transfer form)"),
        amount: amountSchema.optional(),
        token: addressSchema.optional().describe("ERC-20 address; omit for native HYPE"),
        target: addressSchema.optional().describe("Contract to call (call form)"),
        value: amountSchema.optional().describe('HYPE to send with the call, e.g. "0"'),
        data: z.string().optional().describe("0x calldata (call form)"),
      },
      annotations: { readOnlyHint: true },
    },
    guard(
      async (a: {
        to?: string;
        amount?: string;
        token?: string;
        target?: string;
        value?: string;
        data?: string;
      }) => {
        const c = await ctx();
        let intent: CallIntent;
        if (a.to && a.amount) {
          intent = (await buildTransfer(c, a.to, a.amount, a.token)).intent;
        } else if (a.target) {
          if (a.data && !isHex(a.data)) throw new Error("data must be 0x-prefixed hex");
          intent = {
            target: getAddress(a.target),
            value: parseUnits(a.value ?? "0", 18),
            data: (a.data ?? "0x") as Hex,
          };
        } else {
          throw new Error("provide either {to, amount[, token]} or {target[, value, data]}");
        }
        const sim = await c.client.simulate(intent);
        const dm = await decimalsMap(
          c,
          sim.spends.map((s) => s.token),
        );
        const s = await c.client.getStatus();
        return ok(`${simText(sim, dm)}\n${footer(s)}`);
      },
    ),
  );

  server.registerTool(
    "qkey_transfer",
    {
      title: "Transfer from the QKEY vault",
      description:
        "Sends native HYPE or an ERC-20 token from the vault, within the owner's policy. Uses exactly one one-time key. Rejected locally (no key used) if the policy would refuse it.",
      inputSchema: {
        to: addressSchema,
        amount: amountSchema,
        token: addressSchema.optional().describe("ERC-20 address; omit for native HYPE"),
      },
      annotations: { destructiveHint: true, idempotentHint: false },
    },
    guard((a: { to: string; amount: string; token?: string }) =>
      exclusive(async () => {
        const c = await ctx();
        const { intent, asset } = await buildTransfer(c, a.to, a.amount, a.token);
        return execute(
          c,
          "transfer",
          intent,
          `Transfer ${a.amount} ${asset.symbol} to ${getAddress(a.to)}`,
        );
      }),
    ),
  );

  server.registerTool(
    "qkey_call",
    {
      title: "Call a contract from the QKEY vault",
      description:
        "Calls an allowlisted contract function from the vault (target + 0x calldata, optional HYPE value). Uses exactly one one-time key. Rejected locally if not allowed by policy.",
      inputSchema: {
        target: addressSchema,
        data: z.string().regex(/^0x([0-9a-fA-F]{2})*$/, "0x hex calldata"),
        value: amountSchema.optional().describe('HYPE to send, default "0"'),
      },
      annotations: { destructiveHint: true, idempotentHint: false },
    },
    guard((a: { target: string; data: string; value?: string }) =>
      exclusive(async () => {
        const c = await ctx();
        const intent: CallIntent = {
          target: getAddress(a.target),
          value: parseUnits(a.value ?? "0", 18),
          data: a.data as Hex,
        };
        return execute(
          c,
          "call",
          intent,
          `Call ${intent.target} (selector ${a.data.slice(0, 10)})`,
        );
      }),
    ),
  );

  server.registerTool(
    "qkey_history",
    {
      title: "QKEY vault history",
      description:
        "Lists recent agent operations of this vault from the chain (and operations sent in this session, including failures).",
      inputSchema: {
        limit: z.number().int().min(1).max(100).optional().describe("Max entries (default 20)"),
      },
      annotations: { readOnlyHint: true },
    },
    guard(async (a: { limit?: number }) => {
      const c = await ctx();
      const limit = a.limit ?? 20;
      const latest = await c.publicClient.getBlockNumber();
      const from = latest > BigInt(c.historyBlocks) ? latest - BigInt(c.historyBlocks) : 0n;
      let onchain: string[] = [];
      try {
        const logs = await c.publicClient.getContractEvents({
          address: c.client.vault,
          abi: agentVaultAbi,
          eventName: "AgentOpExecuted",
          fromBlock: from,
          toBlock: latest,
        });
        onchain = logs
          .slice(-limit)
          .reverse()
          .map((l) => {
            const x = l.args as {
              keysetId: bigint;
              leafIndex: bigint;
              target: Address;
              value: bigint;
              selector: Hex;
              success: boolean;
            };
            return `- block ${l.blockNumber} tx ${l.transactionHash}: keyset ${x.keysetId} leaf #${x.leafIndex} -> ${x.target}, value ${formatUnits(x.value, 18)} HYPE, selector ${x.selector}, ${x.success ? "success" : "call FAILED"}`;
          });
      } catch (e) {
        onchain = [
          `- could not read on-chain history: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`,
        ];
      }
      const session = history
        .slice(-limit)
        .reverse()
        .map(
          (h) =>
            `- ${h.at} ${h.kind} -> ${h.target}: ${h.status}${h.leafIndex >= 0 ? ` (leaf #${h.leafIndex})` : ""}${h.txHash ? ` tx ${h.txHash}` : ""}${h.callSuccess === false ? " [target call failed]" : ""}${h.error ? ` - ${h.error}` : ""}`,
        );
      const s = await c.client.getStatus();
      return ok(
        [
          `On-chain agent operations (last ${c.historyBlocks} blocks):`,
          ...(onchain.length ? onchain : ["- none"]),
          "This session:",
          ...(session.length ? session : ["- none"]),
          footer(s),
        ].join("\n"),
      );
    }),
  );

  server.registerTool(
    "qkey_version",
    {
      title: "QKEY version",
      description: "Returns the QKEY MCP server and SDK versions.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => ok(JSON.stringify({ mcp: MCP_VERSION, sdk: SDK_VERSION })),
  );

  return server;
}
