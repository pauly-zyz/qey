import { defineChain, type Chain } from "viem";

/** Parameters for a QKEY network. Supplied from config/env, never hard-coded in library code. */
export interface QkeyNetworkConfig {
  chainId: number;
  name: string;
  rpcUrl: string;
  explorerUrl?: string;
  testnet: boolean;
  /** Native gas token. Defaults to ETH (Robinhood Chain). */
  nativeCurrency?: { name: string; symbol: string; decimals: number };
}

export const DEFAULT_NATIVE_CURRENCY = { name: "Ether", symbol: "ETH", decimals: 18 } as const;

/**
 * Builds a viem `Chain` for a QKEY network (Robinhood Chain mainnet 4663 / testnet 46630, or a
 * local devnet) from verified configuration. Values come from `config/networks.json` or env.
 */
export function defineQkeyChain(config: QkeyNetworkConfig): Chain {
  if (!Number.isSafeInteger(config.chainId) || config.chainId <= 0) {
    throw new Error(`Invalid chainId: ${config.chainId}`);
  }
  if (!/^https?:\/\//.test(config.rpcUrl)) {
    throw new Error("rpcUrl must be an http(s) URL");
  }
  return defineChain({
    id: config.chainId,
    name: config.name,
    nativeCurrency: config.nativeCurrency ?? DEFAULT_NATIVE_CURRENCY,
    rpcUrls: { default: { http: [config.rpcUrl] } },
    ...(config.explorerUrl
      ? {
          blockExplorers: { default: { name: `${config.name} Explorer`, url: config.explorerUrl } },
        }
      : {}),
    testnet: config.testnet,
  });
}
