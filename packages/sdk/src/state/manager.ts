import { bytesToHex, hexToBytes } from "../crypto/bytes.js";
import { KeysetExhaustedError, type PersistedState, type StateBackend } from "./types.js";

export interface StateManagerOptions {
  keysetKey: string;
  size: number;
  /** Fraction of leaves left below which `onLowKeys` fires (default 0.2). */
  lowKeysThreshold?: number;
  onLowKeys?: (remaining: number, size: number) => void;
}

/**
 * Anti-reuse leaf state. The invariant it protects: a leaf index is returned by `reserve()` at
 * most once, ever, and only after it has been durably recorded as burned. Leaves are never
 * un-burned, even if signing or submission fails afterwards.
 */
export class LeafStateManager {
  #bits: Uint8Array;
  #queue: Promise<unknown> = Promise.resolve();
  #closed = false;

  private constructor(
    private readonly backend: StateBackend,
    private readonly opts: StateManagerOptions,
    bits: Uint8Array,
  ) {
    this.#bits = bits;
  }

  /** Opens (and locks) the state. Creates it on first use. */
  static async open(backend: StateBackend, opts: StateManagerOptions): Promise<LeafStateManager> {
    if (!Number.isInteger(opts.size) || opts.size <= 0 || opts.size % 8 !== 0)
      throw new Error("invalid size");
    await backend.open();
    try {
      const existing = await backend.read();
      let bits: Uint8Array;
      if (existing) {
        if (existing.version !== 1) throw new Error("unsupported state version");
        if (existing.keysetKey !== opts.keysetKey) {
          throw new Error(`state belongs to ${existing.keysetKey}, not ${opts.keysetKey}`);
        }
        if (existing.size !== opts.size) throw new Error("state size mismatch");
        bits = hexToBytes(existing.burned);
        if (bits.length !== opts.size / 8) throw new Error("corrupted state bitmap");
      } else {
        bits = new Uint8Array(opts.size / 8);
        await backend.write(serialize(opts, bits));
      }
      return new LeafStateManager(backend, opts, bits);
    } catch (e) {
      await backend.close();
      throw e;
    }
  }

  get size(): number {
    return this.opts.size;
  }

  isBurned(i: number): boolean {
    return ((this.#bits[i >> 3]! >> (i & 7)) & 1) === 1;
  }

  remaining(): number {
    let used = 0;
    for (const b of this.#bits) used += popcount(b);
    return this.opts.size - used;
  }

  /**
   * Atomically picks the lowest unburned leaf, persists it as burned and returns it.
   * Only call the signer AFTER this resolves.
   */
  reserve(): Promise<number> {
    return this.#serialized(async () => {
      const i = this.#firstFree();
      if (i < 0) throw new KeysetExhaustedError();
      const next = this.#bits.slice();
      next[i >> 3]! |= 1 << (i & 7);
      await this.backend.write(serialize(this.opts, next));
      this.#bits = next;
      this.#checkLow();
      return i;
    });
  }

  /** Marks leaves as burned (e.g. seen as used on-chain). */
  markBurned(indices: number[]): Promise<void> {
    return this.#serialized(async () => {
      const next = this.#bits.slice();
      let changed = false;
      for (const i of indices) {
        if (!Number.isInteger(i) || i < 0 || i >= this.opts.size)
          throw new Error("leaf out of range");
        if (((next[i >> 3]! >> (i & 7)) & 1) === 0) {
          next[i >> 3]! |= 1 << (i & 7);
          changed = true;
        }
      }
      if (changed) {
        await this.backend.write(serialize(this.opts, next));
        this.#bits = next;
        this.#checkLow();
      }
    });
  }

  /** Merges the vault's on-chain used bitmap words (256 leaves per word). */
  syncFromChain(words: bigint[]): Promise<void> {
    const used: number[] = [];
    words.forEach((w, wi) => {
      for (let b = 0; b < 256 && wi * 256 + b < this.opts.size; b++) {
        if ((w >> BigInt(b)) & 1n) used.push(wi * 256 + b);
      }
    });
    return this.markBurned(used);
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    await this.#queue.catch(() => undefined);
    await this.backend.close();
  }

  #firstFree(): number {
    for (let byte = 0; byte < this.#bits.length; byte++) {
      const v = this.#bits[byte]!;
      if (v !== 0xff) {
        for (let bit = 0; bit < 8; bit++) if (((v >> bit) & 1) === 0) return byte * 8 + bit;
      }
    }
    return -1;
  }

  #checkLow(): void {
    const left = this.remaining();
    const threshold = this.opts.lowKeysThreshold ?? 0.2;
    if (left < this.opts.size * threshold) this.opts.onLowKeys?.(left, this.opts.size);
  }

  #serialized<T>(fn: () => Promise<T>): Promise<T> {
    if (this.#closed) return Promise.reject(new Error("state manager closed"));
    const run = this.#queue.then(fn, fn);
    this.#queue = run.catch(() => undefined);
    return run;
  }
}

function serialize(opts: StateManagerOptions, bits: Uint8Array): PersistedState {
  return {
    version: 1,
    keysetKey: opts.keysetKey,
    size: opts.size,
    burned: bytesToHex(bits),
    updatedAt: new Date().toISOString(),
  };
}

function popcount(b: number): number {
  let c = 0;
  for (let v = b; v; v &= v - 1) c++;
  return c;
}
