import { defineChain, type Chain } from "viem";

/** Parameters for an Elysium network. Supplied from config/env, never hard-coded in library code. */
export interface ElysiumNetworkConfig {
  chainId: number;
  name: string;
  rpcUrl: string;
  explorerUrl?: string;
  testnet: boolean;
}

/**
 * Builds a viem `Chain` for an Elysium network.
 *
 * Note: viem ships an unrelated `elysiumTestnet` (chain 1338). Do not use it; always build
 * the chain from verified configuration via this function.
 */
export function defineElysiumChain(config: ElysiumNetworkConfig): Chain {
  if (!Number.isSafeInteger(config.chainId) || config.chainId <= 0) {
    throw new Error(`Invalid chainId: ${config.chainId}`);
  }
  if (!/^https?:\/\//.test(config.rpcUrl)) {
    throw new Error("rpcUrl must be an http(s) URL");
  }
  return defineChain({
    id: config.chainId,
    name: config.name,
    nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
    rpcUrls: { default: { http: [config.rpcUrl] } },
    ...(config.explorerUrl
      ? {
          blockExplorers: { default: { name: `${config.name} Explorer`, url: config.explorerUrl } },
        }
      : {}),
    testnet: config.testnet,
  });
}
