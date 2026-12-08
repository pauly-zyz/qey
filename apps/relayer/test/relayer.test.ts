import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEther, type Address, type Hex } from "viem";
import type { FastifyInstance } from "fastify";
import {
  Keyset,
  LeafStateManager,
  MemoryStateBackend,
  NATIVE,
  QkeyClient,
  RelayerClient,
  RelayerError,
  createVaultArgs,
  keysetKey,
  predictVaultAddress,
  serializeOperation,
  vaultFactoryAbi,
  type PolicyInput,
} from "@qey/sdk";
import { buildApp } from "../src/app.js";
import { ConfigSchema } from "../src/config.js";
import { createMetrics } from "../src/metrics.js";
import { RelayerService } from "../src/service.js";
import {
  anvilBinary,
  deploy,
  devAccount,
  devPrivateKey,
  haveArtifacts,
  startAnvil,
  type Anvil,
} from "./helpers/anvil.js";

const enabled = !!anvilBinary() && haveArtifacts();

/** fetch() implemented on top of Fastify's inject (no network socket needed). */
function injectFetch(app: FastifyInstance): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(input));
    const r = await app.inject({
      method: (init?.method ?? "GET") as "GET",
      url: u.pathname + u.search,
      headers: (init?.headers ?? {}) as Record<string, string>,
      ...(init?.body ? { payload: init.body as string } : {}),
    });
    return new Response(r.body, {
      status: r.statusCode,
      headers: r.headers as Record<string, string>,
    });
  }) as typeof fetch;
}

describe.skipIf(!enabled)("relayer on anvil", () => {
  let a: Anvil;
  let factory: Address;
  let vault: Address;
  let agentKs: Keyset;
  let service: RelayerService;
  let app: FastifyInstance;
  let relayer: RelayerClient;
  let agent: QkeyClient;
  let dir: string;
  const recipient = devAccount(5).address;
  const relayerAddr = devAccount(3).address;

  beforeAll(async () => {
    a = await startAnvil();
    const deployer = devAccount(0).address;
    factory = await deploy(a, "VaultFactory.sol", "VaultFactory", [
      deployer,
      NATIVE,
      2n ** 256n - 1n,
      2n ** 256n - 1n,
    ]);
    const salt = `0x${"02".repeat(32)}` as Hex;
    vault = await predictVaultAddress(a.publicClient, factory, deployer, salt);
    const chainId = BigInt(a.chain.id);
    const ownerKs = Keyset.generate({ chainId, vault, keysetId: 1n, height: 4 });
    agentKs = Keyset.generate({ chainId, vault, keysetId: 2n, height: 4 });
    const policy: PolicyInput = {
      config: {
        expiry: 0n,
        paused: false,
        allowAnyNativeRecipient: false,
        maxRelayerFee: parseEther("0.01"),
      },
      limits: [{ token: NATIVE, maxPerTx: parseEther("1"), dailyLimit: parseEther("5") }],
      allows: [{ target: recipient, selector: "0x00000000", allowed: true }],
    };
    const w = a.wallet(0);
    const h = await w.writeContract({
      address: factory,
      abi: vaultFactoryAbi,
      functionName: "createVault",
      args: createVaultArgs({
        salt,
        ownerRoot: ownerKs.info.root,
        ownerHeight: 4,
        agentRoot: agentKs.info.root,
        agentHeight: 4,
        guardian: devAccount(6).address,
        policy,
      }),
      account: w.account!,
      chain: a.chain,
    });
    await a.publicClient.waitForTransactionReceipt({ hash: h });
    const f = await w.sendTransaction({
      to: vault,
      value: parseEther("10"),
      account: w.account!,
      chain: a.chain,
    });
    await a.publicClient.waitForTransactionReceipt({ hash: f });

    dir = mkdtempSync(join(tmpdir(), "qkey-relayer-"));
    const config = ConfigSchema.parse({
      RELAYER_RPC_URL: a.url,
      RELAYER_CHAIN_ID: String(a.chain.id),
      RELAYER_FACTORY: factory,
      RELAYER_DB_PATH: join(dir, "ops.sqlite"),
      VAULT_OPS_PER_MINUTE: "5",
      MIN_BALANCE_WEI: "1",
      HARD_MIN_BALANCE_WEI: "1",
    });
    service = new RelayerService(config, devPrivateKey(3), createMetrics(), { retryBaseMs: 10 });
    await service.start();
    app = buildApp({ service, rateLimitPerMinute: 1000 });
    relayer = new RelayerClient("http://relayer.test", { fetch: injectFetch(app) });
    agent = new QkeyClient({
      publicClient: a.publicClient,
      vault,
      keyset: agentKs,
      state: await LeafStateManager.open(new MemoryStateBackend("relayer-agent"), {
        keysetKey: keysetKey(chainId, vault, 2n),
        size: agentKs.size,
      }),
      submitter: { type: "relayer", relayer },
    });
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await service?.stop();
    a?.stop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("serves health and quote", async () => {
    const h = await relayer.health();
    expect(h.status).toBe("ok");
    expect(h.relayer).toBe(relayerAddr);
    expect(h.chainId).toBe(String(a.chain.id));
    const q = await relayer.quote(vault, "agent");
    expect(BigInt(q.maxRelayerFee)).toBeGreaterThan(0n);
    expect(q.relayer).toBe(relayerAddr);
  });

  it("rejects quotes for vaults not created by the factory", async () => {
    await expect(relayer.quote(devAccount(9).address, "agent")).rejects.toMatchObject({
      status: 400,
    });
  });

  it("relays an agent transfer, gets reimbursed, and reports the record", async () => {
    const before = await a.publicClient.getBalance({ address: recipient });
    const r = await agent.transfer({ to: recipient, amount: parseEther("0.25") });
    expect(r.record?.status).toBe("confirmed");
    expect(r.record?.callSuccess).toBe(true);
    expect(BigInt(r.record!.relayerFee!)).toBeGreaterThan(0n);
    expect(r.record?.txHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(await a.publicClient.getBalance({ address: recipient })).toBe(
      before + parseEther("0.25"),
    );
    const again = await relayer.getOp(r.record!.id);
    expect(again.status).toBe("confirmed");
  });

  it("rejects a replayed leaf (duplicate or already used on-chain)", async () => {
    const signed = await agent.signCall({ target: recipient, value: 1n, data: "0x" }, 10n ** 16n);
    const req = {
      kind: "agent" as const,
      chainId: String(a.chain.id),
      vault,
      op: serializeOperation(signed.signed.op),
      signature: signed.signed.signature,
      proof: signed.signed.proof,
    };
    const first = await relayer.submit(req);
    await relayer.waitForOp(first.id);
    const err = await relayer.submit(req).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RelayerError);
    expect([409, 422]).toContain((err as RelayerError).status);
  });

  it("rejects an invalid signature with 422 and spends no gas", async () => {
    const signed = await agent.signCall({ target: recipient, value: 1n, data: "0x" }, 10n ** 16n);
    const sig = signed.signed.signature;
    const bad = (sig.slice(0, -2) + (sig.endsWith("00") ? "01" : "00")) as Hex;
    const nonceBefore = await a.publicClient.getTransactionCount({ address: relayerAddr });
    const err = (await relayer
      .submit({
        kind: "agent",
        chainId: String(a.chain.id),
        vault,
        op: serializeOperation(signed.signed.op),
        signature: bad,
        proof: signed.signed.proof,
      })
      .catch((e: unknown) => e)) as RelayerError;
    expect(err.status).toBe(422);
    expect(err.message).toMatch(/InvalidSignature/);
    expect(await a.publicClient.getTransactionCount({ address: relayerAddr })).toBe(nonceBefore);
  });

  it("rejects malformed requests, wrong chain and mismatched kind", async () => {
    const res = await app.inject({ method: "POST", url: "/v1/ops", payload: { kind: "agent" } });
    expect(res.statusCode).toBe(400);
    const signed = await agent.signCall({ target: recipient, value: 1n, data: "0x" }, 10n ** 16n);
    const base = {
      kind: "agent" as const,
      chainId: String(a.chain.id),
      vault,
      op: serializeOperation(signed.signed.op),
      signature: signed.signed.signature,
      proof: signed.signed.proof,
    };
    await expect(relayer.submit({ ...base, chainId: "1" })).rejects.toMatchObject({ status: 400 });
    await expect(relayer.submit({ ...base, kind: "owner" })).rejects.toMatchObject({
      status: 400,
    });
  });

  it("rejects ops whose fee cap cannot cover gas", async () => {
    const signed = await agent.signCall({ target: recipient, value: 1n, data: "0x" }, 1n);
    await expect(
      relayer.submit({
        kind: "agent",
        chainId: String(a.chain.id),
        vault,
        op: serializeOperation(signed.signed.op),
        signature: signed.signed.signature,
        proof: signed.signed.proof,
      }),
    ).rejects.toMatchObject({ status: 402 });
  });

  it("handles several ops in a row with correct nonces", async () => {
    const results = [];
    for (let i = 0; i < 3; i++) {
      results.push(await agent.transfer({ to: recipient, amount: 1000n + BigInt(i) }));
    }
    expect(results.every((r) => r.record?.status === "confirmed")).toBe(true);
  });

  it("enforces the per-vault rate limit", async () => {
    // VAULT_OPS_PER_MINUTE=5; five ops were accepted above (rejected ones are not stored).
    await expect(agent.transfer({ to: recipient, amount: 1n })).rejects.toMatchObject({
      status: 429,
    });
  });

  it("exposes Prometheus metrics and 404s unknown ops", async () => {
    const m = await app.inject({ method: "GET", url: "/metrics" });
    expect(m.statusCode).toBe(200);
    expect(m.body).toContain("qkey_relayer_ops_confirmed_total");
    expect(m.body).toContain("qkey_relayer_balance_wei");
    const nf = await app.inject({
      method: "GET",
      url: "/v1/ops/00000000-0000-4000-8000-000000000000",
    });
    expect(nf.statusCode).toBe(404);
  });

  it("requires an API key when configured", async () => {
    const locked = buildApp({ service, apiKeys: ["s3cret-key"] });
    const no = await locked.inject({ method: "GET", url: `/v1/quote?vault=${vault}` });
    expect(no.statusCode).toBe(401);
    const yes = await locked.inject({
      method: "GET",
      url: `/v1/quote?vault=${vault}`,
      headers: { authorization: "Bearer s3cret-key" },
    });
    expect(yes.statusCode).toBe(200);
    const health = await locked.inject({ method: "GET", url: "/v1/health" });
    expect(health.statusCode).toBe(200);
    await locked.close();
  });
});
