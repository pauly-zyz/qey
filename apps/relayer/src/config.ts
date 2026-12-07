import { readFileSync, statSync } from "node:fs";
import { z } from "zod";
import type { Hex } from "viem";

const addr = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "address");
const bigintStr = z
  .string()
  .regex(/^\d+$/)
  .transform((s) => BigInt(s));
const bool = z
  .string()
  .optional()
  .transform((v) => v === "1" || v === "true");

export const ConfigSchema = z.object({
  RELAYER_RPC_URL: z.string().url(),
  RELAYER_CHAIN_ID: z.coerce.number().int().positive(),
  RELAYER_FACTORY: addr,
  RELAYER_PRIVATE_KEY_FILE: z.string().min(1).optional(),
  RELAYER_HOST: z.string().default("127.0.0.1"),
  RELAYER_PORT: z.coerce.number().int().default(8787),
  RELAYER_DB_PATH: z.string().default("./relayer.sqlite"),
  RELAYER_API_KEYS: z.string().optional(),
  RELAYER_CORS_ORIGINS: z.string().optional(),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(60),
  VAULT_OPS_PER_MINUTE: z.coerce.number().int().positive().default(20),
  FEE_MARGIN_BPS: z.coerce.number().int().min(0).max(10_000).default(2000),
  ALLOW_UNPROFITABLE: bool,
  QUOTE_GAS_AGENT: bigintStr.default(450_000n),
  QUOTE_GAS_OWNER: bigintStr.default(500_000n),
  MAX_GAS_PER_OP: bigintStr.default(3_000_000n),
  MIN_DEADLINE_SECONDS: z.coerce.number().int().min(0).default(15),
  MIN_BALANCE_WEI: bigintStr.default(500_000_000_000_000_000n),
  HARD_MIN_BALANCE_WEI: bigintStr.default(50_000_000_000_000_000n),
  BALANCE_CHECK_SECONDS: z.coerce.number().int().positive().default(60),
  ALERT_WEBHOOK_URL: z.string().url().optional(),
  RECEIPT_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
  LOG_LEVEL: z.string().default("info"),
});

export type RelayerConfig = z.infer<typeof ConfigSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): RelayerConfig {
  const r = ConfigSchema.safeParse(env);
  if (!r.success) {
    throw new Error(
      `invalid relayer config: ${r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
    );
  }
  return r.data;
}

/**
 * Reads the hot-wallet key from a file that must not be readable by group/others.
 * The key is never logged and never accepted from a plain environment variable.
 */
export function readPrivateKeyFile(path: string): Hex {
  const st = statSync(path);
  if (process.platform !== "win32" && (st.mode & 0o077) !== 0) {
    throw new Error(`${path} must not be accessible by group/others (chmod 600)`);
  }
  const key = readFileSync(path, "utf8").trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(key))
    throw new Error(`${path} does not contain a 32-byte hex private key`);
  return key as Hex;
}
