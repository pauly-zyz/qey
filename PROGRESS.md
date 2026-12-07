# PROGRESS

Status legend: `[x]` done, `[~]` in progress, `[ ]` not started.

## Phase 0 - Monorepo bootstrap

- [x] pnpm workspace: `packages/contracts`, `packages/sdk`, `packages/mcp`, `apps/relayer`, `apps/web`, `docs/`
- [x] Foundry project with forge-std v1.17.0 and OpenZeppelin Contracts v5.7.0 (git submodules)
- [x] TypeScript base config, ESLint (flat), Prettier, `forge fmt`
- [x] Placeholder code + smoke tests in every package (all builds/tests pass)
- [x] `CLAUDE.md`, `README.md`, `.gitignore`, `.env.example`, `config/networks.json`
- [x] GitHub Actions CI (contracts + TypeScript: lint, typecheck, build, test)

**Decisions**

- solc pinned to 0.8.28 (satisfies `^0.8.24`), `evm_version = cancun`. To be re-checked against
  the ArbOS version Elysium runs before deployment.
- TypeScript pinned to 5.9.x (typescript-eslint and eslint-config-next do not yet support TS 7).
  ESLint 9.x for the same compatibility reason.
- Next.js 16 / React 19 / wagmi 3 / Tailwind 4 / viem 2 / Fastify 5 / MCP SDK 1.x / vitest.
- Chain metadata is built at runtime with `defineElysiumChain()` from config/env; no network
  values are hard-coded in library code.

**Open questions / assumptions**

- Elysium chain IDs (testnet 99801, mainnet 99901), RPC and explorer URLs are from third-party
  sources and could not be confirmed against official Kinetiq docs from this environment
  (network access to kinetiq.xyz blocked). Marked `verified: false` in `config/networks.json`.
- ERC-4337 EntryPoint / paymaster availability on Elysium: unknown. Current design does not
  depend on 4337 (custom relayer). To be checked before Phase 5.

## Phase 1 - WOTS+ & Merkle cryptography (Solidity + TypeScript, cross-tested)

- [ ] Specify parameters (hash, n, w, len, address/tweak scheme, domain separation) in `docs/SECURITY.md`
- [ ] TypeScript WOTS+ keygen/sign/verify and Merkle tree/proofs
- [ ] Solidity WOTS+ verifier and Merkle proof verifier (gas-measured)
- [ ] Cross-test vectors (TS-generated vectors verified in Foundry, and vice versa via FFI or fixtures)
- [ ] Fuzz and negative tests (tampered signature, wrong leaf, wrong root, wrong message)

## Phase 2 - Core contracts: AgentVault, Policy, Factory

- [ ] AgentVault: execute with WOTS+ auth, used-leaf bitmap, nonce/domain binding (chain ID, vault address)
- [ ] Policy: per-tx limit, daily limit, target+selector allowlist, expiry, pause
- [ ] Owner keyset admin actions (refill, policy update, withdraw, unfreeze); guardian freeze-only
- [ ] Relayer gas reimbursement in HYPE, capped by Policy
- [ ] Factory (deterministic deployment) and events
- [ ] Unit, fuzz and invariant tests

## Phase 3 - Fees, $QEY token (optional / replaceable), treasury

- [ ] Fee model and treasury contract
- [ ] Optional $QEY token design (no launch without explicit approval)
- [ ] Tests

## Phase 4 - TypeScript SDK + anti-reuse state manager

- [ ] Keyset generation, encrypted storage, leaf reservation with crash-safe state
- [ ] Operation building/signing, vault reads, policy pre-checks
- [ ] Tests against a local Anvil deployment

## Phase 5 - Relayer

- [ ] Fastify API: submit signed operation, simulate, rate limit, reimbursement check
- [ ] Secure gas key handling (keystore/KMS), monitoring
- [ ] Tests

## Phase 6 - MCP server for AI agents

- [ ] Tools: vault status, policy, propose/sign/submit operation, keyset remaining
- [ ] Safe defaults and human-readable confirmations
- [ ] Tests

## Phase 7 - Dashboard & landing page

- [ ] Landing page with honest security scope
- [ ] Dashboard: create vault, view policy/keyset usage, owner actions
- [ ] Tests

## Phase 8 - Security hardening, testnet, end-to-end tests

- [ ] Internal review, static analysis (slither etc.), invariant tests
- [ ] Testnet deployment (after verifying network parameters)
- [ ] End-to-end tests: agent -> MCP -> SDK -> relayer -> vault

## Phase 9 - Mainnet preparation & launch

- [ ] External audit readiness, deployment runbook, monitoring
- [ ] Mainnet deployment - **requires explicit owner approval**
