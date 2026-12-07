# Quickstart for developers

## Repository

```bash
git clone https://github.com/pauly-zyz/qey && cd qey
pnpm install && pnpm build && pnpm test      # Foundry + Node 22 required (see README)
```

## Use a vault from code (SDK)

```ts
import { createPublicClient, http, parseEther } from "viem";
import { QeyClient, RelayerClient, defineElysiumChain } from "@qey/sdk";
import { openKeyFile } from "@qey/sdk/node";

const chain = defineElysiumChain({
  chainId: 99801,
  name: "Elysium Testnet",
  rpcUrl: process.env.QEY_RPC_URL!,
  testnet: true,
});
const publicClient = createPublicClient({ chain, transport: http() });
const { keyset, state } = await openKeyFile(process.env.QEY_KEY_FILE!, process.env.QEY_PASSPHRASE!);

const agent = new QeyClient({
  publicClient,
  vault: keyset.info.vault,
  keyset,
  state,
  submitter: { type: "relayer", relayer: new RelayerClient(process.env.QEY_RELAYER_URL!) },
});

const sim = await agent.simulate({ target: "0xRecipient", value: parseEther("0.1"), data: "0x" });
if (sim.ok) await agent.transfer({ to: "0xRecipient", amount: parseEther("0.1") });
console.log(await agent.getStatus());
await state.close();
```

Rules the SDK enforces for you: a leaf is reserved on disk **before** signing and never reused;
policy is checked locally before a key is spent; the vault digest is cross-checked. Details:
[SDK.md](SDK.md).

## Give an AI agent a vault (MCP)

```bash
pnpm --filter @qey/mcp build
```

Add the server to Claude Desktop or Claude Code (`packages/mcp/examples/`). Tools: `qey_status`,
`qey_transfer`, `qey_call`, `qey_simulate`, `qey_history`. Secrets come only from environment
variables (`QEY_KEY_FILE`, `QEY_PASSPHRASE_FILE`).

## Run a relayer

```bash
cp .env.example .env   # fill in the RELAYER_* values
docker compose -f apps/relayer/docker-compose.example.yml up -d
curl localhost:8787/v1/health
```

API and operations: [RELAYER.md](RELAYER.md).

## Local devnet

```bash
anvil &
cd packages/contracts && QEY_ADMIN=0x70997970C51812dc3A010C7d01b50e0d17dc79C8 \
  forge script script/Deploy.s.sol --rpc-url http://127.0.0.1:8545 --broadcast \
  --private-key 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80  # anvil dev key
cd ../sdk && QEY_E2E_RPC_URL=http://127.0.0.1:8545 pnpm e2e
```
