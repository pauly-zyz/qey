import { keccak } from "./bytes.js";

const utf8 = (s: string) => new TextEncoder().encode(s);

/** WOTS+ parameters. Must match packages/contracts/src/crypto/WOTS.sol. */
export const WOTS_N = 32;
export const WOTS_W = 16;
export const WOTS_LEN1 = 64;
export const WOTS_LEN2 = 3;
export const WOTS_LEN = 67;
export const WOTS_SIG_BYTES = WOTS_LEN * WOTS_N; // 2144
export const WOTS_CHAIN_MAX = WOTS_W - 1; // 15

/** Protocol constant fixed by the deployed mainnet contracts (it predates the QKEY rename): never change. */
export const LEAF_TAG = keccak(utf8("QEY.WOTS.LEAF.v1"));
/** Off-chain only: PRF tag for secret-key derivation. Fixed: changing it changes every existing key. */
export const SK_TAG = keccak(utf8("QEY.WOTS.SK.v1"));
export const DOMAIN_CHAIN = 0x01;
export const DOMAIN_PK = 0x02;

export const MERKLE_LEAF_PREFIX = 0x00;
export const MERKLE_NODE_PREFIX = 0x01;
export const MIN_HEIGHT = 4;
export const MAX_HEIGHT = 10;
