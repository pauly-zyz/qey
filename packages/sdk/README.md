# @qey/sdk

TypeScript SDK for **QKEY Agent Vaults** on Robinhood Chain: hash-based one-time keys (WOTS+) for AI agents.

- Generate keysets (WOTS+ keys under one Merkle root) and encrypted key files (AES-256-GCM + scrypt)
- `QkeyClient`: status, local policy simulation, transfers and contract calls for an agent
- `OwnerClient`: refill, revoke, policy, withdraw, freeze/unfreeze, owner-keyset rotation
- Anti-reuse state manager: every one-time key is reserved durably **before** signing and never
  reused; on-chain bitmap sync; exclusive lock per key file

```ts
import { createPublicClient, http, parseEther } from "viem";
import { QkeyClient, defineQkeyChain } from "@qey/sdk";
import { openKeyFile } from "@qey/sdk/node";

const chain = defineQkeyChain({
  chainId: 4663,
  name: "Robinhood Chain",
  rpcUrl: process.env.QKEY_RPC_URL!,
});
const publicClient = createPublicClient({ chain, transport: http() });
const { keyset, state } = await openKeyFile(
  process.env.QKEY_KEY_FILE!,
  process.env.QKEY_PASSPHRASE!,
);
const agent = new QkeyClient({
  publicClient,
  vault: keyset.info.vault,
  keyset,
  state,
  submitter: /* relayer or direct */ undefined,
});
console.log(await agent.getStatus());
```

Honest scope: fund authorization inside the vault uses hash-based signatures. Robinhood Chain itself, the
relayer and the optional guardian still use ECDSA. The contracts are **unaudited**; mainnet runs as
a guarded launch with deposit caps.

Docs: [QUICKSTART_DEV](https://github.com/pauly-zyz/qey/blob/HEAD/docs/QUICKSTART_DEV.md),
[SDK](https://github.com/pauly-zyz/qey/blob/HEAD/docs/SDK.md),
[SECURITY](https://github.com/pauly-zyz/qey/blob/HEAD/docs/SECURITY.md). License: MIT.
