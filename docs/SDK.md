# @qey/sdk

`npm install @qey/sdk viem` ([npm](https://www.npmjs.com/package/@qey/sdk)).

TypeScript SDK for QKEY Agent Vaults (viem-based; hashing via `@noble/hashes`; encryption via
WebCrypto). Runs in Node.js >= 22 and modern browsers. File-system helpers live in `@qey/sdk/node`.

## Concepts

- **Keyset**: a 32-byte secret seed that deterministically expands into 2^h WOTS+ one-time keys
  (h = 4..10) under one Merkle root. A keyset is bound to one (chainId, vault, keysetId).
- **Key file**: the seed encrypted with AES-256-GCM under a scrypt-derived key (N = 2^17, r = 8,
  p = 1). Public metadata (vault, keyset id, root, ...) is bound as AES-GCM additional data.
- **State file**: the anti-reuse record of every leaf ever reserved. It must stay next to the key
  file and must never be deleted or rolled back (restoring an old backup of a key file is safe only
  together with a fresh `syncLeaves()` and only for leaves not yet seen on-chain - see
  [RECOVERY.md](RECOVERY.md)).

## Agent quick start (Node.js)

```ts
import { createPublicClient, http, parseEther } from "viem";
import { QkeyClient, RelayerClient, defineQkeyChain } from "@qey/sdk";
import { openKeyFile } from "@qey/sdk/node";

const chain = defineQkeyChain({
  chainId: Number(process.env.ELYSIUM_TESTNET_CHAIN_ID),
  name: "Robinhood Chain Testnet",
  rpcUrl: process.env.ELYSIUM_TESTNET_RPC_URL!,
  testnet: true,
});
const publicClient = createPublicClient({ chain, transport: http() });
const { keyset, state } = await openKeyFile(
  process.env.QKEY_KEY_FILE!,
  process.env.QKEY_KEY_PASSPHRASE!,
  {
    onLowKeys: (left, total) =>
      console.warn(`only ${left}/${total} keys left - ask the owner to refill`),
  },
);

const qkey = new QkeyClient({
  publicClient,
  vault: keyset.info.vault,
  keyset,
  state,
  submitter: { type: "relayer", relayer: new RelayerClient(process.env.QKEY_RELAYER_URL!) },
});

console.log(await qkey.getStatus());
const sim = await qkey.simulate({ target: "0x...", value: parseEther("0.1"), data: "0x" });
if (sim.ok) await qkey.transfer({ to: "0x...", amount: parseEther("0.1") });
await state.close();
```

## What `call()` / `transfer()` do

1. Sync the on-chain used-leaf bitmap into local state.
2. Run the **local policy simulation** (frozen, pause, expiry, allowlist, maxPerTx, remaining daily
   limit, balance, active keyset). Failure throws `PolicyViolationError` and **uses no key**.
3. Ask the relayer for a fee quote; cap it by the policy's `maxRelayerFee`.
4. **Reserve a leaf**: the lowest unused index is written to the state file (fsync + atomic rename)
   _before_ anything is signed. From now on the leaf is burned forever, whatever happens next.
5. Read the EIP-712 digest from the vault and cross-check it with the local implementation.
6. Sign with WOTS+, simulate `executeAgentOp` with `eth_call` from the relayer address, submit.

## Anti-reuse state manager

- `LeafStateManager.reserve()` is serialized in-process and persisted before it resolves.
- Backends: `FileStateBackend` (Node; O_EXCL lock file held while open, stale-lock takeover only
  for dead processes on the same host, atomic temp-file + fsync + rename + dir fsync),
  `IndexedDbStateBackend` (browser; single readwrite transaction with strict durability, Web Locks
  for cross-tab exclusivity), `MemoryStateBackend` (tests).
- Two processes can never open the same state (`StateLockedError`).
- `onLowKeys` fires when fewer than 20% of the keys are left (configurable).
- Tests: concurrency (128 parallel reservations), SIGKILL mid-run (every handed-out leaf stays
  burned), three competing processes (only one at a time), IndexedDB persistence.

## Owner tools

`OwnerClient` signs administration operations with the owner keyset (same reservation flow):
`refill`, `revoke`, `setPolicy`, `withdraw`, `unfreeze`, `rotateOwnerKeyset`, `setGuardian`,
`ownerCall`. The last owner key is reserved for `rotateOwnerKeyset`. Helpers: `createVaultArgs`,
`predictVaultAddress`, `encodeRefill`, `encodeSetPolicy`, ...

## Submitters

- `{ type: "relayer", relayer }`: the default; the relayer pays gas and is reimbursed in ETH.
- `{ type: "direct", wallet }`: any viem `WalletClient` submits and pays gas itself (fee 0). The
  wallet never controls vault funds.

## Regenerating artifacts

- `pnpm --filter @qey/sdk gen:abi` - ABIs from `packages/contracts/out` (after `forge build`).
- `pnpm --filter @qey/sdk gen:vectors` - cross-implementation test vectors.
