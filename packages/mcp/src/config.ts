import { readFileSync, statSync } from "node:fs";
import { z } from "zod";

/**
 * MCP server configuration. Everything comes from the environment; the key file path and the
 * passphrase are never echoed in tool output or error messages.
 */
export const McpConfigSchema = z.object({
  QKEY_KEY_FILE: z.string().min(1, "QKEY_KEY_FILE is required"),
  QKEY_PASSPHRASE: z.string().optional(),
  QKEY_PASSPHRASE_FILE: z.string().optional(),
  QKEY_RPC_URL: z.string().url("QKEY_RPC_URL must be a URL"),
  QKEY_CHAIN_ID: z.coerce.number().int().positive(),
  QKEY_RELAYER_URL: z.string().url().optional(),
  QKEY_RELAYER_API_KEY: z.string().optional(),
  /**
   * Direct mode (no relayer): mode-600 file with a 0x-hex private key of a small ECDSA wallet that
   * only PAYS GAS. It cannot authorize vault funds (that needs a WOTS+ key). Exactly one of
   * QKEY_RELAYER_URL and QKEY_GAS_KEY_FILE must be set.
   */
  QKEY_GAS_KEY_FILE: z.string().optional(),
  /** Comma-separated ERC-20 addresses to include in status output. */
  QKEY_TOKENS: z.string().optional(),
  QKEY_EXPLORER_URL: z.string().url().optional(),
  /** Blocks scanned by qkey_history (Elysium has ~100 ms blocks). */
  QKEY_HISTORY_BLOCKS: z.coerce.number().int().positive().default(200_000),
  QKEY_DEADLINE_SECONDS: z.coerce.number().int().min(30).max(86_400).default(600),
});

export type McpConfig = z.infer<typeof McpConfigSchema>;

/**
 * Env vars were renamed from `QEY_*` to `QKEY_*` (0.2.0). Configs written for 0.1.x still work:
 * a legacy variable is used only when its `QKEY_*` counterpart is not set.
 */
export function withLegacyEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env };
  const legacy = "QEY_";
  for (const [k, v] of Object.entries(env)) {
    if (k.startsWith(legacy) && out[`QKEY_${k.slice(legacy.length)}`] === undefined) {
      out[`QKEY_${k.slice(legacy.length)}`] = v;
    }
  }
  return out;
}

export function loadMcpConfig(env: NodeJS.ProcessEnv = process.env): McpConfig {
  const r = McpConfigSchema.safeParse(withLegacyEnv(env));
  if (!r.success) {
    // Only variable names and messages, never values.
    throw new Error(
      `invalid QKEY MCP configuration: ${r.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`,
    );
  }
  return r.data;
}

/** Reads a mode-600 file holding a 0x-prefixed 32-byte hex private key. Never echoes the value. */
export function readGasKeyFile(path: string): `0x${string}` {
  const st = statSync(path);
  if (process.platform !== "win32" && (st.mode & 0o077) !== 0) {
    throw new Error("QKEY_GAS_KEY_FILE must not be accessible by group/others (chmod 600)");
  }
  const key = readFileSync(path, "utf8").trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) {
    throw new Error("QKEY_GAS_KEY_FILE does not contain a 0x-prefixed 32-byte hex private key");
  }
  return key as `0x${string}`;
}

/** Resolves the passphrase from QKEY_PASSPHRASE or a mode-600 QKEY_PASSPHRASE_FILE. */
export function resolvePassphrase(cfg: McpConfig): string {
  if (cfg.QKEY_PASSPHRASE_FILE) {
    const st = statSync(cfg.QKEY_PASSPHRASE_FILE);
    if (process.platform !== "win32" && (st.mode & 0o077) !== 0) {
      throw new Error("QKEY_PASSPHRASE_FILE must not be accessible by group/others (chmod 600)");
    }
    return readFileSync(cfg.QKEY_PASSPHRASE_FILE, "utf8").replace(/\r?\n$/, "");
  }
  if (cfg.QKEY_PASSPHRASE) return cfg.QKEY_PASSPHRASE;
  throw new Error("set QKEY_PASSPHRASE or QKEY_PASSPHRASE_FILE");
}
