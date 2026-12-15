import type { Address } from "viem";
import data from "../../../deployments/robinhood-mainnet.json";
import { publicConfig } from "./config";

/** Launch target (Robinhood Chain mainnet). Addresses are null until the deployment exists. */
export interface Deployment {
  chainId: number;
  createFeeWei: bigint;
  refillFeeWei: bigint;
  maxVaultBalanceWei: bigint;
  maxVaults: number;
  deployedAtBlock: number | null;
  /** True once every contract's source is verified on the explorer. */
  sourceVerified: boolean;
  admin: Address | null;
  feeManager: Address | null;
  relayerRegistry: Address | null;
  timelock: Address | null;
  vaultFactory: Address | null;
}

const d = data as Record<string, unknown>;
const addr = (v: unknown) => (typeof v === "string" && v.startsWith("0x") ? (v as Address) : null);

export const deployment: Deployment = {
  chainId: Number(d.chainId),
  createFeeWei: BigInt(d.createFeeWei as number),
  refillFeeWei: BigInt(d.refillFeeWei as number),
  maxVaultBalanceWei: BigInt(d.maxVaultBalanceWei as number),
  maxVaults: Number(d.maxVaults),
  deployedAtBlock: typeof d.deployedAtBlock === "number" ? d.deployedAtBlock : null,
  sourceVerified: d.sourceVerified === true,
  admin: addr(d.admin),
  feeManager: addr(d.feeManager),
  relayerRegistry: addr(d.relayerRegistry),
  timelock: addr(d.timelock),
  vaultFactory: addr(d.vaultFactory),
};

/** Network shown in the UI; configured per build (NEXT_PUBLIC_QKEY_NETWORK_NAME). */
export const networkName = process.env.NEXT_PUBLIC_QKEY_NETWORK_NAME || "Robinhood Chain";
export const NATIVE_SYMBOL = "ETH";

/** The factory this build talks to: env first, then the committed deployment. */
export const factoryAddress: Address | null = publicConfig.factory ?? deployment.vaultFactory;
export const isLive = factoryAddress !== null;
