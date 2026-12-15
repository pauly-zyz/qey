import { execFileSync, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { createPublicClient, createWalletClient, http, type Abi, type Hex } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { defineChain } from "viem";

export const RPC = "http://127.0.0.1:8545";
/**
 * Fork mode: E2E_FORK_URL=https://rpc.mainnet.chain.robinhood.com runs the dashboard against a local
 * fork of Robinhood Chain mainnet with the REAL deployed contracts (E2E_FACTORY from
 * deployments/robinhood-mainnet.json). Before launch, point it at a local fork where Deploy.s.sol ran.
 */
export const FORK_URL = process.env.E2E_FORK_URL;
export const CHAIN_ID = FORK_URL ? Number(process.env.E2E_FORK_CHAIN_ID ?? 4663) : 31337;
const chain = defineChain({
  id: CHAIN_ID,
  name: "e2e",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});
// Anvil's public development mnemonic (well-known, not a secret).
export const devAccount = (i: number) =>
  mnemonicToAccount("test test test test test test test test test test test junk", {
    addressIndex: i,
  });
export const publicClient = createPublicClient({ chain, transport: http(RPC) });
export const wallet = (i: number) =>
  createWalletClient({ chain, transport: http(RPC), account: devAccount(i) });

// Playwright runs from apps/web.
const out = resolve(process.cwd(), "../../packages/contracts/out");
export function artifact(file: string, name: string): { abi: Abi; bytecode: Hex } {
  const a = JSON.parse(readFileSync(join(out, `${file}/${name}.json`), "utf8"));
  return { abi: a.abi, bytecode: a.bytecode.object };
}

export function anvilBin(): string {
  for (const c of [process.env.ANVIL_PATH, join(homedir(), ".foundry/bin/anvil"), "anvil"]) {
    if (!c) continue;
    try {
      execFileSync(c, ["--version"], { stdio: "ignore" });
      return c;
    } catch {
      /* next */
    }
  }
  throw new Error("anvil not found (install Foundry)");
}

export function startAnvil() {
  const fork = FORK_URL ? ["--fork-url", FORK_URL] : [];
  return spawn(
    anvilBin(),
    ["--port", "8545", "--chain-id", String(CHAIN_ID), "--silent", ...fork],
    {
      stdio: "ignore",
      detached: false,
    },
  );
}
