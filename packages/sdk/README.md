# @qey/sdk

TypeScript SDK for **QEY Agent Vaults** on Elysium: hash-based one-time keys (WOTS+) for AI agents.

- Generate keysets (WOTS+ keys under one Merkle root) and encrypted key files (AES-256-GCM + scrypt)
- `QeyClient`: status, local policy simulation, transfers and contract calls for an agent
- `OwnerClient`: refill, revoke, policy, withdraw, freeze/unfreeze, owner-keyset rotation
- Anti-reuse state manager: every one-time key is reserved durably **before** signing and never
  reused; on-chain bitmap sync; exclusive lock per key file

```ts
import { createPublicClient, http, parseEther } from "viem";
import { QeyClient, defineElysiumChain } from "@qey/sdk";
import { openKeyFile } from "@qey/sdk/node";

const chain = defineElysiumChain({
  chainId: 99901,
  name: "Elysium",
  rpcUrl: process.env.QEY_RPC_URL!,
});
const publicClient = createPublicClient({ chain, transport: http() });
const { keyset, state } = await openKeyFile(process.env.QEY_KEY_FILE!, process.env.QEY_PASSPHRASE!);
const agent = new QeyClient({
  publicClient,
  vault: keyset.info.vault,
  keyset,
  state,
  submitter: /* relayer or direct */ undefined,
});
console.log(await agent.getStatus());
```

Honest scope: fund authorization inside the vault uses hash-based signatures. Elysium itself, the
relayer and the optional guardian still use ECDSA. The contracts are **unaudited**; mainnet runs as
a guarded launch with deposit caps.

Docs: [QUICKSTART_DEV](https://github.com/pauly-zyz/qey/blob/HEAD/docs/QUICKSTART_DEV.md),
[SDK](https://github.com/pauly-zyz/qey/blob/HEAD/docs/SDK.md),
[SECURITY](https://github.com/pauly-zyz/qey/blob/HEAD/docs/SECURITY.md). License: MIT.
