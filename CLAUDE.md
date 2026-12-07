# CLAUDE.md - QEY project guide

This file is loaded into every Claude Code session. Keep it current.

## Product

**QEY ($QEY) - "Quantum keys for AI agents."** A smart-contract wallet ("Agent Vault") for AI
agents on **Elysium**, the Hyperliquid L2 built by Kinetiq (Arbitrum Orbit, gas paid in HYPE,
~100 ms blocks, full EVM).

- The agent does **not** hold an ECDSA private key. It holds a **keyset**: N WOTS+ (hash-based,
  quantum-resistant) one-time keys committed to by a single Merkle root.
- Each key (leaf) authorizes **exactly one** transaction. Once used, the leaf is marked in an
  on-chain bitmap and is never accepted again.
- Every agent transaction must pass the owner's **Policy**: per-transaction limit, daily limit,
  allowlist of target + function selector, expiry date, pause status.
- When the keyset is exhausted the agent stops until the owner registers a new keyset ("refill").
- Owner admin actions (refill, policy change, withdraw, unfreeze) are also WOTS+-authorized, using a
  separate **owner keyset**. An optional ECDSA **guardian** can ONLY freeze (risk-reducing; it can
  never move funds).
- Gas is paid by a **relayer**. The vault reimburses the relayer in HYPE, capped by Policy. User
  funds are never held by any ECDSA wallet.

## Networks (verify before use - never hard-code in source)

- Elysium mainnet: chain ID 99901 (third-party source only, UNVERIFIED), gas token HYPE.
- Elysium testnet: chain ID 99801 (Chainstack/Alchemy docs, UNVERIFIED against official Kinetiq
  docs), HYPE from faucet or bridged from HyperEVM testnet (chain 998).
- RPC URLs, chain IDs and explorer URLs live in `config/networks.json` and `.env` (see
  `.env.example`), never in library code. viem's built-in `elysiumTestnet` (chain 1338) is an
  UNRELATED chain - do not use it.

## Stack / layout

pnpm workspaces monorepo:

- `packages/contracts` - Foundry, Solidity ^0.8.24 (compiled with 0.8.28), OpenZeppelin v5 (git
  submodules in `lib/`).
- `packages/sdk` - TypeScript + viem. Hashing via viem / @noble/hashes only; no exotic crypto deps.
- `packages/mcp` - MCP server (@modelcontextprotocol/sdk) so AI agents can use a vault.
- `apps/relayer` - Node/TypeScript (Fastify): receives signed operations, simulates, submits.
- `apps/web` - Next.js (App Router) + wagmi/viem + Tailwind: landing page + dashboard.
- `docs/` - documentation. `docs/SECURITY.md` records every crypto/security decision.

Tooling: `forge fmt`, ESLint (flat config), Prettier. CI: GitHub Actions (`.github/workflows/ci.yml`).

Commands (from repo root): `pnpm install`, `pnpm build`, `pnpm test`, `pnpm lint`,
`pnpm typecheck`, `pnpm format`. Contracts only: `cd packages/contracts && forge test`.

## Working rules

1. Work phase by phase (see `PROGRESS.md`). At the end of each phase: run all tests, update
   `PROGRESS.md` (done, decisions, next), then commit with a clear message.
2. Never write private keys, seeds or secrets to the repo. Use `.env` (gitignored) and
   `.env.example`. Keyset material is gitignored (`keysets/`, `*.keyset.json`).
3. Security over speed. Record every cryptographic or security decision, with rationale, in
   `docs/SECURITY.md`.
4. If something is uncertain (contract addresses, RPC, EntryPoint/paymaster availability on
   Elysium), CHECK first; do not guess. If it still cannot be confirmed, write down the assumption
   and ask the project owner.
5. STOP and ask the project owner for approval before: deploying to mainnet, using real funds,
   creating or launching a token on a launchpad, or changing anything outside this repo.
6. Never claim "100% quantum-proof" in UI, docs or marketing. State limits honestly: Elysium itself
   and the relayer still use ECDSA. What is quantum-resistant is fund authorization in the vault.
7. Code, comments and docs are written in English. Reports to the project owner are written in
   Indonesian (Bahasa Indonesia).

## Environment notes (cloud sessions)

- Foundry may not be preinstalled; install from GitHub releases
  (`foundry-rs/foundry` `foundry_stable_linux_amd64.tar.gz`) and solc from `ethereum/solidity`
  releases into `~/.svm/<ver>/solc-<ver>` if `binaries.soliditylang.org` is blocked. Use
  `forge build --offline` in that case.
