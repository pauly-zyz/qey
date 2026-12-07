import { describe, expect, it } from "vitest";
import { hashTypedData, keccak256, toHex, type Address } from "viem";
import {
  Keyset,
  OpType,
  bytesToHex,
  computeRoot,
  digestDigits,
  hexToBytes,
  operationDigest,
  verifyProof,
  wotsRecoverPublicKey,
  type Operation,
} from "../src/index.js";

const vault = "0x1111111111111111111111111111111111111111" as Address;
const seed = hexToBytes("0x" + "ab".repeat(32));

function op(leafIndex: number): Operation {
  return {
    opType: OpType.AgentCall,
    keysetId: 2n,
    leafIndex: BigInt(leafIndex),
    target: "0x2222222222222222222222222222222222222222",
    value: 10n ** 18n,
    data: "0x",
    maxRelayerFee: 10n ** 15n,
    deadline: 1_900_000_000n,
  };
}

describe("WOTS+ digits", () => {
  it("checksum of all-zero digest is 960", () => {
    const d = digestDigits(new Uint8Array(32));
    expect(d.slice(0, 64).every((x) => x === 0)).toBe(true);
    expect(d.slice(64)).toEqual([3, 12, 0]); // 960 = 0x3c0
  });
  it("checksum of all-0xff digest is 0", () => {
    const d = digestDigits(new Uint8Array(32).fill(0xff));
    expect(d.slice(64)).toEqual([0, 0, 0]);
  });
});

describe("Keyset sign/verify", () => {
  const ks = Keyset.generate({ chainId: 99801n, vault, keysetId: 2n, height: 4, seed });

  it("is deterministic for a seed", () => {
    const again = Keyset.generate({ chainId: 99801n, vault, keysetId: 2n, height: 4, seed });
    expect(again.info.root).toBe(ks.info.root);
  });

  it("binds the root to chainId, vault and keysetId", () => {
    const other = [
      Keyset.generate({ chainId: 99901n, vault, keysetId: 2n, height: 4, seed }),
      Keyset.generate({
        chainId: 99801n,
        vault: `0x${"33".repeat(20)}`,
        keysetId: 2n,
        height: 4,
        seed,
      }),
      Keyset.generate({ chainId: 99801n, vault, keysetId: 3n, height: 4, seed }),
    ];
    for (const o of other) expect(o.info.root).not.toBe(ks.info.root);
  });

  it("verifies a valid signature and rejects tampering", () => {
    const o = op(5);
    const digest = operationDigest(o, 99801n, vault);
    const s = ks.signDigest(5, digest);
    const ctx = { chainId: 99801n, vault, keysetId: 2n, leafIndex: 5 };
    const pk = wotsRecoverPublicKey(ctx, hexToBytes(digest), hexToBytes(s.signature));
    const proof = s.proof.map(hexToBytes);
    expect(verifyProof(pk, 5, proof, hexToBytes(ks.info.root))).toBe(true);

    // Wrong message
    const d2 = operationDigest({ ...o, value: o.value + 1n }, 99801n, vault);
    const pk2 = wotsRecoverPublicKey(ctx, hexToBytes(d2), hexToBytes(s.signature));
    expect(verifyProof(pk2, 5, proof, hexToBytes(ks.info.root))).toBe(false);

    // Wrong leaf index
    const pk3 = wotsRecoverPublicKey(
      { ...ctx, leafIndex: 6 },
      hexToBytes(digest),
      hexToBytes(s.signature),
    );
    expect(verifyProof(pk3, 6, proof, hexToBytes(ks.info.root))).toBe(false);

    // Flipped signature bit
    const bad = hexToBytes(s.signature);
    bad[100]! ^= 1;
    const pk4 = wotsRecoverPublicKey(ctx, hexToBytes(digest), bad);
    expect(verifyProof(pk4, 5, proof, hexToBytes(ks.info.root))).toBe(false);
  });

  it("restores from seed with cached leaf keys", () => {
    const r = Keyset.restore(ks.info, ks.exportSeed(), ks.leafPublicKeys());
    expect(r.info.root).toBe(ks.info.root);
    expect(() => Keyset.restore({ ...ks.info, root: toHex(1, { size: 32 }) }, seed)).toThrow();
  });

  it("computeRoot rejects out-of-range index", () => {
    expect(() =>
      computeRoot(new Uint8Array(32), 16, new Array(4).fill(new Uint8Array(32))),
    ).toThrow();
  });

  it("rejects unsupported heights", () => {
    expect(() => Keyset.generate({ chainId: 1n, vault, keysetId: 1n, height: 3 })).toThrow();
    expect(() => Keyset.generate({ chainId: 1n, vault, keysetId: 1n, height: 11 })).toThrow();
  });
});

describe("operation digest", () => {
  it("matches a manual EIP-712 computation", () => {
    const o = op(1);
    const viaViem = hashTypedData({
      domain: { name: "QEY Agent Vault", version: "1", chainId: 1n, verifyingContract: vault },
      types: {
        Operation: [
          { name: "opType", type: "uint8" },
          { name: "keysetId", type: "uint256" },
          { name: "leafIndex", type: "uint256" },
          { name: "target", type: "address" },
          { name: "value", type: "uint256" },
          { name: "data", type: "bytes" },
          { name: "maxRelayerFee", type: "uint256" },
          { name: "deadline", type: "uint256" },
        ],
      },
      primaryType: "Operation",
      message: o,
    });
    expect(operationDigest(o, 1n, vault)).toBe(viaViem);
    expect(keccak256("0x")).toBe(bytesToHex(hexToBytes(keccak256("0x"))));
  });
});
