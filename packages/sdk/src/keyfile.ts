import { scryptAsync } from "@noble/hashes/scrypt.js";
import { getAddress, type Address, type Hex } from "viem";
import { bytesToHex, hexToBytes, randomBytes } from "./crypto/bytes.js";
import { Keyset, type KeysetPublic } from "./crypto/keyset.js";

/** Which role a keyset plays in its vault. */
export type KeysetKind = "agent" | "owner";

/** Default scrypt cost (2^17, r=8, p=1): ~0.3-1 s on a laptop, 128 MiB memory. */
export const DEFAULT_SCRYPT_N = 1 << 17;
/** Lowest accepted scrypt cost when decrypting/encrypting (2^14, for tests and low-end devices). */
export const MIN_SCRYPT_N = 1 << 14;
export const MIN_PASSPHRASE_LENGTH = 12;

/** Encrypted key file (JSON). Everything except `crypto.ciphertext` is public metadata. */
export interface KeyFileV1 {
  format: "qkey-keyset";
  version: 1;
  kind: KeysetKind;
  chainId: string;
  vault: Address;
  keysetId: string;
  height: number;
  root: Hex;
  createdAt: string;
  /** Public leaf keys (cache; verified against `root` on load). */
  leafPublicKeys?: Hex[];
  crypto: {
    kdf: "scrypt";
    kdfparams: { N: number; r: number; p: number; dklen: 32; salt: Hex };
    cipher: "aes-256-gcm";
    iv: Hex;
    /** AES-GCM ciphertext of the 32-byte seed with the 16-byte tag appended. */
    ciphertext: Hex;
  };
}

export interface EncryptOptions {
  scryptN?: number;
  includeLeafPublicKeys?: boolean;
  /** Allow passphrases shorter than MIN_PASSPHRASE_LENGTH (tests only). */
  allowWeakPassphrase?: boolean;
}

/** Copies into a fresh ArrayBuffer-backed view (WebCrypto BufferSource typing). */
const ab = (u: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(u);

/**
 * Header bound to the ciphertext as AES-GCM additional data, so the public metadata (vault,
 * keyset id, root, ...) cannot be swapped without detection.
 */
function aad(f: Omit<KeyFileV1, "crypto" | "leafPublicKeys" | "createdAt">): Uint8Array {
  const header = [
    f.format,
    f.version,
    f.kind,
    f.chainId,
    f.vault.toLowerCase(),
    f.keysetId,
    f.height,
    f.root.toLowerCase(),
  ];
  return new TextEncoder().encode(JSON.stringify(header));
}

async function deriveKey(
  passphrase: string,
  salt: Uint8Array,
  N: number,
  r: number,
  p: number,
): Promise<CryptoKey> {
  if (!Number.isInteger(N) || N < MIN_SCRYPT_N || (N & (N - 1)) !== 0) {
    throw new Error(`scrypt N must be a power of two >= ${MIN_SCRYPT_N}`);
  }
  const raw = await scryptAsync(new TextEncoder().encode(passphrase.normalize("NFKC")), salt, {
    N,
    r,
    p,
    dkLen: 32,
    maxmem: 2 ** 31,
  });
  try {
    return await globalThis.crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
      "encrypt",
      "decrypt",
    ]);
  } finally {
    raw.fill(0);
  }
}

/** Encrypts a keyset into a key file. */
export async function encryptKeyset(
  keyset: Keyset,
  kind: KeysetKind,
  passphrase: string,
  opts: EncryptOptions = {},
): Promise<KeyFileV1> {
  if (!opts.allowWeakPassphrase && passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(`passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters`);
  }
  const N = opts.scryptN ?? DEFAULT_SCRYPT_N;
  const salt = randomBytes(32);
  const iv = randomBytes(12);
  const info = keyset.info;
  const header = {
    format: "qkey-keyset" as const,
    version: 1 as const,
    kind,
    chainId: info.chainId.toString(),
    vault: getAddress(info.vault),
    keysetId: info.keysetId.toString(),
    height: info.height,
    root: info.root,
  };
  const key = await deriveKey(passphrase, salt, N, 8, 1);
  const seed = keyset.exportSeed();
  let ct: ArrayBuffer;
  try {
    ct = await globalThis.crypto.subtle.encrypt(
      { name: "AES-GCM", iv: ab(iv), additionalData: ab(aad(header)), tagLength: 128 },
      key,
      ab(seed),
    );
  } finally {
    seed.fill(0);
  }
  return {
    ...header,
    createdAt: new Date().toISOString(),
    ...(opts.includeLeafPublicKeys === false ? {} : { leafPublicKeys: keyset.leafPublicKeys() }),
    crypto: {
      kdf: "scrypt",
      kdfparams: { N, r: 8, p: 1, dklen: 32, salt: bytesToHex(salt) },
      cipher: "aes-256-gcm",
      iv: bytesToHex(iv),
      ciphertext: bytesToHex(new Uint8Array(ct)),
    },
  };
}

/** Validates the structure of a parsed key file. Throws on anything unexpected. */
export function parseKeyFile(json: unknown): KeyFileV1 {
  const f = json as KeyFileV1;
  if (!f || f.format !== "qkey-keyset" || f.version !== 1)
    throw new Error("not a QKEY key file (v1)");
  if (f.kind !== "agent" && f.kind !== "owner") throw new Error("invalid key file kind");
  if (!/^\d+$/.test(f.chainId) || !/^\d+$/.test(f.keysetId)) throw new Error("invalid ids");
  getAddress(f.vault);
  if (!/^0x[0-9a-fA-F]{64}$/.test(f.root)) throw new Error("invalid root");
  const c = f.crypto;
  if (!c || c.kdf !== "scrypt" || c.cipher !== "aes-256-gcm") throw new Error("unsupported crypto");
  if (c.kdfparams.r !== 8 || c.kdfparams.p !== 1 || c.kdfparams.dklen !== 32) {
    throw new Error("unsupported scrypt parameters");
  }
  return f;
}

/** Public metadata of a key file (no secrets). */
export function keyFileInfo(f: KeyFileV1): KeysetPublic & { kind: KeysetKind } {
  return {
    kind: f.kind,
    chainId: BigInt(f.chainId),
    vault: getAddress(f.vault),
    keysetId: BigInt(f.keysetId),
    height: f.height,
    root: f.root,
  };
}

/** Decrypts a key file and restores the keyset (root is re-verified). */
export async function decryptKeyFile(
  file: KeyFileV1 | unknown,
  passphrase: string,
): Promise<Keyset> {
  const f = parseKeyFile(file);
  const { N, r, p, salt } = f.crypto.kdfparams;
  const key = await deriveKey(passphrase, hexToBytes(salt), N, r, p);
  let seed: Uint8Array;
  try {
    seed = new Uint8Array(
      await globalThis.crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: ab(hexToBytes(f.crypto.iv)),
          additionalData: ab(aad(f)),
          tagLength: 128,
        },
        key,
        ab(hexToBytes(f.crypto.ciphertext)),
      ),
    );
  } catch {
    throw new Error("wrong passphrase or corrupted key file");
  }
  try {
    return Keyset.restore(keyFileInfo(f), seed, f.leafPublicKeys);
  } finally {
    seed.fill(0);
  }
}

/** Generates a new keyset (convenience wrapper). */
export function generateKeyset(params: {
  chainId: bigint;
  vault: Address;
  keysetId: bigint;
  height: number;
}): Keyset {
  return Keyset.generate(params);
}
