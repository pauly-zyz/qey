import { spawn, type ChildProcess, execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "node:net";
import {
  createPublicClient,
  createTestClient,
  createWalletClient,
  http,
  type Abi,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
} from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { defineElysiumChain } from "../../src/index.js";

// Anvil's public, well-known development mnemonic (not a secret).
export const DEV_MNEMONIC = "test test test test test test test test test test test junk";
export const devAccount = (i: number) => mnemonicToAccount(DEV_MNEMONIC, { addressIndex: i });

export function anvilBinary(): string | null {
  const candidates = [
    process.env.ANVIL_PATH,
    join(homedir(), ".foundry/bin/anvil"),
    "anvil",
  ].filter(Boolean) as string[];
  for (const c of candidates) {
    try {
      execFileSync(c, ["--version"], { stdio: "ignore" });
      return c;
    } catch {
      /* next */
    }
  }
  return null;
}

export const contractsOut = resolve(__dirname, "../../../contracts/out");
export const haveArtifacts = () =>
  existsSync(join(contractsOut, "VaultFactory.sol/VaultFactory.json"));

export function artifact(file: string, name: string): { abi: Abi; bytecode: Hex } {
  const a = JSON.parse(readFileSync(join(contractsOut, `${file}/${name}.json`), "utf8"));
  return { abi: a.abi, bytecode: a.bytecode.object };
}

async function freePort(): Promise<number> {
  return new Promise((res) => {
    const s = createServer();
    s.listen(0, () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => res(port));
    });
  });
}

export interface Anvil {
  url: string;
  chain: Chain;
  proc: ChildProcess;
  publicClient: PublicClient;
  testClient: ReturnType<typeof createTestClient>;
  wallet: (i: number) => ReturnType<typeof createWalletClient>;
  stop: () => void;
}

export async function startAnvil(chainId = 31337, extraArgs: string[] = []): Promise<Anvil> {
  const bin = anvilBinary();
  if (!bin) throw new Error("anvil not found");
  const port = await freePort();
  const proc = spawn(
    bin,
    ["--port", String(port), "--chain-id", String(chainId), "--silent", ...extraArgs],
    { stdio: "ignore" },
  );
  const url = `http://127.0.0.1:${port}`;
  const chain = defineElysiumChain({ chainId, name: "Anvil", rpcUrl: url, testnet: true });
  const publicClient = createPublicClient({ chain, transport: http(url) }) as PublicClient;
  for (let i = 0; i < 100; i++) {
    try {
      await publicClient.getChainId();
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  return {
    url,
    chain,
    proc,
    publicClient,
    testClient: createTestClient({ chain, mode: "anvil", transport: http(url) }),
    wallet: (i) => createWalletClient({ chain, transport: http(url), account: devAccount(i) }),
    stop: () => proc.kill("SIGTERM"),
  };
}

export async function deploy(
  a: Anvil,
  file: string,
  name: string,
  args: unknown[] = [],
  from = 0,
): Promise<Address> {
  const { abi, bytecode } = artifact(file, name);
  const w = a.wallet(from);
  const hash = await w.deployContract({ abi, bytecode, args, account: w.account!, chain: a.chain });
  const r = await a.publicClient.waitForTransactionReceipt({ hash });
  return r.contractAddress!;
}
