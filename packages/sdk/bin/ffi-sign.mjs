#!/usr/bin/env node
// FFI helper for Foundry cross-tests (packages/contracts/test/FfiCross.t.sol).
// Usage: ffi-sign.mjs <chainId> <vault> <keysetId> <height> <seedHex> <leafIndex> <digestHex>
// Prints abi.encode(bytes signature, bytes32[] proof, bytes32 root) as hex.
import { encodeAbiParameters } from "viem";
import { Keyset, hexToBytes } from "../dist/index.js";

const [chainId, vault, keysetId, height, seed, leafIndex, digest] = process.argv.slice(2);
const ks = Keyset.generate({
  chainId: BigInt(chainId),
  vault,
  keysetId: BigInt(keysetId),
  height: Number(height),
  seed: hexToBytes(seed),
});
const s = ks.signDigest(Number(leafIndex), digest);
process.stdout.write(
  encodeAbiParameters(
    [{ type: "bytes" }, { type: "bytes32[]" }, { type: "bytes32" }],
    [s.signature, s.proof, ks.info.root],
  ),
);
