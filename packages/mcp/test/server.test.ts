import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEther, type Address, type Hex } from "viem";
import {
  Keyset,
  NATIVE,
  QkeyClient,
  createVaultArgs,
  encryptKeyset,
  predictVaultAddress,
  vaultFactoryAbi,
  type PolicyInput,
} from "@qey/sdk";
import { openKeyFile } from "@qey/sdk/node";
import { createServer, redact } from "../src/server.js";
import { loadMcpConfig } from "../src/config.js";
import { openVaultContext, type VaultContext } from "../src/context.js";
import {
  anvilBinary,
  deploy,
  devAccount,
  haveArtifacts,
  startAnvil,
  type Anvil,
} from "./helpers/anvil.js";

const PASSPHRASE = "correct horse battery staple 42";

async function connect(server: ReturnType<typeof createServer>) {
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0.0.0" });
  await Promise.all([server.connect(serverT), client.connect(clientT)]);
  return client;
}

const text = (r: unknown) =>
  ((r as { content: Array<{ type: string; text: string }> }).content ?? [])
    .map((c) => c.text)
    .join("\n");

describe("qey mcp server (unconfigured)", () => {
  it("lists all tools and reports missing configuration as a tool error", async () => {
    const client = await connect(createServer());
    const tools = (await client.listTools()).tools.map((t) => t.name);
    for (const t of [
      "qkey_status",
      "qkey_transfer",
      "qkey_call",
      "qkey_simulate",
      "qkey_history",
    ]) {
      expect(tools).toContain(t);
    }
    const res = await client.callTool({ name: "qkey_status", arguments: {} });
    expect(res.isError).toBe(true);
    expect(text(res)).toMatch(/not configured/);
    await client.close();
  });

  it("config errors name variables but never echo values", () => {
    expect(() =>
      loadMcpConfig({ QKEY_PASSPHRASE: "super-secret-value", QKEY_RPC_URL: "nope" }),
    ).toThrow(/QKEY_KEY_FILE/);
    try {
      loadMcpConfig({ QKEY_PASSPHRASE: "super-secret-value", QKEY_RPC_URL: "nope" });
    } catch (e) {
      expect(String(e)).not.toContain("super-secret-value");
    }
  });

  it("redacts secrets", () => {
    expect(redact("a secret-pass b", ["secret-pass"])).toBe("a [redacted] b");
  });
});

const enabled = !!anvilBinary() && haveArtifacts();

describe.skipIf(!enabled)("qey mcp server on anvil", () => {
  let a: Anvil;
  let vault: Address;
  let dir: string;
  let client: Client;
  let ctx: VaultContext;
  let ctxClosed = false;
  const recipient = devAccount(5).address;

  beforeAll(async () => {
    a = await startAnvil();
    const deployer = devAccount(0).address;
    const factory = await deploy(a, "VaultFactory.sol", "VaultFactory", [
      deployer,
      NATIVE,
      2n ** 256n - 1n,
      2n ** 256n - 1n,
    ]);
    const salt = `0x${"03".repeat(32)}` as Hex;
    vault = await predictVaultAddress(a.publicClient, factory, deployer, salt);
    const chainId = BigInt(a.chain.id);
    const ownerKs = Keyset.generate({ chainId, vault, keysetId: 1n, height: 4 });
    const agentKs = Keyset.generate({ chainId, vault, keysetId: 2n, height: 4 });
    const policy: PolicyInput = {
      config: { expiry: 0n, paused: false, allowAnyNativeRecipient: false, maxRelayerFee: 0n },
      limits: [{ token: NATIVE, maxPerTx: parseEther("1"), dailyLimit: parseEther("2") }],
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
      value: parseEther("5"),
      account: w.account!,
      chain: a.chain,
    });
    await a.publicClient.waitForTransactionReceipt({ hash: f });

    dir = mkdtempSync(join(tmpdir(), "qkey-mcp-"));
    const keyPath = join(dir, "agent.keyset.json");
    const file = await encryptKeyset(agentKs, "agent", PASSPHRASE, { scryptN: 1 << 14 });
    writeFileSync(keyPath, JSON.stringify(file), { mode: 0o600 });
    const { keyset, state } = await openKeyFile(keyPath, PASSPHRASE);
    ctx = {
      client: new QkeyClient({
        publicClient: a.publicClient,
        vault,
        keyset,
        state,
        // Direct submission for the test; production uses the relayer (see context.ts).
        submitter: { type: "direct", wallet: a.wallet(1) },
      }),
      publicClient: a.publicClient,
      historyBlocks: 10_000,
      secrets: [PASSPHRASE, keyPath],
      close: () => state.close(),
    };
    client = await connect(createServer({ open: async () => ctx }));
  }, 60_000);

  it("qkey_status shows keys left and remaining daily limit", async () => {
    const r = await client.callTool({ name: "qkey_status", arguments: {} });
    const t = text(r);
    expect(r.isError).toBeFalsy();
    expect(t).toContain("Keys left: 16/16");
    expect(t).toContain("Remaining daily limit: 2 HYPE");
    expect(t).toContain("balance 5 HYPE");
  });

  it("qkey_simulate rejects over-limit transfers without using a key", async () => {
    const r = await client.callTool({
      name: "qkey_simulate",
      arguments: { to: recipient, amount: "1.5" },
    });
    expect(text(r)).toContain("REJECTED");
    expect(text(r)).toContain("Keys left: 16/16");
  });

  it("qkey_transfer sends HYPE and reports the remaining limit", async () => {
    const r = await client.callTool({
      name: "qkey_transfer",
      arguments: { to: recipient, amount: "0.5" },
    });
    const t = text(r);
    expect(r.isError).toBeFalsy();
    expect(t).toContain("Key used: leaf #0");
    expect(t).toContain("Keys left: 15/16");
    expect(t).toContain("Remaining daily limit: 1.5 HYPE");
  });

  it("qkey_transfer refuses policy violations as a tool error, keeping the key", async () => {
    const r = await client.callTool({
      name: "qkey_transfer",
      arguments: { to: devAccount(7).address, amount: "0.1" },
    });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/not allowlisted/);
    const s = await client.callTool({ name: "qkey_status", arguments: {} });
    expect(text(s)).toContain("Keys left: 15/16");
  });

  it("qkey_call sends a raw call", async () => {
    const r = await client.callTool({
      name: "qkey_call",
      arguments: { target: recipient, data: "0x", value: "0.1" },
    });
    expect(r.isError).toBeFalsy();
    expect(text(r)).toContain("Keys left: 14/16");
  });

  it("qkey_history lists on-chain and session operations", async () => {
    const r = await client.callTool({ name: "qkey_history", arguments: { limit: 5 } });
    const t = text(r);
    expect(t).toContain("leaf #0");
    expect(t).toContain("leaf #1");
    expect(t).toContain("This session:");
  });

  it("never prints the passphrase or key file path", async () => {
    for (const name of ["qkey_status", "qkey_history"]) {
      const t = text(await client.callTool({ name, arguments: {} }));
      expect(t).not.toContain(PASSPHRASE);
      expect(t).not.toContain(dir);
    }
  });

  it("direct mode from env config: gas wallet pays, status shows it, secrets stay hidden", async () => {
    const gasKeyPath = join(dir, "gas.key");
    // anvil dev key #2 (public test key)
    writeFileSync(
      gasKeyPath,
      "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a\n",
      { mode: 0o600 },
    );
    // Same key file as the other tests: release their exclusive lock first (runs last).
    await ctx.close();
    ctxClosed = true;
    const directKeyPath = join(dir, "agent.keyset.json");
    const cfg = loadMcpConfig({
      QKEY_KEY_FILE: directKeyPath,
      QKEY_PASSPHRASE: PASSPHRASE,
      QKEY_RPC_URL: a.url,
      QKEY_CHAIN_ID: String(a.chain.id),
      QKEY_GAS_KEY_FILE: gasKeyPath,
      QKEY_HISTORY_BLOCKS: "10000",
    });
    const dctx = await openVaultContext(cfg);
    expect(dctx.gasPayer).toBe(devAccount(2).address);
    const dclient = await connect(createServer({ open: async () => dctx }));
    try {
      const st = text(await dclient.callTool({ name: "qkey_status", arguments: {} }));
      expect(st).toContain("Gas wallet (pays gas only");
      const tx = text(
        await dclient.callTool({
          name: "qkey_transfer",
          arguments: { to: recipient, amount: "0.01" },
        }),
      );
      expect(tx).toContain("Keys left:");
      expect(tx).not.toContain(gasKeyPath);
      expect(tx).not.toContain(PASSPHRASE);
    } finally {
      await dclient.close();
      await dctx.close();
    }
  });

  it("refuses both or neither of relayer and gas key", async () => {
    const base = {
      QKEY_KEY_FILE: join(dir, "agent.keyset.json"),
      QKEY_PASSPHRASE: PASSPHRASE,
      QKEY_RPC_URL: a.url,
      QKEY_CHAIN_ID: String(a.chain.id),
    };
    await expect(openVaultContext(loadMcpConfig(base))).rejects.toThrow(/exactly one/);
    await expect(
      openVaultContext(
        loadMcpConfig({ ...base, QKEY_RELAYER_URL: "http://x.invalid", QKEY_GAS_KEY_FILE: "/x" }),
      ),
    ).rejects.toThrow(/exactly one/);
  });

  afterAll(async () => {
    await client?.close();
    if (!ctxClosed) await ctx?.close();
    a?.stop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });
});
