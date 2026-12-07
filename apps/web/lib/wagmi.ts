import { http, createConfig } from "wagmi";
import { defineElysiumChain } from "@qey/sdk";

const chainId = Number(process.env.NEXT_PUBLIC_ELYSIUM_CHAIN_ID ?? "0");
const rpcUrl = process.env.NEXT_PUBLIC_ELYSIUM_RPC_URL ?? "";
const explorerUrl = process.env.NEXT_PUBLIC_ELYSIUM_EXPLORER_URL || undefined;

/** Elysium chain built from public env config (see .env.example). Falls back to a local devnet. */
export const elysium =
  chainId > 0 && rpcUrl
    ? defineElysiumChain({ chainId, name: "Elysium", rpcUrl, explorerUrl, testnet: true })
    : defineElysiumChain({
        chainId: 31337,
        name: "Local",
        rpcUrl: "http://127.0.0.1:8545",
        testnet: true,
      });

export const wagmiConfig = createConfig({
  chains: [elysium],
  transports: { [elysium.id]: http() },
  ssr: true,
});
