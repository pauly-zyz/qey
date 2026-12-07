import { execFileSync, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { createPublicClient, createWalletClient, http, type Abi, type Hex } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { foundry } from "viem/chains";

export const RPC = "http://127.0.0.1:8545";
// Anvil's public development mnemonic (well-known, not a secret).
export const devAccount = (i: number) =>
  mnemonicToAccount("test test test test test test test test test test test junk", {
    addressIndex: i,
  });
export const publicClient = createPublicClient({ chain: foundry, transport: http(RPC) });
export const wallet = (i: number) =>
  createWalletClient({ chain: foundry, transport: http(RPC), account: devAccount(i) });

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
  return spawn(anvilBin(), ["--port", "8545", "--chain-id", "31337", "--silent"], {
    stdio: "ignore",
    detached: false,
  });
}
