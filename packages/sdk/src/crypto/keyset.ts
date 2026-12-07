import type { Address, Hex } from "viem";
import { bytesToHex, hexToBytes, randomBytes } from "./bytes.js";
import { MerkleTree, assertHeight } from "./merkle.js";
import { wotsPublicKey, wotsSign } from "./wots.js";

/** Public description of a keyset, as registered on-chain. */
export interface KeysetPublic {
  chainId: bigint;
  vault: Address;
  keysetId: bigint;
  height: number;
  root: Hex;
}

export interface SignedLeaf {
  leafIndex: number;
  signature: Hex;
  proof: Hex[];
}

export interface GenerateKeysetParams {
  chainId: bigint;
  vault: Address;
  keysetId: bigint;
  height: number;
  /** 32-byte secret seed. Random if omitted. */
  seed?: Uint8Array;
}

/**
 * An in-memory WOTS+ keyset: a secret 32-byte seed plus the Merkle tree of its leaf public keys.
 * This class does NOT track which leaves were used; the SDK state manager does that.
 */
export class Keyset {
  readonly info: KeysetPublic;
  readonly tree: MerkleTree;
  readonly #seed: Uint8Array;
  readonly #leafPks: Uint8Array[];

  private constructor(seed: Uint8Array, info: KeysetPublic, leafPks: Uint8Array[]) {
    this.#seed = seed;
    this.#leafPks = leafPks;
    this.tree = new MerkleTree(leafPks);
    this.info = { ...info, root: bytesToHex(this.tree.root) };
  }

  static generate(params: GenerateKeysetParams): Keyset {
    assertHeight(params.height);
    const seed = params.seed ? params.seed.slice() : randomBytes(32);
    if (seed.length !== 32) throw new Error("seed must be 32 bytes");
    const pks: Uint8Array[] = [];
    for (let i = 0; i < 2 ** params.height; i++) {
      pks.push(
        wotsPublicKey(seed, {
          chainId: params.chainId,
          vault: params.vault,
          keysetId: params.keysetId,
          leafIndex: i,
        }),
      );
    }
    const info = {
      chainId: params.chainId,
      vault: params.vault,
      keysetId: params.keysetId,
      height: params.height,
      root: "0x" as Hex,
    };
    return new Keyset(seed, info, pks);
  }

  /**
   * Restores a keyset from its seed. Cached leaf public keys skip recomputation; the result is
   * always checked against `info.root`.
   */
  static restore(info: KeysetPublic, seed: Uint8Array, leafPublicKeys?: Hex[]): Keyset {
    assertHeight(info.height);
    const ks = leafPublicKeys
      ? new Keyset(seed.slice(), info, leafPublicKeys.map(hexToBytes))
      : Keyset.generate({ ...info, seed });
    if (ks.info.root.toLowerCase() !== info.root.toLowerCase()) {
      throw new Error("keyset root mismatch");
    }
    if (ks.#leafPks.length !== 2 ** info.height) throw new Error("leaf count mismatch");
    return ks;
  }

  get size(): number {
    return 2 ** this.info.height;
  }

  /** Copy of the secret seed, for encrypted export only. */
  exportSeed(): Uint8Array {
    return this.#seed.slice();
  }

  /** Public leaf keys (safe to cache unencrypted; they reveal nothing about unused leaves). */
  leafPublicKeys(): Hex[] {
    return this.#leafPks.map(bytesToHex);
  }

  /** Signs `digest` with `leafIndex`. Callers MUST reserve the leaf first and never reuse it. */
  signDigest(leafIndex: number, digest: Hex): SignedLeaf {
    if (!Number.isInteger(leafIndex) || leafIndex < 0 || leafIndex >= this.size) {
      throw new Error("leaf index out of range");
    }
    const sig = wotsSign(
      this.#seed,
      {
        chainId: this.info.chainId,
        vault: this.info.vault,
        keysetId: this.info.keysetId,
        leafIndex,
      },
      hexToBytes(digest),
    );
    return {
      leafIndex,
      signature: bytesToHex(sig),
      proof: this.tree.proof(leafIndex).map(bytesToHex),
    };
  }
}
