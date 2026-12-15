# Security model and decisions

Every security-relevant decision is recorded here with its rationale. The cryptographic
specification lives in [CRYPTO.md](CRYPTO.md); the threat model in [THREAT_MODEL.md](THREAT_MODEL.md).

## Scope and honest limitations

- **Quantum-resistant:** authorization of fund movements and admin actions inside an Agent Vault
  (WOTS+ one-time signatures under a Merkle root).
- **Not quantum-resistant:** Robinhood Chain's own transaction signing and consensus/settlement path, the
  parent chains it settles to, the relayer's gas-paying account, and the optional guardian (ECDSA,
  freeze-only by design). QKEY must never be described as "100% quantum-proof".

## Decision log

- **D-0 (2026-12-07) Secrets never committed.** `.env`, `keysets/`, `*.keyset.json` are gitignored.
  _Why:_ leaked one-time keys allow forged authorization.
- **D-1 Network parameters from config/env, marked unverified until confirmed** from official
  network docs or the chain itself (RPC, explorer). _Why:_ a wrong chain ID breaks replay protection and can send funds to the wrong chain.
- **D-2 Guardian can only freeze.** It can never move funds or change policy. _Why:_ keeps the only
  ECDSA-controlled vault role strictly risk-reducing.
- **D-3 WOTS+ with keccak256, n=32, w=16, len=67.** _Why:_ keccak256 is the cheapest EVM hash; w=16
  balances signature size (2144 B) against verify gas (~92k average).
- **D-4 Tweakable hash keyed by leafTweak = H(tag, chainId, vault, keysetId, leafIndex)** plus
  (chain, step) and domain bytes. _Why:_ prevents multi-target attacks and any cross-context reuse
  of hash values; binds each key to one vault on one chain.
- **D-5 Merkle leaves/nodes prefixed 0x00/0x01; proof length = height; leafIndex < 2^height.**
  _Why:_ rules out node/leaf confusion and index aliasing.
- **D-6 EIP-712 digest with chainId (from `block.chainid` at runtime) and verifyingContract.**
  _Why:_ prevents replay across chains (including forks) and across vaults; typed data is readable
  by tooling.
- **D-7 Secret chain keys = keccak256(abi.encode(SK_TAG, seed, keysetId, leafIndex, i))** from a
  32-byte CSPRNG seed. _Why:_ only the seed needs protection and backup; keccak256 with a secret
  prefix is a PRF (no length extension).
- **D-8 Leaf marked used before any external call; all execute paths `nonReentrant`.** _Why:_ one
  signature can never authorize two executions.
- **D-9 Failure semantics.** Bad signatures and policy violations revert (no leaf consumed). A
  failing target call does not revert: the leaf stays burned, spend accounting is rolled back and
  the relayer is paid. _Why:_ relayers simulate first so policy failures never land; a landed
  signature must never stay reusable; relayers must not lose gas.
- **D-10 Gas-griefing check.** If the target call fails while <= 1/63 of the pre-call gas remains,
  the transaction reverts. _Why:_ a relayer cannot force out-of-gas failures to burn leaves (63/64
  rule).
- **D-11 Conservative rolling daily limit:** 13 buckets x 2 h; a spend is checked against a 24-26 h
  window that always covers the last 24 h. _Why:_ exact windows need unbounded history; this
  guarantees no 24 h interval ever exceeds `dailyLimit` at ~13 storage reads.
- **D-12 ERC-20 metering** decodes `transfer`, `approve`, `increaseAllowance`, `transferFrom` amounts
  on the target token; spending a token needs an explicit limit (fail closed). _Limitation:_ other
  selectors on token contracts (permit, Permit2, ERC-777 `send`) are not metered and must not be
  allowlisted unless the owner accepts that.
- **D-13 Relayer fee** is requested by the submitter, capped by `min(op.maxRelayerFee,
policy.maxRelayerFee)` (agent) or `op.maxRelayerFee` (owner), paid to `msg.sender`. _Why:_ Orbit
  parent-chain data costs are invisible to `gasleft()`; a signed cap bounds cost without metering.
  Fees are separate from the native (ETH) daily limit, bounded by keyset size x cap.
- **D-14 Last unused owner leaf is reserved for owner-keyset rotation.** _Why:_ the vault can never
  lose its admin path.
- **D-15 Owner ops work while frozen.** _Why:_ the owner must be able to recover during an incident.
  _Limitation:_ the guardian cannot defend against owner-keyset compromise.
- **D-16 Full CREATE2 deployment (no proxy, no delegatecall)**, salt = keccak(creator, salt),
  initialized in the same transaction by the factory only. _Why:_ immutable code; address known in
  advance so the owner keyset can be bound to it; no one can occupy another creator's address.
- **D-17 One active agent keyset; refill revokes the previous one; refill/rotation carry the
  expected keysetId.** _Why:_ pending signatures of an old keyset die on refill; keys generated for a
  wrong id fail closed.
- **D-18 Guarded launch:** the factory owner (timelock) sets `maxVaultNativeBalance` (checked on
  plain ETH deposits) and `maxVaults`. _Limitation:_ ERC-20 deposits cannot be blocked on-chain.

- **D-19 Fee admin = multisig behind a TimelockController with >= 48 h delay, enforced on-chain**
  (`TimelockOwned` checks `getMinDelay()` at construction and on every ownership transfer;
  renouncing is disabled). _Why:_ users get two days to react to any fee or recipient change.
- **D-20 Hard-coded fee caps** (0.01 ETH create, 0.005 ETH refill since D-49; 2 HYPE / 1 HYPE on Elysium, 50% max discount, 50% max treasury
  share). _Why:_ even a compromised admin cannot set abusive fees.
- **D-21 Fees accrue in FeeManager and are pushed by a permissionless `distribute()`.** _Why:_ a
  reverting recipient can never block vault creation or refills.
- **D-22 Only the registered factory may pull creation fees from a payer** (`collectCreateFee`);
  refill fees are paid by the calling vault itself. _Why:_ prevents third parties from draining a
  user's $QKEY approval.
- **D-23 Refill fee bounded by the owner-signed `maxFee`.** _Why:_ protects against fee changes
  between signing and execution.
- **D-24 RelayerRegistry has no slashing in v1** and does not gate vault access. _Why:_ vaults stay
  permissionless; staking is for discovery and reward sharing only.

- **D-25 Key files: AES-256-GCM, scrypt (N=2^17, r=8, p=1, min N=2^14), passphrase >= 12 chars,
  metadata bound as AAD; cached leaf public keys re-verified against the root.** _Why:_ standard,
  dependency-light construction; metadata swaps and cache tampering are detected.
- **D-26 A leaf is durably reserved (fsync / committed IndexedDB transaction) before signing and is
  never released**, even if signing, simulation or submission fails. _Why:_ WOTS+ is one-time; two
  signatures with one leaf would enable forgeries.
- **D-27 Exclusive per-key-file lock** (O_EXCL lock file / Web Locks). Stale locks are only taken
  over when the owning PID is dead on the same host. _Why:_ two processes sharing a key file could
  reserve the same leaf.
- **D-28 The SDK cross-checks the vault-computed digest against its own before signing.** _Why:_
  catches wrong chain, wrong vault or contract/SDK version drift before a leaf is spent.
- **D-29 Local policy simulation before reserving a leaf; `eth_call` simulation after signing.**
  _Why:_ predictable failures never burn keys; on-chain simulation catches the rest before broadcast.

### Web dashboard (phase 7)

- **D-37 Keys are generated, encrypted and used only in the browser; nothing secret is sent to a
  server.** The site is a static export without a backend. _Why:_ no server can leak keys.
- **D-38 The create-vault transaction is disabled until the encrypted owner backup was downloaded
  and the user confirmed storing it.** _Why:_ losing the owner keyset makes the vault unmanageable.
- **D-39 The connected ECDSA wallet only pays gas; it never authorizes vault funds.** The UI says
  so explicitly. _Why:_ honest scope (no "quantum-proof" claims for the wallet or the chain).
- **D-40 Strict security headers (CSP without third-party scripts, frame-ancestors none, no
  referrer).** _Why:_ a static wallet UI is a phishing and XSS target; keep the surface minimal.
  Residual risk: a compromised hosting account or supply-chain dependency could serve malicious
  JavaScript; users handling significant value should run the dashboard locally from a verified
  checkout.

### Launch (phase 8/9)

- **D-41 (2026-12-07) No public testnet phase; launch directly on mainnet behind a guarded launch.**
  Owner decision. _Compensating controls:_ full deploy + e2e on an anvil fork of mainnet state
  before broadcast, very low per-vault and vault-count caps for the first 30 days (the Safe can
  lower them instantly), a tiny-amount smoke test on mainnet right after deployment, and the
  existing on-chain mainnet guards in `Deploy.s.sol`. _Residual risk:_ issues that only appear on a
  live network (RPC/explorer behaviour, relayer under real traffic, wallet UX) surface first on
  mainnet, with real but capped funds. The contracts remain unaudited until an audit is published;
  UI and docs keep saying so.

- **D-42 (2026-12-07) Launch admin is a Safe 1-of-1 owned by the project owner's wallet.** The
  checklist recommends 3-of-5 hardware signers; the owner provided one address. _Risk:_ the protocol
  admin path (guarded-launch caps immediately, fees after 48 h) depends on one ECDSA key. Vault
  funds are NOT affected: vaults have no admin. _Mitigation / to do:_ add signers and raise the
  threshold through the Safe (`addOwnerWithThreshold`) before raising caps.
- **D-43 The mainnet deployer was a fresh hot key inside the build environment** (owner approved),
  not a hardware wallet. It holds no role after deployment (verified on-chain); the remaining
  balance is returned to the owner. _Why acceptable:_ deployment correctness was verified on-chain
  afterwards and the key controls nothing.
- **D-44 The e2e script runs on mainnet only with `QKEY_E2E_ALLOW_MAINNET=I_HAVE_OWNER_APPROVAL`**
  and tiny amounts. _Why:_ keeps accidental mainnet runs impossible.

- **D-45 MCP direct mode (`QKEY_GAS_KEY_FILE`) as an alternative to a relayer.** The agent host
  holds a small ECDSA wallet that only pays gas; vault funds still need a WOTS+ signature that
  passes the policy, and the vault pays this wallet no fee (`relayerFee = 0`). Key only from a
  mode-600 file, never an env var or tool output; exactly one of relayer/direct mode. _Why:_ lets
  agents transact before a public relayer is hosted. _Risk:_ if the agent host is compromised, the
  attacker gets the gas wallet's ETH (keep it small) and, as before, only what the policy allows.

- **D-46 (2026-12-07) Ticker renamed to $QKEY; deployed contract sources not edited.** Comments and
  identifiers in the deployed contracts (FeeManager, RelayerRegistry, VaultFactory, IFeeManager)
  still say "QEY"/`qey*`. _Why:_ editing them would change the metadata hash, so the repository
  would no longer reproduce the verified on-chain bytecode. The test token is now `QKEYToken`
  (`tQKEY`, never deployed on mainnet).

- **D-47 (2026-12-08) npm packages are published only through Trusted Publishing (OIDC) from
  `.github/workflows/release.yml`, started by a maintainer.** No npm token is stored; npm attaches
  provenance linking each version to the commit and workflow. _Why:_ a leaked long-lived token
  could publish a malicious SDK that steals keys from every agent that installs it.

- **D-48 (2026-12-08) Product renamed QEY -> QKEY everywhere except protocol-bound strings.** UI,
  docs, marketing, env vars (`QKEY_*`, `NEXT_PUBLIC_QKEY_*`), MCP tool names (`qkey_*`), the SDK
  class (`QkeyClient`) and relayer metrics (`qkey_relayer_*`) now say QKEY (SDK/MCP 0.2.0). Kept
  unchanged on purpose: the EIP-712 domain name `"QEY Agent Vault"` and the WOTS tags
  `QEY.WOTS.LEAF.v1` / `QEY.WOTS.SK.v1` (changing them would invalidate every signature against the
  deployed vaults and every existing keyset), the deployed contract sources and their ABI names
  (D-46), the key file format tag `qey-keyset` and the browser IndexedDB name `qey` (existing key
  files and anti-reuse state must keep loading), and the npm scope `@qey/*` (moving it needs a new
  npm organization owned by the project owner). _Compatibility:_ the MCP server still reads legacy
  `QEY_*` variables when the `QKEY_*` one is unset, and `QeyClient` remains a deprecated alias.
  _Superseded by D-49 for everything except the npm scope._
- **D-49 (2026-12-15) Launch moved to Robinhood Chain; protocol fully renamed to QKEY.** Owner
  decision. Robinhood Chain mainnet (chain 4663, Arbitrum Orbit, ArbOS 61, gas in ETH) replaces
  Elysium as the launch network; the Elysium contracts stay deployed but are no longer promoted
  (record: `deployments/elysium-mainnet.json`, sources at commit `e0a74ef`). Because the new chain
  needs a new deployment anyway, the protocol-bound names were changed: EIP-712 domain
  `"QKEY Agent Vault"`, WOTS tags `QKEY.WOTS.LEAF.v1` / `QKEY.WOTS.SK.v1`, ABI names (`qkeyToken`,
  `payWithQkey`, `setQkeyPricing`, `qkeyPerNative`, `createFeeNative`, ...), key file format
  `qkey-keyset` and IndexedDB name `qkey`. The `QEY_*` env fallback and the `QeyClient` alias were
  removed (SDK/MCP 0.3.0). _Consequence:_ keys and key files made for Elysium vaults do not work
  with 0.3.0; use 0.2.x for those. _Fee caps:_ the hard caps were sized for HYPE; for ETH they are
  now 0.01 ETH (create) and 0.005 ETH (refill), 20x the launch fees of 0.0005 / 0.00025 ETH, so
  even a compromised admin plus timelock cannot charge more than 0.01 ETH per vault.
  _Launch caps:_ 0.1 ETH per vault, 100 vaults; relayer minimum stake 0.1 ETH. _Verification:_
  network facts were checked on the public RPCs and explorers (docs.robinhood.com is not readable
  from the build environment), and the whole deployment was rehearsed on a mainnet fork with chain
  ID 4663 (Safe, Deploy.s.sol with the mainnet guards, SDK, relayer, MCP and dashboard e2e).
  _RPC limit:_ the public RPC rejects eth_getLogs with OR-ed topics over more than 100k blocks, so
  the dashboard queries by address only and decodes locally.

### Relayer (phase 5)

- **D-30 The relayer is untrusted for fund safety.** It cannot change a signed operation (the
  digest covers target, value, data, deadline and `maxRelayerFee`), and the vault caps its
  reimbursement by both the signed cap and the policy `maxRelayerFee`. A malicious relayer can at
  worst refuse or delay service or take the full fee cap. _Why:_ keeps the trust boundary at the
  vault; users can switch relayers or submit directly.
- **D-31 Simulate from the relayer's own address with the exact fee before accepting, and again
  before broadcasting; deterministic reverts are never retried.** _Why:_ the hot wallet does not
  pay for transactions that would revert, and attackers cannot drain it with invalid signatures.
- **D-32 Only vaults registered in the configured `VaultFactory` are served.** _Why:_ a fake
  "vault" contract could pass simulation and then behave differently, or simply waste gas.
- **D-33 Hot-wallet key from a mode-600 file only (never an env var, never logged); balance
  monitor with alert webhook; requests refused below a hard floor.** _Why:_ env vars leak through
  process listings and crash dumps; a drained relayer should fail closed and loudly.
- **D-34 Serial submission with a local nonce counter, resync on nonce errors.** _Why:_ simplest
  correct nonce handling; throughput is bounded by 100 ms blocks, which is ample for v1.
- **D-35 Abuse limits: global IP rate limit, per-vault ops/minute limit, 64 KiB body limit,
  16 KiB calldata limit, gas cap per op, optional bearer API keys (constant-time compare), CORS
  off by default.** _Why:_ the endpoint is public and each accepted op costs the operator gas.
- **D-36 One record per (vault, keysetId, leafIndex) in the relayer DB.** _Why:_ duplicate
  submissions of the same leaf are rejected before any gas is spent; the vault bitmap remains the
  authoritative replay protection.

## Static analysis (Slither 0.11.6)

Run `cd packages/contracts && slither . --fail-low` (config in `slither.config.json`, also in CI).
Excluded detectors, with triage:

- `arbitrary-send-eth` (`_withdraw`, `_payRelayer`, refill fee): by design; owner-signed withdraw,
  capped relayer fee, factory-pinned fee manager.
- `weak-prng` (`% BUCKET_COUNT`): ring-buffer index, not randomness.
- `timestamp`: deadlines, expiry and buckets intentionally use `block.timestamp`.
- `assembly`, `low-level-calls`: reviewed; required for verifier gas and bounded return-data copying.
- `reentrancy-events`: `VaultCreated` emitted after the trusted fee-manager call; ordering only.
- `missing-zero-check` (guardian): zero guardian is valid (feature disabled).
- `cyclomatic-complexity`, `too-many-digits`, `naming-convention`: informational.
- `calls-loop` (`RelayerRegistry.claim`): bounded to <= 5 reward assets, state cleared first.

Fixed after the first run: refill and `createVault` follow checks-effects-interactions; the
`Initialized` event indexes `guardian`.

## Known limitations (vault)

- Policy meters native value and standard ERC-20 selectors only (D-12).
- Relayer fees are not part of the native (ETH) daily limit (D-13).
- The guardian protects against agent misbehaviour, not owner-keyset compromise (D-15).
- Robinhood Chain, its settlement layer and every relayer/guardian account rely on ECDSA.
