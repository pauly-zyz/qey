import { http, createConfig, type CreateConnectorFn } from "wagmi";
import { injected, mock } from "wagmi/connectors";
import { defineElysiumChain } from "@qey/sdk";
import { publicConfig } from "./config";

/** Elysium chain built from public env config (see .env.example). Falls back to a local devnet. */
export const elysium =
  publicConfig.chainId && publicConfig.rpcUrl
    ? defineElysiumChain({
        chainId: publicConfig.chainId,
        name: publicConfig.chainId === 99901 ? "Elysium" : "Elysium Testnet",
        rpcUrl: publicConfig.rpcUrl,
        ...(publicConfig.explorerUrl ? { explorerUrl: publicConfig.explorerUrl } : {}),
        testnet: publicConfig.chainId !== 99901,
      })
    : defineElysiumChain({
        chainId: 31337,
        name: "Local devnet",
        rpcUrl: "http://127.0.0.1:8545",
        testnet: true,
      });

// Anvil's public development account #0 (well-known, not a secret). Only used in e2e mode,
// where the mock connector forwards signing to the local anvil node.
const E2E_ACCOUNT = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";

const connectors: CreateConnectorFn[] = publicConfig.e2e
  ? [mock({ accounts: [E2E_ACCOUNT], features: { defaultConnected: false } })]
  : [injected()];

export const wagmiConfig = createConfig({
  chains: [elysium],
  connectors,
  transports: { [elysium.id]: http() },
  ssr: true,
});
