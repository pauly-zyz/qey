import { zeroAddress as NATIVE } from "viem";
import { artifact, devAccount, publicClient, startAnvil, wallet } from "./chain";
import { E2E_FACTORY } from "../playwright.config";

/** Starts anvil and deploys the VaultFactory (no fees, no caps) at a deterministic address. */
export default async function globalSetup() {
  const proc = startAnvil();
  for (let i = 0; i < 100; i++) {
    try {
      await publicClient.getChainId();
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  const { abi, bytecode } = artifact("VaultFactory.sol", "VaultFactory");
  const w = wallet(0);
  const hash = await w.deployContract({
    abi,
    bytecode,
    args: [devAccount(0).address, NATIVE, 2n ** 256n - 1n, 2n ** 256n - 1n],
  });
  const r = await publicClient.waitForTransactionReceipt({ hash });
  if (r.contractAddress?.toLowerCase() !== E2E_FACTORY.toLowerCase()) {
    proc.kill();
    throw new Error(
      `factory deployed at ${r.contractAddress}, expected ${E2E_FACTORY} (is another node on :8545?)`,
    );
  }
  return async () => {
    proc.kill("SIGTERM");
  };
}
