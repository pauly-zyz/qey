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

## Phase 1 - WOTS+ & Merkle cryptography (done)

- [x] Spec: keccak256, n=32, w=16, len=67, tweakable hash with leafTweak(chainId, vault, keysetId, leafIndex) + (chain, step) - `docs/CRYPTO.md`
- [x] Merkle tree with 0x00/0x01 prefixes, heights 4..10
- [x] EIP-712 operation digest (opType, keysetId, leafIndex, target, value, data, maxRelayerFee, deadline)
- [x] Solidity: `WOTS.sol` (assembly verifier), `KeysetMerkle.sol`, `WotsAuth.sol`, `OperationLib.sol`
- [x] TypeScript: `packages/sdk/src/crypto` (keygen, sign, recover/verify, Merkle, digest)
- [x] Cross-tests: 76 vectors (52 valid, 24 tampered) verified in Foundry; FFI fuzz (Solidity input -> TS sign -> Solidity verify)
- [x] Fuzz tests with a Solidity reference signer; malformed-input reverts
- [x] Gas report: avg ~92k, worst ~158k gas per verification (docs/CRYPTO.md section 10)

**Decisions:** D-3..D-7 in `docs/SECURITY.md`. Positional (not sorted) Merkle tree because the leaf
index doubles as the one-time nonce. FFI only enabled in `FOUNDRY_PROFILE=ffi`.

## Phase 2 - Core contracts: AgentVault, Policy, VaultFactory (done)

- [x] AgentVault: executeAgentOp / executeOwnerOp / freeze; leaf marked used before execution; ReentrancyGuard; no delegatecall; non-upgradeable
- [x] Policy library: maxPerTx + conservative rolling 24 h dailyLimit per token (HYPE + ERC-20), target+selector allowlist, expiry, maxRelayerFee, pause
- [x] Owner ops: refill, revoke, set policy, withdraw, unfreeze, rotate owner keyset, set guardian, owner call; last owner leaf reserved for rotation
- [x] Relayer reimbursement in HYPE capped by op + policy; gas-griefing protection
- [x] VaultFactory: CREATE2 + predictAddress, fee hook, guarded-launch caps (max balance per vault, max vaults)
- [x] 67 unit tests, 5 invariants (no leaf reuse, daily limit never exceeded in any 24 h, frozen rejects agent ops, guardian cannot move funds, bitmap consistency), cross-vault and cross-chain replay tests
- [x] Coverage: 99.7% lines / 98.8% branches on src/
- [x] Slither: 0 findings after triage (docs/SECURITY.md); CI job added

**Decisions:** D-8..D-18 in `docs/SECURITY.md`.

## Phase 3 - Fees, $QEY token, treasury (done)

- [x] FeeManager: creation + refill fees in HYPE or $QEY (discount), 50/30/20 split, hard caps, pull-style distribution
- [x] TimelockOwned: owner must be a timelock with >= 48 h delay (enforced on-chain)
- [x] QEYToken.sol (testnet only), RelayerRegistry (HYPE stake, pro-rata HYPE/ERC-20 rewards, 7-day unstake delay)
- [x] Integration with VaultFactory / AgentVault refill (signed maxFee)
- [x] 22 new tests; total coverage 99.8% lines / 99.2% branches; Slither clean
- [x] docs/TOKENOMICS.md (supply/allocation/venue left for the owner)

**Decisions:** D-19..D-24 in `docs/SECURITY.md`.

## Phase 4 - SDK + anti-reuse state manager (done)

- [x] `generateKeyset`, encrypted key files (AES-256-GCM + scrypt, AAD-bound metadata)
- [x] `QeyClient` (getStatus, simulate, transfer, call), `OwnerClient` (all owner ops), `createVaultArgs`, `predictVaultAddress`
- [x] Relayer API types + `RelayerClient`; relayer and direct submitters
- [x] `LeafStateManager` with file / IndexedDB / memory backends: durable reservation before signing, never released, on-chain bitmap sync, exclusive lock, < 20% warning
- [x] Tests: 38 (key files, concurrency, SIGKILL crash, multi-process lock, IndexedDB, 8 end-to-end tests on anvil against the real contracts)
- [x] ABIs generated from Foundry artifacts (CI checks they are current); docs/SDK.md

**Decisions:** D-25..D-29 in `docs/SECURITY.md`.

## Phase 5 - Relayer

- [ ] ERC-4337 availability check (docs/RELAYER.md)
- [ ] /v1/ops, /v1/ops/:id, /v1/quote, /v1/health; simulation, nonce mgmt, retry, rate limit, metrics, balance alert, Docker

## Phase 6 - MCP server

- [ ] qey_status, qey_transfer, qey_call, qey_simulate, qey_history; secrets only from env; example configs and agent script

## Phase 7 - Web

- [ ] Landing page and dashboard; Playwright tests; Vercel deployment

## Phase 8 - Hardening & testnet

- [ ] Coverage >= 95%, long fuzz/invariants, threat model, testnet deploy, e2e script, TESTNET_REPORT.md, AUDIT_SCOPE.md

## Phase 9 - Mainnet readiness (no deploy)

- [ ] Guarded-launch deploy script, multisig + timelock, MAINNET_CHECKLIST.md, deploy configs, public docs, INCIDENT_RUNBOOK.md, marketing drafts
