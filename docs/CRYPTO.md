# QKEY cryptography specification (v1)

This document is normative. `packages/contracts/src/crypto/*.sol`,
`packages/contracts/src/libraries/OperationLib.sol` and `packages/sdk/src/crypto/*.ts` implement it
and are cross-tested against each other (see "Test evidence").

## 1. Primitives and parameters

| Symbol   | Value     | Notes                                                    |
| -------- | --------- | -------------------------------------------------------- |
| `H`      | keccak256 | Native EVM opcode (cheap on-chain); no length extension. |
| `n`      | 32 bytes  | Hash output length.                                      |
| `w`      | 16        | Winternitz parameter (`log2 w = 4`).                     |
| `len1`   | 64        | `ceil(8n / log2 w)` message digits.                      |
| `len2`   | 3         | `floor(log2(len1 (w-1)) / log2 w) + 1` checksum digits.  |
| `len`    | 67        | Number of hash chains; signature = 67 x 32 = 2144 bytes. |
| `height` | 4..10     | Keyset of 2^height one-time leaves (16..1024).           |

All integers are big-endian. `abi.encode` means standard Solidity ABI encoding (32-byte words).

## 2. Per-leaf tweak (domain separation)

```
LEAF_TAG  = keccak256("QKEY.WOTS.LEAF.v1")
leafTweak = keccak256(abi.encode(LEAF_TAG, chainId, vault, keysetId, leafIndex))
```

Every hash evaluation of a leaf is keyed by `leafTweak`, so a value computed for one
(chain, vault, keyset, leaf) is useless for any other. This is the "public seed + address" role of
SPHINCS+-style tweakable hashing, and it prevents multi-target attacks across all leaves, keysets
and vaults ever created.

## 3. Tweakable hash for chain steps

```
F(tweak, i, j, x) = keccak256(tweak || adrs(i, j) || x)            // 96-byte input
adrs(i, j)        = bytes32( 0x01 << 248 | i << 8 | j )            // domain byte 0x01
```

`i` is the chain index (0..66), `j` the step position (0..14) being taken from value `j` to `j+1`.

## 4. Secret keys (off-chain only)

```
SK_TAG = keccak256("QKEY.WOTS.SK.v1")
sk[leaf][i] = keccak256(abi.encode(SK_TAG, seed, keysetId, leafIndex, i))
```

`seed` is 32 bytes from a CSPRNG (WebCrypto `getRandomValues`), unique per keyset. keccak256 with a
secret 32-byte prefix is used as a PRF.

## 5. Chains, public key, signature

```
chain(x, i, start, steps): for j in start .. start+steps-1: x = F(tweak, i, j, x)
pk_i      = chain(sk_i, i, 0, 15)
leafPk    = keccak256(tweak || bytes32(0x02 << 248) || pk_0 || ... || pk_66)   // domain byte 0x02
```

Message digits from a 32-byte digest `m`:

```
d_0..d_63  = nibbles of m, most significant first
csum       = sum_{i<64} (15 - d_i)                 // 0..960, fits 12 bits
d_64..d_66 = (csum >> 8) & 15, (csum >> 4) & 15, csum & 15
```

Sign: `sig_i = chain(sk_i, i, 0, d_i)`. Verify: `pk_i' = chain(sig_i, i, d_i, 15 - d_i)`, compress to
`leafPk'`, then authenticate it with the Merkle proof. The checksum makes any forgery on a different
message require inverting at least one chain step.

## 6. Merkle tree

Positional binary tree of height `h` (4..10) over `leafPk` values:

```
leafNode = keccak256(0x00 || leafPk)
node     = keccak256(0x01 || left || right)
```

Distinct one-byte prefixes prevent interpreting an internal node as a leaf (second-preimage
protection, RFC 6962 style). The path direction comes from the bits of `leafIndex` (LSB first).
Verifiers require `proof.length == height` and `leafIndex < 2^height`.

## 7. Operation digest (EIP-712)

```
EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)
  name = "QKEY Agent Vault", version = "1", chainId = block.chainid, verifyingContract = vault

Operation(uint8 opType,uint256 keysetId,uint256 leafIndex,address target,uint256 value,
          bytes data,uint256 maxRelayerFee,uint256 deadline)

digest = keccak256(0x1901 || domainSeparator || hashStruct(Operation))
```

`bytes data` is encoded as `keccak256(data)` per EIP-712. The digest is the 32-byte message signed by
one WOTS+ leaf. `chainId` and `vault` are bound twice: in the EIP-712 domain and in `leafTweak`.

`opType` values: 1 = AgentCall; 16 = OwnerRefill, 17 = OwnerRevoke, 18 = OwnerSetPolicy,
19 = OwnerWithdraw, 20 = OwnerUnfreeze, 21 = OwnerRotateOwnerKeyset, 22 = OwnerSetGuardian,
23 = OwnerCall.

## 8. Security level

- Classical: forging requires a second preimage / preimage on keccak256 chain steps
  (~2^256 work, reduced by tweak-based multi-target protection to no meaningful advantage).
- Quantum: Grover gives a square-root speed-up on preimage search, so roughly 2^128 quantum work per
  target. No known quantum algorithm breaks hash-based signatures the way Shor's algorithm breaks ECDSA.
- WOTS+ is a **one-time** scheme: signing two different digests with the same leaf leaks enough chain
  values to forge other signatures. One-time use is enforced on-chain (bitmap) and off-chain (SDK
  reserves and permanently burns a leaf before signing).

## 9. Test evidence

- `packages/sdk/scripts/gen-vectors.ts` produces 76 vectors (52 valid across heights 4, 5, 6, 7, 8, 10
  and chain IDs 46630, 4663, 31337, 1; 24 single-field tampered negatives) in
  `packages/contracts/test/fixtures/wots/`. `CrossVectors.t.sol` checks digest and leafTweak
  bit-for-bit and verifies every signature on-chain.
- `FfiCross.t.sol` fuzzes random operations in Solidity, signs them with the TypeScript SDK via FFI,
  verifies on-chain and checks tampered variants are rejected.
- `Wots.t.sol` fuzzes a Solidity reference signer against the verifier (valid, wrong message, wrong
  leaf, flipped bit, wrong vault) and checks malformed-input reverts.

## 10. Gas (library execution, height 4, solc 0.8.28, optimizer 200 runs)

| Case                          | Gas     |
| ----------------------------- | ------- |
| Best case (digest all `0xff`) | 23,893  |
| Typical single digest         | 81,403  |
| Average of 16 random digests  | 91,919  |
| Worst case (digest all zero)  | 158,083 |

Each additional tree level adds roughly 100 gas. Source: `packages/contracts/snapshots/WotsTest.json`.
Calldata for one operation adds 2144 signature bytes plus 32 bytes per proof level.
