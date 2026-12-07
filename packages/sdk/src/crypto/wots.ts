import {
  DOMAIN_CHAIN,
  DOMAIN_PK,
  LEAF_TAG,
  SK_TAG,
  WOTS_CHAIN_MAX,
  WOTS_LEN,
  WOTS_LEN1,
  WOTS_N,
  WOTS_SIG_BYTES,
} from "./constants.js";
import { addressWord, concatBytes, keccak, u256 } from "./bytes.js";

/** Context every WOTS+ hash of one leaf is bound to. */
export interface LeafContext {
  chainId: bigint;
  vault: string;
  keysetId: bigint;
  leafIndex: number;
}

/** keccak256(abi.encode(LEAF_TAG, chainId, vault, keysetId, leafIndex)). */
export function leafTweak(ctx: LeafContext): Uint8Array {
  return keccak(
    concatBytes(
      LEAF_TAG,
      u256(ctx.chainId),
      addressWord(ctx.vault),
      u256(ctx.keysetId),
      u256(BigInt(ctx.leafIndex)),
    ),
  );
}

/**
 * Splits a 32-byte digest into 67 base-16 digits: 64 message nibbles (most significant first)
 * followed by 3 checksum nibbles of sum(15 - d_i).
 */
export function digestDigits(digest: Uint8Array): number[] {
  if (digest.length !== 32) throw new Error("digest must be 32 bytes");
  const d: number[] = new Array(WOTS_LEN);
  let csum = 0;
  for (let i = 0; i < 32; i++) {
    const b = digest[i]!;
    d[2 * i] = b >> 4;
    d[2 * i + 1] = b & 15;
  }
  for (let i = 0; i < WOTS_LEN1; i++) csum += WOTS_CHAIN_MAX - d[i]!;
  d[64] = (csum >> 8) & 15;
  d[65] = (csum >> 4) & 15;
  d[66] = csum & 15;
  return d;
}

/**
 * Advances a hash chain. Reuses one 96-byte buffer [tweak | address word | x] for speed.
 * Address word: byte 0 = DOMAIN_CHAIN, bytes 30..31 = (chainIndex << 8 | step) big-endian.
 */
function chain(
  buf: Uint8Array,
  chainIndex: number,
  x: Uint8Array,
  start: number,
  steps: number,
): Uint8Array {
  let v = x;
  for (let j = start; j < start + steps; j++) {
    buf[32] = DOMAIN_CHAIN;
    buf.fill(0, 33, 62);
    buf[62] = chainIndex;
    buf[63] = j;
    buf.set(v, 64);
    v = keccak(buf);
  }
  return v;
}

function newChainBuffer(tweak: Uint8Array): Uint8Array {
  const buf = new Uint8Array(96);
  buf.set(tweak, 0);
  return buf;
}

/** Off-chain PRF: sk_i = keccak256(abi.encode(SK_TAG, seed, keysetId, leafIndex, i)). */
export function secretChainKey(
  seed: Uint8Array,
  keysetId: bigint,
  leafIndex: number,
  i: number,
): Uint8Array {
  if (seed.length !== 32) throw new Error("seed must be 32 bytes");
  return keccak(
    concatBytes(SK_TAG, seed, u256(keysetId), u256(BigInt(leafIndex)), u256(BigInt(i))),
  );
}

function compress(tweak: Uint8Array, chainEnds: Uint8Array[]): Uint8Array {
  const buf = new Uint8Array(64 + WOTS_SIG_BYTES);
  buf.set(tweak, 0);
  buf[32] = DOMAIN_PK;
  for (let i = 0; i < WOTS_LEN; i++) buf.set(chainEnds[i]!, 64 + i * WOTS_N);
  return keccak(buf);
}

/** Compressed WOTS+ public key of one leaf. */
export function wotsPublicKey(seed: Uint8Array, ctx: LeafContext): Uint8Array {
  const tweak = leafTweak(ctx);
  const buf = newChainBuffer(tweak);
  const ends: Uint8Array[] = [];
  for (let i = 0; i < WOTS_LEN; i++) {
    ends.push(
      chain(buf, i, secretChainKey(seed, ctx.keysetId, ctx.leafIndex, i), 0, WOTS_CHAIN_MAX),
    );
  }
  return compress(tweak, ends);
}

/** Signs a 32-byte digest with one leaf. NEVER call twice for the same leaf. */
export function wotsSign(seed: Uint8Array, ctx: LeafContext, digest: Uint8Array): Uint8Array {
  const digits = digestDigits(digest);
  const buf = newChainBuffer(leafTweak(ctx));
  const sig = new Uint8Array(WOTS_SIG_BYTES);
  for (let i = 0; i < WOTS_LEN; i++) {
    const sk = secretChainKey(seed, ctx.keysetId, ctx.leafIndex, i);
    sig.set(chain(buf, i, sk, 0, digits[i]!), i * WOTS_N);
  }
  return sig;
}

/** Recovers the compressed public key implied by a signature (mirrors WOTS.recoverPublicKey). */
export function wotsRecoverPublicKey(
  ctx: LeafContext,
  digest: Uint8Array,
  sig: Uint8Array,
): Uint8Array {
  if (sig.length !== WOTS_SIG_BYTES) throw new Error("invalid signature length");
  const digits = digestDigits(digest);
  const tweak = leafTweak(ctx);
  const buf = newChainBuffer(tweak);
  const ends: Uint8Array[] = [];
  for (let i = 0; i < WOTS_LEN; i++) {
    const d = digits[i]!;
    ends.push(chain(buf, i, sig.subarray(i * WOTS_N, (i + 1) * WOTS_N), d, WOTS_CHAIN_MAX - d));
  }
  return compress(tweak, ends);
}
