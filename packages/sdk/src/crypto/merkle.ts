import { MAX_HEIGHT, MERKLE_LEAF_PREFIX, MERKLE_NODE_PREFIX, MIN_HEIGHT } from "./constants.js";
import { equalBytes, keccak } from "./bytes.js";

export function hashLeaf(pk: Uint8Array): Uint8Array {
  const b = new Uint8Array(33);
  b[0] = MERKLE_LEAF_PREFIX;
  b.set(pk, 1);
  return keccak(b);
}

export function hashNode(left: Uint8Array, right: Uint8Array): Uint8Array {
  const b = new Uint8Array(65);
  b[0] = MERKLE_NODE_PREFIX;
  b.set(left, 1);
  b.set(right, 33);
  return keccak(b);
}

export function assertHeight(height: number): void {
  if (!Number.isInteger(height) || height < MIN_HEIGHT || height > MAX_HEIGHT) {
    throw new Error(`keyset height must be an integer in [${MIN_HEIGHT}, ${MAX_HEIGHT}]`);
  }
}

/** Full positional Merkle tree. levels[0] = hashed leaves, levels[height] = [root]. */
export class MerkleTree {
  readonly levels: Uint8Array[][];

  constructor(leafPublicKeys: Uint8Array[]) {
    const n = leafPublicKeys.length;
    if (n === 0 || (n & (n - 1)) !== 0) throw new Error("leaf count must be a power of two");
    let level = leafPublicKeys.map(hashLeaf);
    this.levels = [level];
    while (level.length > 1) {
      const next: Uint8Array[] = [];
      for (let i = 0; i < level.length; i += 2) next.push(hashNode(level[i]!, level[i + 1]!));
      this.levels.push(next);
      level = next;
    }
  }

  get height(): number {
    return this.levels.length - 1;
  }

  get root(): Uint8Array {
    return this.levels[this.height]![0]!;
  }

  proof(leafIndex: number): Uint8Array[] {
    if (!Number.isInteger(leafIndex) || leafIndex < 0 || leafIndex >= this.levels[0]!.length) {
      throw new Error("leaf index out of range");
    }
    const out: Uint8Array[] = [];
    let idx = leafIndex;
    for (let h = 0; h < this.height; h++) {
      out.push(this.levels[h]![idx ^ 1]!);
      idx >>= 1;
    }
    return out;
  }
}

/** Mirrors KeysetMerkle.computeRoot. */
export function computeRoot(pk: Uint8Array, leafIndex: number, proof: Uint8Array[]): Uint8Array {
  if (leafIndex < 0 || leafIndex >= 2 ** proof.length) throw new Error("leaf index out of range");
  let node = hashLeaf(pk);
  let idx = leafIndex;
  for (const sib of proof) {
    node = (idx & 1) === 0 ? hashNode(node, sib) : hashNode(sib, node);
    idx >>= 1;
  }
  return node;
}

export function verifyProof(
  pk: Uint8Array,
  leafIndex: number,
  proof: Uint8Array[],
  root: Uint8Array,
): boolean {
  return equalBytes(computeRoot(pk, leafIndex, proof), root);
}
