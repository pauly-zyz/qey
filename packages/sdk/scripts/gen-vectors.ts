/**
 * Generates cross-implementation test vectors for the Solidity verifier.
 * Output: packages/contracts/test/fixtures/wots_vectors.json
 * Run: pnpm --filter @qey/sdk gen:vectors
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { keccak256, toHex, type Address, type Hex } from "viem";
import {
  Keyset,
  bytesToHex,
  hexToBytes,
  leafTweak,
  operationDigest,
  type Operation,
} from "../src/index.js";

// Deterministic PRNG (xorshift-style over keccak) so the fixture is reproducible.
let state = keccak256(toHex("qey-vectors-v1"));
function rand(): Hex {
  state = keccak256(state);
  return state;
}
const randInt = (max: number) => Number(BigInt(rand()) % BigInt(max));
const randAddr = (): Address => `0x${rand().slice(26)}` as Address;

interface Vector {
  name: string;
  valid: boolean;
  chainId: string;
  vault: Address;
  keysetId: string;
  height: number;
  root: Hex;
  leafIndex: number;
  opType: number;
  target: Address;
  value: string;
  data: Hex;
  maxRelayerFee: string;
  deadline: string;
  leafTweak: Hex;
  digest: Hex;
  signature: Hex;
  proof: Hex[];
}

const vectors: Vector[] = [];
const keysets = new Map<string, Keyset>();
const heights = [4, 4, 4, 5, 5, 6, 7, 8, 10];
const chainIds = [99801n, 99901n, 31337n, 1n];
const opTypes = [1, 1, 1, 16, 17, 18, 19, 20, 21, 22, 23];

for (let k = 0; k < heights.length; k++) {
  const height = heights[k]!;
  const chainId = chainIds[k % chainIds.length]!;
  const vault = randAddr();
  const keysetId = BigInt(1 + randInt(5));
  const ks = Keyset.generate({ chainId, vault, keysetId, height, seed: hexToBytes(rand()) });
  keysets.set(ks.info.root, ks);
  const perKeyset = height === 10 ? 4 : 6;
  for (let v = 0; v < perKeyset; v++) {
    const leafIndex = v === 0 ? 0 : v === 1 ? ks.size - 1 : randInt(ks.size);
    const dataLen = randInt(200);
    const data = (
      dataLen === 0
        ? "0x"
        : `0x${Array.from({ length: Math.ceil(dataLen / 32) }, rand)
            .map((h) => h.slice(2))
            .join("")
            .slice(0, dataLen * 2)}`
    ) as Hex;
    const op: Operation = {
      opType: opTypes[randInt(opTypes.length)]!,
      keysetId,
      leafIndex: BigInt(leafIndex),
      target: randAddr(),
      value: BigInt(rand()) >> BigInt(randInt(256)),
      data,
      maxRelayerFee: BigInt(randInt(1_000_000)) * 10n ** 9n,
      deadline: BigInt(1_800_000_000 + randInt(100_000_000)),
    };
    const digest = operationDigest(op, chainId, vault);
    const s = ks.signDigest(leafIndex, digest);
    vectors.push({
      name: `h${height}-k${k}-v${v}`,
      valid: true,
      chainId: chainId.toString(),
      vault,
      keysetId: keysetId.toString(),
      height,
      root: ks.info.root,
      leafIndex,
      opType: op.opType,
      target: op.target,
      value: op.value.toString(),
      data: op.data,
      maxRelayerFee: op.maxRelayerFee.toString(),
      deadline: op.deadline.toString(),
      leafTweak: bytesToHex(leafTweak({ chainId, vault, keysetId, leafIndex })),
      digest,
      signature: s.signature,
      proof: s.proof,
    });
  }
}

// Negative vectors: each derived from a valid one with exactly one field tampered.
const valid = vectors.slice();
const tamper: Array<[string, (v: Vector) => Vector]> = [
  [
    "sig-bit",
    (v) => {
      const b = hexToBytes(v.signature);
      b[randInt(b.length)]! ^= 1 << randInt(8);
      return { ...v, signature: bytesToHex(b) };
    },
  ],
  ["value", (v) => ({ ...v, value: (BigInt(v.value) + 1n).toString() })],
  ["target", (v) => ({ ...v, target: randAddr() })],
  ["fee", (v) => ({ ...v, maxRelayerFee: (BigInt(v.maxRelayerFee) + 1n).toString() })],
  ["deadline", (v) => ({ ...v, deadline: (BigInt(v.deadline) + 1n).toString() })],
  ["optype", (v) => ({ ...v, opType: v.opType === 1 ? 23 : 1 })],
  ["data", (v) => ({ ...v, data: (v.data === "0x" ? "0x00" : `${v.data}00`) as Hex })],
  ["chain", (v) => ({ ...v, chainId: (BigInt(v.chainId) + 1n).toString() })],
  ["vault", (v) => ({ ...v, vault: randAddr() })],
  ["keyset", (v) => ({ ...v, keysetId: (BigInt(v.keysetId) + 1n).toString() })],
  [
    "proof",
    (v) => {
      const p = v.proof.slice();
      p[randInt(p.length)] = rand();
      return { ...v, proof: p };
    },
  ],
  ["root", (v) => ({ ...v, root: rand() })],
];
for (let i = 0; i < tamper.length * 2; i++) {
  const [label, fn] = tamper[i % tamper.length]!;
  const base = valid[randInt(valid.length)]!;
  const t = fn(base);
  vectors.push({ ...t, name: `neg-${label}-${i}`, valid: false });
}

// One file per vector keeps Foundry's memory use low when parsing.
const outDir = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../contracts/test/fixtures/wots",
);
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
vectors.forEach((v, i) => writeFileSync(`${outDir}/${i}.json`, JSON.stringify(v, null, 1) + "\n"));
writeFileSync(
  `${outDir}/index.json`,
  JSON.stringify({ version: 1, count: vectors.length, valid: valid.length }) + "\n",
);
console.log(`wrote ${vectors.length} vectors (${valid.length} valid) to ${outDir}`);
