# Quickstart for developers

## Install from npm

```bash
npm install @qey/sdk viem          # SDK
npx -y @qey/mcp                    # MCP server (configured through environment variables)
```

## Repository (contributors)

```bash
git clone https://github.com/pauly-zyz/qey && cd qey
pnpm install && pnpm build && pnpm test      # Foundry + Node 22 required (see README)
```

## Use a vault from code (SDK)

```ts
import { createPublicClient, http, parseEther } from "viem";
import { QkeyClient, RelayerClient, defineQkeyChain } from "@qey/sdk";
import { openKeyFile } from "@qey/sdk/node";

const chain = defineQkeyChain({
  chainId: 46630,
  name: "Robinhood Chain Testnet",
  rpcUrl: process.env.QKEY_RPC_URL!,
  testnet: true,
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
  submitter: { type: "relayer", relayer: new RelayerClient(process.env.QKEY_RELAYER_URL!) },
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

No build needed: MCP clients start it with `npx -y @qey/mcp` (or `pnpm --filter @qey/mcp build`
and `node packages/mcp/dist/index.js` from a checkout).

Add the server to Claude Desktop or Claude Code (`packages/mcp/examples/`). Tools: `qkey_status`,
`qkey_transfer`, `qkey_call`, `qkey_simulate`, `qkey_history`. Secrets come only from environment
variables (`QKEY_KEY_FILE`, `QKEY_PASSPHRASE_FILE`).

Choose how operations reach the chain (exactly one):

- **Direct mode** (works today, no relayer needed): create a small wallet that only pays gas,
  fund it with a little ETH (about 0.000005 ETH per transaction at 0.02 gwei), and point
  `QKEY_GAS_KEY_FILE` at a chmod-600 file containing its `0x…` private key. It cannot move vault
  funds; `qkey_status` shows its balance and warns when it runs low.

  ```bash
  cast wallet new                     # copy the private key
  umask 077 && printf '0x…\n' > ~/.qkey/gas.key
  ```

- **Relayer mode**: set `QKEY_RELAYER_URL` to a QKEY relayer; the vault reimburses the relayer
  within your policy's fee cap.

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
cd packages/contracts && QKEY_ADMIN=0x70997970C51812dc3A010C7d01b50e0d17dc79C8 \
  forge script script/Deploy.s.sol --rpc-url http://127.0.0.1:8545 --broadcast \
  --private-key 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80  # anvil dev key
cd ../sdk && QKEY_E2E_RPC_URL=http://127.0.0.1:8545 pnpm e2e
```
