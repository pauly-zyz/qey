import { getAddress, isAddress, type Address } from "viem";

/** Public (browser) configuration. All values come from NEXT_PUBLIC_* env vars at build time. */
const env = {
  chainId: process.env.NEXT_PUBLIC_ELYSIUM_CHAIN_ID ?? "",
  rpcUrl: process.env.NEXT_PUBLIC_ELYSIUM_RPC_URL ?? "",
  explorerUrl: process.env.NEXT_PUBLIC_ELYSIUM_EXPLORER_URL ?? "",
  factory: process.env.NEXT_PUBLIC_QKEY_FACTORY ?? "",
  relayerUrl: process.env.NEXT_PUBLIC_QKEY_RELAYER_URL ?? "",
  e2e: process.env.NEXT_PUBLIC_QKEY_E2E === "1",
  scryptN: Number(process.env.NEXT_PUBLIC_QKEY_SCRYPT_N ?? 0),
};

export const publicConfig = {
  chainId: Number(env.chainId) > 0 ? Number(env.chainId) : null,
  rpcUrl: env.rpcUrl || null,
  explorerUrl: env.explorerUrl.replace(/\/$/, "") || null,
  factory: isAddress(env.factory) ? (getAddress(env.factory) as Address) : null,
  relayerUrl: env.relayerUrl || null,
  /** Test mode: uses wagmi's mock connector against a local anvil (never in production). */
  e2e: env.e2e,
  /** scrypt cost for key files created in the browser (default 2^17; lower only in e2e tests). */
  scryptN: env.scryptN >= 1 << 14 ? env.scryptN : 1 << 17,
};

export const isConfigured = () =>
  publicConfig.chainId !== null && publicConfig.rpcUrl !== null && publicConfig.factory !== null;

export const explorerTx = (hash: string) =>
  publicConfig.explorerUrl ? `${publicConfig.explorerUrl}/tx/${hash}` : null;
export const explorerAddress = (addr: string) =>
  publicConfig.explorerUrl ? `${publicConfig.explorerUrl}/address/${addr}` : null;
