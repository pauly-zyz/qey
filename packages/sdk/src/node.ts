/**
 * Node.js-only helpers (file system). Import from "@qey/sdk/node".
 */
import { readFile, writeFile } from "node:fs/promises";
import { decryptKeyFile, keyFileInfo, parseKeyFile, type KeyFileV1 } from "./keyfile.js";
import { LeafStateManager, type StateManagerOptions } from "./state/manager.js";
import { FileStateBackend } from "./state/file.js";
import { keysetKey } from "./state/types.js";
import type { Keyset } from "./crypto/keyset.js";

export { FileStateBackend } from "./state/file.js";

export async function readKeyFile(path: string): Promise<KeyFileV1> {
  return parseKeyFile(JSON.parse(await readFile(path, "utf8")));
}

export async function writeKeyFile(path: string, file: KeyFileV1): Promise<void> {
  await writeFile(path, JSON.stringify(file, null, 2) + "\n", { mode: 0o600, flag: "wx" });
}

/**
 * Opens a key file for use: decrypts it and opens (and locks) its anti-reuse state file next to
 * it (`<keyfile>.state.json`). Close the returned state when done.
 */
export async function openKeyFile(
  path: string,
  passphrase: string,
  opts: Omit<StateManagerOptions, "keysetKey" | "size"> & { statePath?: string } = {},
): Promise<{ keyset: Keyset; state: LeafStateManager; file: KeyFileV1 }> {
  const file = await readKeyFile(path);
  const info = keyFileInfo(file);
  const state = await LeafStateManager.open(
    new FileStateBackend(opts.statePath ?? `${path}.state.json`),
    {
      ...opts,
      keysetKey: keysetKey(info.chainId, info.vault, info.keysetId),
      size: 2 ** info.height,
    },
  );
  try {
    const keyset = await decryptKeyFile(file, passphrase);
    return { keyset, state, file };
  } catch (e) {
    await state.close();
    throw e;
  }
}
