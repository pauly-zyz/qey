/**
 * End-to-end check of phases 5-6 against the REAL deployed contracts on a local fork:
 * anvil fork of Robinhood Chain mainnet -> QKEY relayer (apps/relayer) -> MCP server in relayer mode.
 *
 *   pnpm --filter @qey/relayer build && pnpm --filter @qey/mcp build
 *   pnpm --filter @qey/mcp e2e:relayer-fork
 *
 * Env: QKEY_FORK_URL (default https://rpc.mainnet.chain.robinhood.com), QKEY_FORK_DEPLOYMENTS
 * (default deployments/robinhood-mainnet.json; for a pre-launch rehearsal point both at a local
 * anvil fork where Deploy.s.sol ran), QKEY_FORK_FACTORY (overrides the factory). Uses fresh random
 * keys only (public anvil dev addresses can carry EIP-7702 sweeper delegations on real networks).
 * Nothing is broadcast to a public network.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  createPublicClient,
  createWalletClient,
  formatEther,
  http,
  parseAbiItem,
  parseEther,
  toHex,
  type Address,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  Keyset,
  NATIVE,
  RelayerClient,
  createVaultArgs,
  defineQkeyChain,
  encryptKeyset,
  feeManagerAbi,
  predictVaultAddress,
  vaultFactoryAbi,
  type PolicyInput,
} from "@qey/sdk";
import { createServer } from "../src/server.js";
import { loadMcpConfig } from "../src/config.js";
import { openVaultContext } from "../src/context.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const FORK_URL = process.env.QKEY_FORK_URL ?? "https://rpc.mainnet.chain.robinhood.com";
const DEPLOYMENTS = process.env.QKEY_FORK_DEPLOYMENTS ?? "deployments/robinhood-mainnet.json";
const deployments = JSON.parse(readFileSync(resolve(root, DEPLOYMENTS), "utf8")) as {
  vaultFactory: Address;
  chainId: number;
};
const FACTORY = (process.env.QKEY_FORK_FACTORY ?? deployments.vaultFactory) as Address;
const CHAIN_ID = deployments.chainId;
const ANVIL_PORT = 8547;
const RELAYER_PORT = 8788;
const RPC = `http://127.0.0.1:${ANVIL_PORT}`;
const RELAYER_URL = `http://127.0.0.1:${RELAYER_PORT}`;
const PASSPHRASE = "relayer fork e2e passphrase";

const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const text = (r: unknown) =>
  ((r as { content?: Array<{ text: string }> }).content ?? []).map((c) => c.text).join("\n");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(check: () => Promise<boolean>, what: string, ms = 60_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if (await check()) return;
    } catch {
      /* not ready */
    }
    await sleep(250);
  }
  throw new Error(`timed out waiting for ${what}`);
}

async function main() {
  const procs: ChildProcess[] = [];
  const dir = mkdtempSync(join(tmpdir(), "qkey-relayer-fork-"));
  try {
    // 1. Fork of mainnet with the real deployment.
    procs.push(
      spawn(
        process.env.ANVIL_PATH ?? "anvil",
        ["--fork-url", FORK_URL, "--chain-id", String(CHAIN_ID), "--port", String(ANVIL_PORT)],
        { stdio: "ignore" },
      ),
    );
    const chain = defineQkeyChain({
      chainId: CHAIN_ID,
      name: "Robinhood Chain fork",
      rpcUrl: RPC,
      testnet: false,
    });
    const publicClient = createPublicClient({ chain, transport: http(RPC), pollingInterval: 200 });
    await waitFor(async () => (await publicClient.getChainId()) === CHAIN_ID, "anvil fork");
    const code = await publicClient.getCode({ address: FACTORY });
    if (!code || code === "0x") throw new Error(`no VaultFactory at ${FACTORY} on the fork`);
    const forkBlock = await publicClient.getBlockNumber();
    log("fork ready at block", forkBlock);

    const fund = (a: Address, wei: bigint) =>
      publicClient.request({
        method: "anvil_setBalance" as never,
        params: [a, toHex(wei)] as never,
      });

    // 2. Relayer with a fresh hot wallet (key file mode 600).
    const relayerKey = generatePrivateKey();
    const relayerAddr = privateKeyToAccount(relayerKey).address;
    await fund(relayerAddr, parseEther("10"));
    const keyFile = join(dir, "relayer.key");
    writeFileSync(keyFile, `${relayerKey}\n`, { mode: 0o600 });
    const relayer = spawn(process.execPath, [join(root, "apps/relayer/dist/index.js")], {
      env: {
        ...process.env,
        RELAYER_RPC_URL: RPC,
        RELAYER_CHAIN_ID: String(CHAIN_ID),
        RELAYER_FACTORY: FACTORY,
        RELAYER_PRIVATE_KEY_FILE: keyFile,
        RELAYER_PORT: String(RELAYER_PORT),
        RELAYER_DB_PATH: join(dir, "relayer.sqlite"),
        LOG_LEVEL: "warn",
        NO_PROXY: "127.0.0.1,localhost",
      },
      stdio: ["ignore", "inherit", "inherit"],
    });
    procs.push(relayer);
    const rc = new RelayerClient(RELAYER_URL);
    await waitFor(async () => (await rc.health()).status === "ok", "relayer /v1/health");
    log("relayer up", { relayer: relayerAddr });

    // 3. Owner creates a vault through the real factory, paying the real create fee.
    const payer = privateKeyToAccount(generatePrivateKey());
    await fund(payer.address, parseEther("5"));
    const wallet = createWalletClient({ chain, transport: http(RPC), account: payer });
    const recipient = privateKeyToAccount(generatePrivateKey()).address;
    const salt = toHex(crypto.getRandomValues(new Uint8Array(32))) as Hex;
    const vault = await predictVaultAddress(publicClient, FACTORY, payer.address, salt);
    const ownerKs = Keyset.generate({ chainId: BigInt(CHAIN_ID), vault, keysetId: 1n, height: 4 });
    const agentKs = Keyset.generate({ chainId: BigInt(CHAIN_ID), vault, keysetId: 2n, height: 4 });
    const policy: PolicyInput = {
      config: {
        expiry: 0n,
        paused: false,
        allowAnyNativeRecipient: false,
        maxRelayerFee: parseEther("0.0005"),
      },
      limits: [{ token: NATIVE, maxPerTx: parseEther("0.03"), dailyLimit: parseEther("0.05") }],
      allows: [{ target: recipient, selector: "0x00000000", allowed: true }],
    };
    const feeManager = (await publicClient.readContract({
      address: FACTORY,
      abi: vaultFactoryAbi,
      functionName: "feeManager",
    })) as Address;
    const createFee = (await publicClient.readContract({
      address: feeManager,
      abi: feeManagerAbi,
      functionName: "quoteCreate",
      args: [false],
    })) as bigint;
    const ch = await wallet.writeContract({
      address: FACTORY,
      abi: vaultFactoryAbi,
      functionName: "createVault",
      args: createVaultArgs({
        salt,
        ownerRoot: ownerKs.info.root,
        ownerHeight: 4,
        agentRoot: agentKs.info.root,
        agentHeight: 4,
        policy,
      }),
      value: createFee,
    });
    await publicClient.waitForTransactionReceipt({ hash: ch });
    const fh = await wallet.sendTransaction({ to: vault, value: parseEther("0.08") });
    await publicClient.waitForTransactionReceipt({ hash: fh });
    log("vault created and funded", { vault, createFee: formatEther(createFee) });

    // 4. AI agent through the MCP server in RELAYER mode, configured from env only.
    const agentFile = join(dir, "agent.keyset.json");
    writeFileSync(
      agentFile,
      JSON.stringify(await encryptKeyset(agentKs, "agent", PASSPHRASE, { scryptN: 1 << 14 })),
      { mode: 0o600 },
    );
    const ctx = await openVaultContext(
      loadMcpConfig({
        QKEY_KEY_FILE: agentFile,
        QKEY_PASSPHRASE: PASSPHRASE,
        QKEY_RPC_URL: RPC,
        QKEY_CHAIN_ID: String(CHAIN_ID),
        QKEY_RELAYER_URL: RELAYER_URL,
      }),
    );
    const server = createServer({ open: async () => ctx });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "relayer-fork-e2e", version: "0.0.0" });
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      const status = text(await client.callTool({ name: "qkey_status", arguments: {} }));
      if (!status.includes("Keys left: 16/16")) throw new Error(`unexpected status:\n${status}`);
      log("✓ qkey_status", status.split("\n").at(-1));

      const relayerBefore = await publicClient.getBalance({ address: relayerAddr });
      const tx = await client.callTool({
        name: "qkey_transfer",
        arguments: { to: recipient, amount: "0.01" },
      });
      const out = text(tx);
      if ((tx as { isError?: boolean }).isError) throw new Error(`qkey_transfer failed:\n${out}`);
      const got = await publicClient.getBalance({ address: recipient });
      if (got !== parseEther("0.01")) throw new Error(`recipient got ${formatEther(got)} ETH`);
      const paid = await publicClient.getLogs({
        address: vault,
        event: parseAbiItem("event RelayerPaid(address indexed relayer, uint256 amount)"),
        fromBlock: forkBlock,
      });
      const fee = paid.at(-1)?.args.amount ?? 0n;
      if (paid.at(-1)?.args.relayer !== relayerAddr || fee === 0n)
        throw new Error("vault did not reimburse the relayer");
      const relayerAfter = await publicClient.getBalance({ address: relayerAddr });
      log("✓ qkey_transfer via relayer", {
        recipientReceived: formatEther(got),
        relayerFee: formatEther(fee),
        relayerNet: formatEther(relayerAfter - relayerBefore),
      });
      if (!out.includes("Keys left: 15/16")) throw new Error(`footer missing:\n${out}`);

      const sim = text(
        await client.callTool({
          name: "qkey_simulate",
          arguments: { to: recipient, amount: "0.04" },
        }),
      );
      if (!sim.includes("REJECTED")) throw new Error(`simulate did not reject:\n${sim}`);
      log("✓ qkey_simulate flags the over-limit transfer", { output: sim.split("\n")[0] });

      const over = await client.callTool({
        name: "qkey_transfer",
        arguments: { to: recipient, amount: "0.04" },
      });
      if (!(over as { isError?: boolean }).isError) throw new Error("over-limit transfer accepted");
      log("✓ over-limit transfer refused without using a key");

      const hist = text(await client.callTool({ name: "qkey_history", arguments: {} }));
      if (
        !hist.includes(`leaf #0 -> ${recipient}`) ||
        !hist.includes("success") ||
        !hist.includes("15/16")
      )
        throw new Error(`history missing op:\n${hist}`);
      log("✓ qkey_history shows the relayed operation");

      const q = await rc.quote(vault, "agent");
      log("✓ relayer /v1/quote", { maxRelayerFee: formatEther(BigInt(q.maxRelayerFee)) });
      log("all relayer + MCP checks passed on a fork of Robinhood Chain mainnet");
    } finally {
      await client.close();
      await ctx.close();
    }
  } finally {
    for (const p of procs) p.kill("SIGTERM");
    rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error("RELAYER FORK E2E FAILED:", e instanceof Error ? e.message : e);
  process.exit(1);
});
