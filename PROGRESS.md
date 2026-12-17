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

- RESOLVED (2026-12-07): chain IDs, RPC and explorer URLs verified against the official Kinetiq
  docs and `eth_chainId` (testnet 99801, mainnet 99901); `config/networks.json` is `verified: true`.
- RESOLVED: ERC-4337 checked in phase 5 (see docs/RELAYER.md); QKEY's own relayer is primary.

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

## Phase 3 - Fees, $QKEY token, treasury (done)

- [x] FeeManager: creation + refill fees in HYPE or $QKEY (discount), 50/30/20 split, hard caps, pull-style distribution
- [x] TimelockOwned: owner must be a timelock with >= 48 h delay (enforced on-chain)
- [x] QKEYToken.sol (testnet only), RelayerRegistry (HYPE stake, pro-rata HYPE/ERC-20 rewards, 7-day unstake delay)
- [x] Integration with VaultFactory / AgentVault refill (signed maxFee)
- [x] 22 new tests; total coverage 99.8% lines / 99.2% branches; Slither clean
- [x] docs/TOKENOMICS.md (supply/allocation/venue left for the owner)

**Decisions:** D-19..D-24 in `docs/SECURITY.md`.

## Phase 4 - SDK + anti-reuse state manager (done)

- [x] `generateKeyset`, encrypted key files (AES-256-GCM + scrypt, AAD-bound metadata)
- [x] `QkeyClient` (getStatus, simulate, transfer, call), `OwnerClient` (all owner ops), `createVaultArgs`, `predictVaultAddress`
- [x] Relayer API types + `RelayerClient`; relayer and direct submitters
- [x] `LeafStateManager` with file / IndexedDB / memory backends: durable reservation before signing, never released, on-chain bitmap sync, exclusive lock, < 20% warning
- [x] Tests: 38 (key files, concurrency, SIGKILL crash, multi-process lock, IndexedDB, 8 end-to-end tests on anvil against the real contracts)
- [x] ABIs generated from Foundry artifacts (CI checks they are current); docs/SDK.md

**Decisions:** D-25..D-29 in `docs/SECURITY.md`.

## Phase 5 - Relayer (done)

- [x] ERC-4337 availability check (docs/RELAYER.md): EntryPoint v0.6-v0.9 bytecode exists on
      testnet, but no documented bundler/paymaster -> own relayer is the primary path
- [x] Fastify service: `/v1/ops`, `/v1/ops/:id`, `/v1/quote`, `/v1/health`, `/health`, `/metrics`
- [x] Validation (zod), factory-registered vaults only, deadline check, fee pricing
      (min(signed cap, policy cap, cost + margin)), simulation from the relayer address before
      accepting and again before broadcasting
- [x] SQLite op store (unique per leaf), serial worker with local nonce manager and resync,
      retries with backoff, receipt tracking (`callSuccess`, `relayerFee`), restart reconciliation
- [x] Rate limits (IP + per-vault), optional API keys, CORS allowlist, body/calldata/gas caps
- [x] Prometheus metrics, hot-wallet balance monitor + webhook alert, hard balance floor (503)
- [x] Dockerfile (non-root, read-only) + docker-compose example; key only via mounted secret file
- [x] Tests on anvil against the real contracts via the SDK `RelayerClient` (12 tests)
- [x] Verified against the deployed mainnet contracts on a fork, 2026-12-08:
      `pnpm --filter @qey/mcp e2e:relayer-fork` (see docs/ELYSIUM_MAINNET_REPORT.md)

**Decisions:** D-30..D-36 in `docs/SECURITY.md`. SDK gained `QkeyClient.signCall` (sign without
submitting).

## Phase 6 - MCP server (done)

- [x] Tools: `qkey_status`, `qkey_transfer`, `qkey_call`, `qkey_simulate`, `qkey_history` (+ `qkey_version`)
- [x] Key file path and passphrase only from env (`QKEY_PASSPHRASE` or mode-600 `QKEY_PASSPHRASE_FILE`);
      redacted from every tool output; config errors name variables, never values
- [x] Agent key files only (owner key files refused); chain ID checked against key file and RPC
- [x] Every result shows keys left and remaining daily limit; policy violations are rejected
      locally as tool errors without using a key; signing tools are serialised per process
- [x] Example configs (Claude Desktop, Claude Code `.mcp.json`) and an example agent script
- [x] 12 tests (incl. end-to-end on anvil with an encrypted key file, direct gas-key mode)
- [x] Published as `@qey/mcp` on npm (`npx -y @qey/mcp`), direct mode via `QKEY_GAS_KEY_FILE`
- [x] Mainnet-fork e2e: real relayer + MCP agent (status, transfer, simulate, over-limit refusal,
      history, quote) against the deployed VaultFactory - passed 2026-12-08

**Decisions:** the MCP server never offers owner operations; an AI agent can only act within the
owner's policy.

## Phase 7 - Web (done)

- [x] Landing page: hero, 3-step how it works, WOTS+ explainer, honest limitations, SDK/MCP
      snippets; dark, responsive (checked on desktop + Pixel 7 viewport)
- [x] Dashboard: create vault (owner + agent keysets generated in the browser, vault address
      predicted via CREATE2, owner backup download + confirmation REQUIRED before the create
      transaction), policy editor, agent key file download, status (balance, keys left, remaining
      daily limit, guardian, expiry), history (vault events), owner actions (refill with new agent
      key file, revoke, set policy, withdraw, unfreeze) and guardian freeze
- [x] Connected wallet (injected) only pays gas; owner key file decrypted in memory, owner leaf
      state in IndexedDB, synced with the on-chain bitmap
- [x] Playwright: 8 tests incl. a full create -> fund -> unlock -> withdraw flow on anvil
      (wagmi mock connector in test mode only); vitest unit tests for the policy form; CI job
- [x] Vercel: static export (`vercel.json` at repo root and in apps/web, security headers incl.
      CSP), testnet chain parameters as public build env; factory address added after testnet deploy

- [x] Website polish: `/docs` page (owner quickstart, developers, FAQ, recovery, security
      model), mobile menu, shared footer, custom 404, favicon, Open Graph/Twitter metadata;
      Playwright now 14 tests (docs, navigation on desktop + mobile, 404)

**Decisions:** D-37..D-40 in `docs/SECURITY.md`.

## Phase 8 - Hardening & testnet (done except the public broadcast)

- [x] Coverage 99.81 % lines / 99.24 % branches on `src/` (target >= 95 %)
- [x] Long campaign profile `deep`: invariants 300-500 runs x depth 100, WOTS fuzz 2,000 runs; all pass
- [x] docs/THREAT_MODEL.md (assets, actors, trust boundaries, threats per component, residual risk)
- [x] `script/Deploy.s.sol`: timelock (>= 48 h, multisig proposer/executor), registry, fee manager
      (factory address predicted, so fees work without a timelock round-trip), factory with
      guarded-launch caps, test token on testnet only; writes `deployments/<network>.json`;
      mainnet guards (explicit confirmation, multisig admin, finite caps); 3 Foundry tests
- [x] Dry run against live Elysium testnet state: OK, ~12.9 M gas (~0.0026 HYPE)
- [x] E2E script `pnpm --filter @qey/sdk e2e`: create -> exhaust keyset -> refill -> over-limit
      rejected -> freeze -> unfreeze -> withdraw; passes on anvil and on an anvil fork of testnet
- [x] docs/TESTNET_REPORT.md, docs/AUDIT_SCOPE.md, deployments/README.md, `.env.example` updated
- [x] ~~Broadcast to the public testnet~~: **skipped by owner decision (2026-12-07, D-41)**. Replaced
      by a mainnet-fork e2e, low launch caps and a tiny-amount mainnet smoke test
      (docs/MAINNET_CHECKLIST.md). Web build env switched to mainnet chain parameters.

**Decisions:** FeeManager takes an optional factory address at construction (set once; otherwise
via the timelock as before). Verification procedure documented (explorer API not reachable from
CI).

## Phase 9 - Mainnet readiness (done, NOT deployed)

- [x] Guarded-launch deploy: `Deploy.s.sol` mainnet guards (explicit confirmation env, multisig
      admin must be a contract, per-vault cap <= 100 HYPE, finite vault count, no test token)
- [x] Multisig + timelock: Safe as timelock proposer/executor (48 h) and factory owner; deployer
      keeps no role; cap and fee change procedures in docs/MAINNET_CHECKLIST.md
- [x] docs/MAINNET_CHECKLIST.md with owner decisions, pre-flight, exact commands, post-deploy checks
- [x] Relayer deploy config (`apps/relayer/deploy/`: Caddyfile, mainnet env example, runbook);
      web production env example (`apps/web/production.env.example`)
- [x] Public docs: QUICKSTART_USER, QUICKSTART_DEV, FAQ, RECOVERY; docs/README index
- [x] docs/INCIDENT_RUNBOOK.md (severity, levers and limits, playbooks)
- [x] marketing/ X drafts (launch thread, explainers, token posts with [ISI OLEH CHOKY])
- [x] Dashboard: owner keyset rotation (new backup downloaded before submitting)

- [x] **Mainnet deployment (owner approved, 2026-12-07):** Safe 1-of-1 admin, timelock 48 h,
      registry, fee manager, factory (`deployments/mainnet.json`); on-chain role checks passed;
      mainnet-fork e2e and tiny-amount mainnet smoke test passed; fee distribution verified;
      dashboard configured with the mainnet factory. Details: docs/ELYSIUM_MAINNET_REPORT.md.

- [x] Explorer source verification of all mainnet contracts (incl. AgentVault)

- [x] MCP direct mode (`QKEY_GAS_KEY_FILE`, D-45): agents can transact without a hosted relayer
- [x] Dashboard Playwright flow against a mainnet fork with the deployed factory
- [x] `@qey/sdk` and `@qey/mcp` publish-ready (README, files, metadata; tarball install + MCP
      handshake verified); release workflow `.github/workflows/release.yml` (tag `v*` or manual run)

- [x] **npm (2026-12-08):** `@qey/sdk@0.1.0` and `@qey/mcp@0.1.0` published from GitHub Actions
      (manual `Release (npm)` run); install and `npx -y @qey/mcp` handshake verified from the registry

- [x] Release workflow switched to npm Trusted Publishing (OIDC, no stored token, provenance);
      `@qey/sdk@0.1.1` and `@qey/mcp@0.1.1` published this way with SLSA provenance (D-47)

**Open (owner):** add Safe signers + raise threshold (D-42), audit, delete the old `NPM_TOKEN` on
npm and GitHub, public relayer hosting (optional now), $QKEY token
decisions and launch, public posts.

## Rename QEY -> QKEY (2026-12-08)

- [x] Product name, web (landing, docs, dashboard, metadata), docs, marketing, env vars
      (`QKEY_*`, `NEXT_PUBLIC_QKEY_*`), MCP tools (`qkey_*`), SDK `QkeyClient`, relayer metrics
- [x] SDK + MCP bumped to 0.2.0 (publish via the Release workflow); legacy `QEY_*` env and
      `QeyClient` still accepted
- [x] Unchanged on purpose (protocol-bound or external): EIP-712 domain `"QEY Agent Vault"`, WOTS
      tags, deployed contract sources/ABI, key file format tag, IndexedDB name, npm scope `@qey/*`
      (see D-48)
- [x] All tests green; relayer + MCP mainnet-fork e2e re-run with the new tool names

## Web redesign (2026-12-08)

- [x] New visual identity matching the $QKEY logo/banner: animated Q-key mark (nav, hero, favicon),
      Inter + JetBrains Mono (self-hosted via @fontsource), aurora + grid backdrop
- [x] Hero: hash-rain canvas, shimmer headline, replaying MCP agent console (example session)
- [x] Live strip read from Elysium mainnet (latest block, vaults created / cap, create fee)
- [x] Animated keyset/Merkle visualizer, scroll reveals, pointer spotlight, marquee, copy buttons
- [x] All motion disabled under prefers-reduced-motion; content visible without JavaScript
- [x] Playwright 14/14 green (dashboard connect race fixed)

## Network move: Robinhood Chain (2026-12-15)

Owner decision: launch on Robinhood Chain mainnet instead of Elysium (D-49 in `docs/SECURITY.md`).

- [x] Network verified on the public RPCs and explorers: mainnet 4663, testnet 46630, ArbOS 61,
      gas in ETH, Safe / Multicall3 / CREATE2 / EntryPoints present, explorer
      `robinhoodchain.blockscout.com` (testnet `explorer.testnet.chain.robinhood.com`).
- [x] Contracts: full QKEY rename (EIP-712 domain `QKEY Agent Vault`, WOTS tags `QKEY.*`, ABI names
      `qkey*` / `*Native`); fee hard caps 0.01 / 0.005 ETH; `Deploy.s.sol` guards chain 4663 and
      defaults to the launch caps (0.1 ETH per vault, 100 vaults, relayer stake 0.1 ETH).
      `script/create-safe.sh` creates the admin Safe. 106 tests pass (1 FFI test skipped by default).
- [x] SDK/MCP 0.3.0: `defineQkeyChain` (ETH by default), key file `qkey-keyset`, IndexedDB `qkey`,
      legacy `QEY_*` env and `QeyClient` alias removed, vectors and ABIs regenerated.
- [x] Relayer: chain-agnostic name, hot-wallet alert thresholds sized for ETH (0.02 / 0.002 ETH).
- [x] Web: `NEXT_PUBLIC_QKEY_*` env, Robinhood Chain copy, ETH everywhere, launch state read from
      `deployments/robinhood-mainnet.json` ("pending" until deployed). Dashboard history now
      queries logs by address and decodes locally (the public RPC limits OR-ed topic queries to
      100k blocks).
- [x] Docs, README, CLAUDE.md, marketing and the DEX Screener banner updated; Elysium records
      archived (`deployments/elysium-mainnet.json`, `docs/ELYSIUM_MAINNET_REPORT.md`).
- [x] Rehearsal on an anvil fork of Robinhood Chain mainnet (chain ID 4663, real state): Safe +
      `Deploy.s.sol` with the launch parameters (about 0.0001 ETH at fork gas prices), SDK lifecycle
      e2e (create, 16 agent ops, refill, over-limit rejected, freeze/unfreeze, withdraw), relayer +
      MCP e2e and the dashboard Playwright e2e all passed.
- [x] Mainnet deployment (owner-approved, 2026-12-15): Safe `0x44CA…fcf8` (owner `0x4b08…2195`),
      VaultFactory `0x7C60…6375`, FeeManager, RelayerRegistry, Timelock; role checks passed; smoke
      test on mainnet passed (`docs/MAINNET_REPORT.md`); leftover deployer ETH returned. A first
      smoke-test attempt left 0.00012 ETH in an unrecoverable test vault (script fixed).
- [x] Website points at the new factory (`vercel.json`).
- [x] Source verification on Blockscout (2026-12-16): all four contracts verified from
      `deployments/verification/robinhood-mainnet/` (RelayerRegistry as a partial match).
- [x] Publish SDK/MCP 0.3.0 (Release workflow, 2026-12-16; `@qey/sdk` and `@qey/mcp` latest = 0.3.0).

## Website domain (2026-12-17)

- [x] Site origin `https://useqkey.xyz` (`apps/web/lib/site.ts`, env `NEXT_PUBLIC_QKEY_SITE_URL`):
      metadataBase, Open Graph/Twitter image (1200x630), `robots.txt`, `sitemap.xml`; npm homepage.
- [ ] Owner: add the domain in Vercel (Settings -> Domains) and set the DNS records it shows.
