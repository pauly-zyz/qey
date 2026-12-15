/**
 * End-to-end lifecycle check against a deployed QKEY system (anvil, a Robinhood Chain fork, or Robinhood Chain testnet).
 *
 *   QKEY_DEPLOYMENTS_FILE=../../deployments/testnet.json \
 *   QKEY_E2E_RPC_URL=https://rpc.testnet.chain.robinhood.com \
 *   QKEY_E2E_KEY_FILE=~/.qkey/testnet-deployer.key \     # 0x-hex key, chmod 600, NEVER in the repo
 *   pnpm --filter @qey/sdk e2e
 *
 * Steps: create vault -> agent transactions until the keyset is exhausted -> refill ->
 * over-limit transaction rejected (locally AND on-chain) -> guardian freeze -> agent rejected ->
 * owner unfreeze -> agent works again -> owner withdraw. Writes a JSON report.
 *
 * The funded account only pays gas and the vault deposit; it never authorizes vault funds.
 */
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import {
  createPublicClient,
  createWalletClient,
  formatEther,
  http,
  keccak256,
  parseEther,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  Keyset,
  LeafStateManager,
  MemoryStateBackend,
  NATIVE,
  OwnerClient,
  PolicyViolationError,
  QkeyClient,
  agentVaultAbi,
  createVaultArgs,
  defineQkeyChain,
  encryptKeyset,
  feeManagerAbi,
  keysetKey,
  predictVaultAddress,
  vaultFactoryAbi,
} from "../src/index.js";

// Anvil's public development key #0 (well-known, not a secret): only used on chain 31337.
const ANVIL_KEY0 = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

const deploymentsFile = process.env.QKEY_DEPLOYMENTS_FILE ?? "../../deployments/local.json";
const rpcUrl = process.env.QKEY_E2E_RPC_URL ?? "http://127.0.0.1:8545";
const reportFile = process.env.QKEY_E2E_REPORT ?? deploymentsFile.replace(/\.json$/, "-e2e.json");
const AGENT_HEIGHT = 4; // 16 keys

const dep = JSON.parse(readFileSync(deploymentsFile, "utf8")) as {
  vaultFactory: Address;
  chainId: number;
};
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);

function loadKey(chainId: number): Hex {
  const p = process.env.QKEY_E2E_KEY_FILE?.replace(/^~/, homedir());
  if (!p) {
    if (chainId === 31337) return ANVIL_KEY0;
    throw new Error("QKEY_E2E_KEY_FILE is required on public networks");
  }
  if ((statSync(p).mode & 0o077) !== 0) throw new Error(`${p} must be chmod 600`);
  const k = readFileSync(p, "utf8").trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(k)) throw new Error(`${p} does not contain a hex private key`);
  return k as Hex;
}

async function main() {
  const probe = createPublicClient({ transport: http(rpcUrl) });
  const chainId = await probe.getChainId();
  if (chainId !== Number(dep.chainId))
    throw new Error(`RPC chain ${chainId} != deployment chain ${dep.chainId}`);
  // Mainnet only as an owner-approved smoke test with tiny amounts (MAINNET_CHECKLIST.md, section D).
  if (chainId === 4663 && process.env.QKEY_E2E_ALLOW_MAINNET !== "I_HAVE_OWNER_APPROVAL")
    throw new Error(
      "refusing to run on mainnet without QKEY_E2E_ALLOW_MAINNET=I_HAVE_OWNER_APPROVAL",
    );
  const chain = defineQkeyChain({ chainId, name: `chain-${chainId}`, rpcUrl, testnet: true });
  const publicClient = createPublicClient({
    chain,
    transport: http(rpcUrl),
    pollingInterval: 250,
  }) as PublicClient;
  const account = privateKeyToAccount(loadKey(chainId));
  const wallet = createWalletClient({ chain, transport: http(rpcUrl), account });
  const report: Record<string, unknown> = {
    chainId,
    factory: dep.vaultFactory,
    payer: account.address,
    steps: [],
  };
  const steps = report.steps as Array<Record<string, unknown>>;
  const step = (name: string, data: Record<string, unknown> = {}) => {
    steps.push({ name, ...data });
    log(
      "✓",
      name,
      JSON.stringify(data, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
    );
  };
  const startBalance = await publicClient.getBalance({ address: account.address });
  log("payer", account.address, formatEther(startBalance), "ETH");

  // 1. Create the vault.
  const salt = keccak256(toHex(`qkey-e2e-${Date.now()}-${Math.random()}`));
  const vault = await predictVaultAddress(publicClient, dep.vaultFactory, account.address, salt);
  const cid = BigInt(chainId);
  const ownerKs = Keyset.generate({ chainId: cid, vault, keysetId: 1n, height: 4 });
  let agentKs = Keyset.generate({ chainId: cid, vault, keysetId: 2n, height: AGENT_HEIGHT });
  // QKEY_E2E_RECIPIENT lets a mainnet smoke test send the tiny transfers back to the payer.
  const recipient = (process.env.QKEY_E2E_RECIPIENT ??
    privateKeyToAccount(generatePrivateKey()).address) as Address;
  const perTx = parseEther(process.env.QKEY_E2E_PER_TX ?? "0.0001");
  const fm = (await publicClient.readContract({
    address: dep.vaultFactory,
    abi: vaultFactoryAbi,
    functionName: "feeManager",
  })) as Address;
  const createFee =
    fm === zeroAddress
      ? 0n
      : ((await publicClient.readContract({
          address: fm,
          abi: feeManagerAbi,
          functionName: "quoteCreate",
          args: [false],
        })) as bigint);
  // Public networks: the vault must hold enough for the refill fee (paid from the vault) plus the
  // transfers, and the owner keyset is backed up (encrypted) so leftovers can always be withdrawn.
  const fund = parseEther(process.env.QKEY_E2E_FUND ?? "0.02");
  const refillQuote =
    fm === zeroAddress
      ? 0n
      : ((await publicClient.readContract({
          address: fm,
          abi: feeManagerAbi,
          functionName: "quoteRefill",
          args: [false],
        })) as bigint);
  if (fund < refillQuote + perTx * 4n)
    throw new Error(
      `QKEY_E2E_FUND ${formatEther(fund)} is below refill fee ${formatEther(refillQuote)} + transfers`,
    );
  const backupDir = process.env.QKEY_E2E_BACKUP_DIR?.replace(/^~/, homedir());
  if (backupDir) {
    const pass = process.env.QKEY_E2E_BACKUP_PASS;
    if (!pass || pass.length < 12) throw new Error("QKEY_E2E_BACKUP_PASS (>= 12 chars) required");
    mkdirSync(backupDir, { recursive: true, mode: 0o700 });
    const file = join(backupDir, `owner-${vault}.keyset.json`);
    writeFileSync(file, JSON.stringify(await encryptKeyset(ownerKs, "owner", pass)), {
      mode: 0o600,
    });
    log("owner keyset backed up", file);
  }
  const createTx = await wallet.writeContract({
    address: dep.vaultFactory,
    abi: vaultFactoryAbi,
    functionName: "createVault",
    args: createVaultArgs({
      salt,
      ownerRoot: ownerKs.info.root,
      ownerHeight: 4,
      agentRoot: agentKs.info.root,
      agentHeight: AGENT_HEIGHT,
      guardian: account.address,
      policy: {
        config: { expiry: 0n, paused: false, allowAnyNativeRecipient: false, maxRelayerFee: 0n },
        limits: [{ token: NATIVE, maxPerTx: perTx * 2n, dailyLimit: parseEther("0.01") }],
        allows: [{ target: recipient, selector: "0x00000000", allowed: true }],
      },
    }),
    value: createFee,
  });
  const createRcpt = await publicClient.waitForTransactionReceipt({ hash: createTx });
  step("create vault", { vault, tx: createTx, gasUsed: createRcpt.gasUsed, createFee });
  const fundTx = await wallet.sendTransaction({ to: vault, value: fund });
  await publicClient.waitForTransactionReceipt({ hash: fundTx });
  step("fund vault", { amount: formatEther(fund), tx: fundTx });

  const mkState = (ks: Keyset, tag: string) =>
    LeafStateManager.open(new MemoryStateBackend(`e2e-${tag}-${ks.info.keysetId}`), {
      keysetKey: keysetKey(cid, vault, ks.info.keysetId),
      size: ks.size,
    });
  const submitter = { type: "direct" as const, wallet };
  let agent = new QkeyClient({
    publicClient,
    vault,
    keyset: agentKs,
    state: await mkState(agentKs, "a"),
    submitter,
  });
  const owner = new OwnerClient({
    publicClient,
    vault,
    keyset: ownerKs,
    state: await mkState(ownerKs, "o"),
    submitter,
  });

  // 2. Exhaust the agent keyset.
  const gas: bigint[] = [];
  for (let i = 0; i < agentKs.size; i++) {
    const r = await agent.transfer({ to: recipient, amount: perTx / 10n });
    const rc = await publicClient.getTransactionReceipt({ hash: r.txHash! });
    gas.push(rc.gasUsed);
  }
  const avgGas = gas.reduce((a, b) => a + b, 0n) / BigInt(gas.length);
  step("agent transactions until exhausted", {
    count: gas.length,
    avgGasUsed: avgGas,
    maxGasUsed: gas.reduce((a, b) => (a > b ? a : b)),
  });
  const left = (await publicClient.readContract({
    address: vault,
    abi: agentVaultAbi,
    functionName: "remainingLeaves",
    args: [2n],
  })) as bigint;
  if (left !== 0n) throw new Error(`expected 0 keys left on-chain, got ${left}`);
  try {
    await agent.transfer({ to: recipient, amount: 1n });
    throw new Error("transfer with an exhausted keyset should fail");
  } catch (e) {
    if (!(e instanceof PolicyViolationError)) throw e;
    step("exhausted keyset rejected", { reason: e.result.reasons.join("; ") });
  }

  // 3. Refill.
  const nextId = await owner.nextKeysetId();
  agentKs = Keyset.generate({ chainId: cid, vault, keysetId: nextId, height: AGENT_HEIGHT });
  const refillFee =
    fm === zeroAddress
      ? 0n
      : ((await publicClient.readContract({
          address: fm,
          abi: feeManagerAbi,
          functionName: "quoteRefill",
          args: [false],
        })) as bigint);
  const refill = await owner.refill({
    root: agentKs.info.root,
    height: AGENT_HEIGHT,
    expectedKeysetId: nextId,
    maxFee: refillFee,
  });
  agent = new QkeyClient({
    publicClient,
    vault,
    keyset: agentKs,
    state: await mkState(agentKs, "a"),
    submitter,
  });
  await agent.transfer({ to: recipient, amount: perTx });
  step("refill and transact with the new keyset", {
    keysetId: nextId,
    tx: refill.txHash,
    refillFee,
  });

  // 4. Over-limit transaction: rejected locally without using a key, and rejected on-chain.
  const leftBefore = agent.state.remaining();
  try {
    await agent.transfer({ to: recipient, amount: perTx * 3n });
    throw new Error("over-limit transfer should fail");
  } catch (e) {
    if (!(e instanceof PolicyViolationError)) throw e;
  }
  if (agent.state.remaining() !== leftBefore)
    throw new Error("local rejection must not burn a key");
  const { signed } = await agent.signCall({ target: recipient, value: perTx * 3n, data: "0x" }, 0n);
  let onchainReason = "";
  try {
    await agent.simulateOnChain(signed, account.address, 0n);
  } catch (e) {
    onchainReason = (e as { shortMessage?: string }).shortMessage ?? String(e);
  }
  if (!onchainReason) throw new Error("vault accepted an over-limit transaction");
  step("over-limit rejected (local + on-chain)", { onchain: onchainReason.split("\n")[0] });

  // 5. Freeze (guardian), agent blocked, owner unfreezes.
  const fz = await wallet.writeContract({
    address: vault,
    abi: agentVaultAbi,
    functionName: "freeze",
  });
  await publicClient.waitForTransactionReceipt({ hash: fz });
  const frozenSim = await agent.simulate({ target: recipient, value: 1n, data: "0x" });
  if (frozenSim.ok) throw new Error("frozen vault must reject agent operations");
  step("guardian freeze blocks the agent", { tx: fz, reason: frozenSim.reasons[0] });
  const uf = await owner.unfreeze();
  await agent.transfer({ to: recipient, amount: 1n });
  step("owner unfreeze; agent works again", { tx: uf.txHash });

  // 6. Withdraw everything back to the payer.
  const bal = await publicClient.getBalance({ address: vault });
  const wd = await owner.withdraw({ to: account.address, amount: bal });
  const after = await publicClient.getBalance({ address: vault });
  if (after !== 0n) throw new Error(`vault balance after withdraw: ${after}`);
  step("owner withdraw", { amount: formatEther(bal), tx: wd.txHash });

  const endBalance = await publicClient.getBalance({ address: account.address });
  report.totalCostEth = formatEther(startBalance - endBalance);
  report.recipientReceived = formatEther(await publicClient.getBalance({ address: recipient }));
  report.finishedAt = new Date().toISOString();
  writeFileSync(
    reportFile,
    JSON.stringify(report, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n",
  );
  log("all steps passed; report written to", reportFile);
}

main().catch((e) => {
  console.error("E2E FAILED:", e instanceof Error ? e.message : e);
  process.exit(1);
});
