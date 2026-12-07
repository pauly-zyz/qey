import { readFileSync, statSync } from "node:fs";
import { z } from "zod";

/**
 * MCP server configuration. Everything comes from the environment; the key file path and the
 * passphrase are never echoed in tool output or error messages.
 */
export const McpConfigSchema = z.object({
  QEY_KEY_FILE: z.string().min(1, "QEY_KEY_FILE is required"),
  QEY_PASSPHRASE: z.string().optional(),
  QEY_PASSPHRASE_FILE: z.string().optional(),
  QEY_RPC_URL: z.string().url("QEY_RPC_URL must be a URL"),
  QEY_CHAIN_ID: z.coerce.number().int().positive(),
  QEY_RELAYER_URL: z.string().url().optional(),
  QEY_RELAYER_API_KEY: z.string().optional(),
  /**
   * Direct mode (no relayer): mode-600 file with a 0x-hex private key of a small ECDSA wallet that
   * only PAYS GAS. It cannot authorize vault funds (that needs a WOTS+ key). Exactly one of
   * QEY_RELAYER_URL and QEY_GAS_KEY_FILE must be set.
   */
  QEY_GAS_KEY_FILE: z.string().optional(),
  /** Comma-separated ERC-20 addresses to include in status output. */
  QEY_TOKENS: z.string().optional(),
  QEY_EXPLORER_URL: z.string().url().optional(),
  /** Blocks scanned by qey_history (Elysium has ~100 ms blocks). */
  QEY_HISTORY_BLOCKS: z.coerce.number().int().positive().default(200_000),
  QEY_DEADLINE_SECONDS: z.coerce.number().int().min(30).max(86_400).default(600),
});

export type McpConfig = z.infer<typeof McpConfigSchema>;

export function loadMcpConfig(env: NodeJS.ProcessEnv = process.env): McpConfig {
  const r = McpConfigSchema.safeParse(env);
  if (!r.success) {
    // Only variable names and messages, never values.
    throw new Error(
      `invalid QEY MCP configuration: ${r.error.issues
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
    throw new Error("QEY_GAS_KEY_FILE must not be accessible by group/others (chmod 600)");
  }
  const key = readFileSync(path, "utf8").trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) {
    throw new Error("QEY_GAS_KEY_FILE does not contain a 0x-prefixed 32-byte hex private key");
  }
  return key as `0x${string}`;
}

/** Resolves the passphrase from QEY_PASSPHRASE or a mode-600 QEY_PASSPHRASE_FILE. */
export function resolvePassphrase(cfg: McpConfig): string {
  if (cfg.QEY_PASSPHRASE_FILE) {
    const st = statSync(cfg.QEY_PASSPHRASE_FILE);
    if (process.platform !== "win32" && (st.mode & 0o077) !== 0) {
      throw new Error("QEY_PASSPHRASE_FILE must not be accessible by group/others (chmod 600)");
    }
    return readFileSync(cfg.QEY_PASSPHRASE_FILE, "utf8").replace(/\r?\n$/, "");
  }
  if (cfg.QEY_PASSPHRASE) return cfg.QEY_PASSPHRASE;
  throw new Error("set QEY_PASSPHRASE or QEY_PASSPHRASE_FILE");
}
