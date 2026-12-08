# CLAUDE.md - QKEY project guide

This file is loaded into every Claude Code session. Keep it current.

## Product

**QKEY ($QKEY) - "Quantum keys for AI agents."** A smart-contract wallet ("Agent Vault") for AI
agents on **Elysium**, the Hyperliquid L2 built by Kinetiq (Arbitrum Orbit, gas paid in HYPE, full EVM).

- The agent holds no ECDSA key but a **keyset**: N WOTS+ (hash-based) one-time keys under one Merkle
  root. One leaf = one transaction; used leaves are marked in an on-chain bitmap, never accepted again.
- Every agent transaction must pass the owner's **Policy**: maxPerTx and dailyLimit (rolling 24 h)
  per token incl. ERC-20, target+selector allowlist, expiry, maxRelayerFee, pause.
- Keyset exhausted -> agent stops until the owner refills.
- Owner actions (refill, revoke, set policy, withdraw, unfreeze, rotate owner keyset) are WOTS+-signed
  with a separate owner keyset. Optional ECDSA guardian can ONLY freeze.
- A relayer pays gas; the vault reimburses it in HYPE within policy caps. Funds are never held by an
  ECDSA wallet.

### Phase spec (summary)

1. Crypto: WOTS+ (keccak256, n=32, w=16, len=67), tweakable hash with domain separation (chainId,
   vault, keysetId, leafIndex, chain, step); prefixed Merkle tree; keysets 2^4..2^10; EIP-712-style
   operation digest. Solidity verifier + TS keygen/sign/verify, >= 50 cross vectors, fuzz, gas report.
2. Core: AgentVault (executeAgentOp, executeOwnerOp, freeze; mark leaf used BEFORE execution;
   ReentrancyGuard; no arbitrary delegatecall; non-upgradeable), Policy library, VaultFactory
   (CREATE2 + predictAddress). Invariants: no leaf reuse, dailyLimit never exceeded, frozen rejects
   all agent ops, guardian cannot move funds. Cross-vault/chain replay tests. Slither.
3. Fees: FeeManager (createVault & refill fees, HYPE or $QKEY with discount; default split 50%
   burn/buyback, 30% treasury, 20% relayer pool; hard-coded fee caps; admin = multisig + 48 h
   timelock). $QKEY address set later. QKEYToken.sol testnet-only. RelayerRegistry (stake, claim,
   7-day unstake delay). docs/TOKENOMICS.md with supply/allocation/venue left blank for the owner.
4. SDK: generateKeyset, encrypted agent key file (AES-256-GCM + scrypt), QkeyClient (getStatus,
   transfer, call, local policy simulation), owner tools. Anti-reuse state manager: atomic leaf
   reservation to disk/IndexedDB BEFORE signing, failed leaves stay burned, on-chain bitmap sync,
   process lock, warning when < 20% left. Concurrency & crash tests.
5. Relayer: check ERC-4337 availability (docs/RELAYER.md); own relayer is primary. /v1/ops,
   /v1/ops/:id, /v1/quote, /v1/health; simulate before submit, nonce mgmt, retry, rate limit,
   metrics, hot-wallet balance alert, Docker.
6. MCP: qkey_status, qkey_transfer, qkey_call, qkey_simulate, qkey_history. Key file & passphrase only
   from env, never in output. Output shows remaining keys & remaining daily limit. Example configs.
7. Web: landing (hero, 3-step how it works, WOTS+ explainer, honest limitations, SDK/MCP snippets;
   dark, responsive) + dashboard (create vault with in-browser owner keyset + mandatory encrypted
   backup, policy, agent key file download, balances/keys/history, refill/revoke/policy/withdraw/
   freeze). Playwright tests. Deployed via Vercel (GitHub integration).
8. Hardening & testnet: contract coverage >= 95%, longer fuzz/invariants, threat model, testnet
   deploy (deployments/testnet.json, verification), e2e script, docs/TESTNET_REPORT.md,
   docs/AUDIT_SCOPE.md.
9. Mainnet readiness (NO deploy): guarded-launch deploy script (TVL cap), multisig + timelock,
   docs/MAINNET_CHECKLIST.md, relayer & web deploy config, public docs (quickstarts, FAQ, recovery),
   docs/INCIDENT_RUNBOOK.md, marketing drafts in marketing/ (token numbers marked [ISI OLEH CHOKY]).

## Networks (verified 2026-12-07 from official Kinetiq docs - never hard-code in source)

- Elysium mainnet: chain ID **99901**, public RPC `https://rpc.elysium.kinetiq.xyz`, explorer
  `elysium.kinetiq.xyz/explorer`, settles to HyperEVM (999). Gas token HYPE. ArbOS 61.
- Elysium testnet: chain ID **99801** (also confirmed via eth_chainId), RPC
  `https://testnet-rpc.elysium.kinetiq.xyz`, explorer `elysium.kinetiq.xyz/testnet-explorer`,
  settles to HyperEVM testnet (998). HYPE via faucet or bridge.
- Docs: `https://elysium.kinetiq.xyz/docs/<page>.md` (markdown versions). Safe 1.3.0, Multicall3,
  Permit2, CREATE2 deployer are at their usual addresses. ERC-4337 EntryPoint v0.6-v0.9 bytecode
  exists at canonical addresses on testnet, but no official bundler/paymaster is documented.
- QKEY mainnet deployment (2026-12-07): `deployments/mainnet.json` (VaultFactory
  `0xe04a56E5696fcA50b899387335ECf1beFecdB9d9`, admin Safe `0x63a4AFC537CbD8310282e97cd658B34cC71d52d2`).
- RPC URLs, chain IDs and explorer URLs live in `config/networks.json` and `.env` (see
  `.env.example`). viem's built-in `elysiumTestnet` (chain 1338) is an UNRELATED chain.
- Cloud environment "qey" allows the Kinetiq/Elysium hosts above.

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
3. Security over speed. Record every security decision, with rationale, in `docs/SECURITY.md`;
   cryptographic specification and decisions in `docs/CRYPTO.md`.
4. If something is uncertain (contract addresses, RPC, EntryPoint/paymaster availability on
   Elysium), CHECK first; do not guess. If it still cannot be confirmed, write down the assumption
   and ask the project owner.
5. STOP and ask the project owner for approval before: deploying to mainnet, using real funds,
   launching a token, publishing to npm, contacting outside parties, or changing anything outside
   this repo.
6. Never claim "100% quantum-proof" in UI, docs or marketing. State limits honestly: Elysium itself
   and the relayer still use ECDSA. What is quantum-resistant is fund authorization in the vault.
7. Code, comments and docs are written in English. Reports to the project owner are written in
   Indonesian (Bahasa Indonesia).

## Environment notes (cloud sessions)

- Foundry may not be preinstalled; install from GitHub releases
  (`foundry-rs/foundry` `foundry_stable_linux_amd64.tar.gz`) and solc from `ethereum/solidity`
  releases into `~/.svm/<ver>/solc-<ver>` if `binaries.soliditylang.org` is blocked. Use
  `forge build --offline` in that case.
