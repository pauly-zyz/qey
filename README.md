# QKEY - Quantum keys for AI agents

QKEY is a smart-contract wallet ("Agent Vault") for AI agents on **Robinhood Chain** (chain 4663,
an Arbitrum Orbit L2 with gas paid in ETH).

Instead of an ECDSA private key, an agent holds a **keyset** of one-time **WOTS+** hash-based keys
committed to a single Merkle root. Every key authorizes exactly one transaction, and every
transaction must pass the owner's on-chain **Policy** (per-transaction and daily limits,
target/selector allowlist, expiry, pause). A relayer pays gas and is reimbursed by the vault in
ETH within policy limits.

Website and dashboard: **https://useqkey.xyz**

> **Status:** early development. Not audited. Do not use with real funds.

## Security scope (honest version)

Hash-based signatures make **fund authorization inside the vault** resistant to known quantum
attacks on ECDSA. They do **not** make the whole stack quantum-resistant: Robinhood Chain itself, its
settlement path, and the relayer's gas account still rely on ECDSA. See
[docs/SECURITY.md](docs/SECURITY.md).

## Repository layout

| Path                 | Description                                           |
| -------------------- | ----------------------------------------------------- |
| `packages/contracts` | Solidity contracts (Foundry, OpenZeppelin)            |
| `packages/sdk`       | TypeScript SDK (viem)                                 |
| `packages/mcp`       | MCP server so AI agents can operate a vault           |
| `apps/relayer`       | Relayer service (Fastify)                             |
| `apps/web`           | Landing page and dashboard (Next.js, wagmi, Tailwind) |
| `config/`            | Network metadata (chain IDs, env var names)           |
| `docs/`              | Documentation                                         |

## Getting started

Requirements: Node.js >= 22.12, pnpm 10, [Foundry](https://getfoundry.sh).

```bash
git clone --recurse-submodules <repo-url> && cd qey
pnpm install
cp .env.example .env   # fill in; never commit .env
pnpm build
pnpm test
pnpm lint
```

Progress and roadmap: [PROGRESS.md](PROGRESS.md).

## License

MIT
