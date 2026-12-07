import {
  createPublicClient,
  createWalletClient,
  getAddress,
  http,
  type Address,
  type PublicClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  QeyClient,
  RelayerClient,
  defineElysiumChain,
  keyFileInfo,
  type Submitter,
} from "@qey/sdk";
import { openKeyFile, readKeyFile } from "@qey/sdk/node";
import { readGasKeyFile, resolvePassphrase, type McpConfig } from "./config.js";

/** Everything a tool needs to operate the vault. */
export interface VaultContext {
  client: QeyClient;
  publicClient: PublicClient;
  explorerUrl?: string;
  historyBlocks: number;
  /** Direct mode only: the ECDSA wallet that pays gas (never authorizes vault funds). */
  gasPayer?: Address;
  /** Values that must never appear in tool output. */
  secrets: string[];
  close(): Promise<void>;
}

/** Opens the agent key file from env configuration and builds a relayer-backed or direct client. */
export async function openVaultContext(cfg: McpConfig): Promise<VaultContext> {
  const passphrase = resolvePassphrase(cfg);
  const meta = keyFileInfo(await readKeyFile(cfg.QEY_KEY_FILE));
  if (meta.kind !== "agent") {
    throw new Error(
      "the configured key file is not an AGENT key file (owner keys never belong in an agent)",
    );
  }
  if (meta.chainId !== BigInt(cfg.QEY_CHAIN_ID)) {
    throw new Error(
      `key file is for chain ${meta.chainId}, but QEY_CHAIN_ID is ${cfg.QEY_CHAIN_ID}`,
    );
  }
  if (!cfg.QEY_RELAYER_URL === !cfg.QEY_GAS_KEY_FILE) {
    throw new Error(
      "set exactly one of QEY_RELAYER_URL (relayer mode) or QEY_GAS_KEY_FILE (direct mode)",
    );
  }

  const chain = defineElysiumChain({
    chainId: cfg.QEY_CHAIN_ID,
    name: `Elysium (${cfg.QEY_CHAIN_ID})`,
    rpcUrl: cfg.QEY_RPC_URL,
    ...(cfg.QEY_EXPLORER_URL ? { explorerUrl: cfg.QEY_EXPLORER_URL } : {}),
    testnet: cfg.QEY_CHAIN_ID !== 99901,
  });
  const publicClient = createPublicClient({
    chain,
    transport: http(cfg.QEY_RPC_URL),
  }) as PublicClient;
  const rpcChain = await publicClient.getChainId();
  if (rpcChain !== cfg.QEY_CHAIN_ID) {
    throw new Error(`RPC reports chain ${rpcChain}, expected ${cfg.QEY_CHAIN_ID}`);
  }

  const { keyset, state } = await openKeyFile(cfg.QEY_KEY_FILE, passphrase);
  let submitter: Submitter;
  let gasPayer: Address | undefined;
  if (cfg.QEY_RELAYER_URL) {
    const relayer = new RelayerClient(cfg.QEY_RELAYER_URL, {
      ...(cfg.QEY_RELAYER_API_KEY ? { apiKey: cfg.QEY_RELAYER_API_KEY } : {}),
    });
    submitter = { type: "relayer", relayer };
  } else {
    const account = privateKeyToAccount(readGasKeyFile(cfg.QEY_GAS_KEY_FILE!));
    gasPayer = account.address;
    submitter = {
      type: "direct",
      wallet: createWalletClient({ chain, transport: http(cfg.QEY_RPC_URL), account }),
    };
  }
  const tokens: Address[] = (cfg.QEY_TOKENS ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => getAddress(t));
  const client = new QeyClient({
    publicClient,
    vault: keyset.info.vault,
    keyset,
    state,
    submitter,
    trackedTokens: tokens,
    deadlineSeconds: cfg.QEY_DEADLINE_SECONDS,
  });
  return {
    client,
    publicClient,
    ...(cfg.QEY_EXPLORER_URL ? { explorerUrl: cfg.QEY_EXPLORER_URL } : {}),
    historyBlocks: cfg.QEY_HISTORY_BLOCKS,
    ...(gasPayer ? { gasPayer } : {}),
    secrets: [
      passphrase,
      cfg.QEY_KEY_FILE,
      cfg.QEY_RELAYER_API_KEY ?? "",
      cfg.QEY_GAS_KEY_FILE ?? "",
    ].filter((s) => s.length >= 4),
    close: () => state.close(),
  };
}
