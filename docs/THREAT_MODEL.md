# QKEY threat model

Status: pre-audit, testnet preview. Companion to `SECURITY.md` (decision log D-x) and
`CRYPTO.md` (WOTS+ specification). Method: assets → actors → trust boundaries → threats per
component (STRIDE-style) → mitigations → residual risk.

## 1. Assets

| Asset                              | Where                         | Impact if lost                    |
| ---------------------------------- | ----------------------------- | --------------------------------- |
| Vault funds (ETH, ERC-20)          | `AgentVault`                  | Direct loss                       |
| Owner keyset seed                  | Encrypted owner backup file   | Full vault control                |
| Agent keyset seed                  | Encrypted agent key file      | Spending within policy            |
| Leaf usage state (anti-reuse)      | SDK state file / IndexedDB    | One-time key reuse → forgery risk |
| Policy (limits, allowlist, expiry) | `AgentVault` storage          | Agent overspend                   |
| Relayer hot wallet                 | Relayer host (mode-600 file)  | Loss of the gas float only        |
| Fee parameters and recipients      | `FeeManager` (timelock-owned) | Fee theft / excessive fees        |
| Relayer stakes and rewards         | `RelayerRegistry`             | Loss of staked ETH                |
| Web dashboard code integrity       | Vercel static hosting         | Key theft through malicious JS    |

## 2. Actors

- **Owner**: holds the owner keyset; fully trusted for their own vault.
- **Agent** (an AI system): holds the agent key file; **untrusted beyond the policy**. Assume it can
  be prompt-injected, buggy or fully compromised.
- **Relayer**: pays gas and submits signed operations. Untrusted for fund safety.
- **Guardian** (optional ECDSA account): may freeze, nothing else.
- **Fee admin**: multisig acting through a TimelockController with a delay of at least 48 h.
- **External attacker**: anyone on the network, including MEV searchers, the sequencer operator,
  phishing sites, and a future attacker with a cryptographically relevant quantum computer (CRQC).

## 3. Trust boundaries

1. Agent process ↔ vault: crossed only by WOTS+-signed operations checked against the policy.
2. Owner device ↔ vault: crossed only by WOTS+-signed owner operations.
3. Relayer ↔ vault: the relayer chooses only `relayerFee`, which is capped twice (signed cap and
   policy cap).
4. Browser ↔ hosting: the dashboard is static code; the keys never leave the browser.
5. Vault ↔ Robinhood Chain: the chain itself (ECDSA, sequencer, bridge) is trusted.

## 4. Threats and mitigations

### 4.1 Cryptography (WOTS+, Merkle, digest)

| Threat                                          | Mitigation                                                                                         | Residual |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------- | -------- |
| Forgery from two signatures with one leaf       | On-chain bitmap marks a leaf used **before** execution; SDK durably reserves before signing (D-26) | Low      |
| Cross-vault / cross-chain / cross-keyset replay | Tweak binds chainId, vault, keysetId, leafIndex; digest includes the EIP-712 domain (tests)        | Low      |
| Multi-target attacks on the hash chains         | Per-chain, per-step domain-separated tweakable hash (CRYPTO.md)                                    | Low      |
| Checksum manipulation (incrementing digits)     | Standard WOTS checksum over 64 message digits; tampered-vector tests                               | Low      |
| Merkle second preimage (leaf ↔ node confusion)  | 0x00 / 0x01 prefixes; positional tree                                                              | Low      |
| Weak seed generation                            | CSPRNG (`crypto.getRandomValues` / node crypto); 32-byte seeds                                     | Low      |
| Quantum attack on keccak256                     | Grover gives about 2^128 for 256-bit preimages; WOTS+ security degrades gracefully                 | Accepted |
| Implementation mismatch between TS and Solidity | 76 cross vectors, FFI fuzz, on-chain digest cross-check before signing (D-28)                      | Low      |

### 4.2 AgentVault

| Threat                                              | Mitigation                                                                                    | Residual |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------- | -------- |
| Agent spends above limits                           | maxPerTx + conservative rolling 24 h buckets per token; invariant `dailyLimitNeverExceeded`   | Low      |
| Agent calls an arbitrary contract or function       | target+selector allowlist; native transfers need selector 0 or `allowAnyNativeRecipient`      | Medium¹  |
| Hidden token outflows (approve, transferFrom, etc.) | ERC-20 transfer/approve/increaseAllowance/transferFrom amounts metered                        | Medium¹  |
| Reentrancy via target call                          | `nonReentrant`; leaf marked before the call; no state relied upon after the external call     | Low      |
| Relayer gas griefing (call with too little gas)     | `gasleft() <= gasBefore/63` check reverts the whole op (`InsufficientGas`)                    | Low      |
| Failed target call keeps limits consumed            | Spend accounting rolled back on failure; leaf stays burned (D-x)                              | Low      |
| Relayer overcharges                                 | fee ≤ signed `maxRelayerFee` and ≤ policy `maxRelayerFee`                                     | Low      |
| Guardian moves funds                                | Guardian may only call `freeze`; invariant `guardianCannotMoveFunds`                          | Low      |
| Owner keyset exhausted                              | Last owner leaf can only rotate the owner keyset                                              | Low      |
| delegatecall / upgrade takeover                     | No delegatecall, not upgradeable, initializer callable once by the factory only               | Low      |
| Self-call to bypass owner checks                    | `SelfCall` revert for agent and owner calls targeting the vault                               | Low      |
| Front-running a signed op                           | Anyone may submit; the outcome is identical (op fully signed); only the fee recipient changes | Low      |
| Deadline / expiry abuse                             | Signed deadline; policy expiry; sequencer timestamp trusted                                   | Low      |

¹ The policy cannot understand arbitrary protocols. An allowlisted DEX router or lending pool
can move value in ways the vault does not meter (D-12). Owners must allowlist only what they
understand; the UI and docs say so.

### 4.3 VaultFactory and fees

| Threat                                        | Mitigation                                                                                               | Residual |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------- | -------- |
| Vault address squatting / front-run creation  | CREATE2 salt = keccak(creator, salt); keysets bound to the predicted address                             | Low      |
| Fee admin raises fees or redirects recipients | Hard-coded caps (0.01 ETH create, 0.005 ETH refill, split bounds); 48 h timelock owner                   | Low      |
| Refill fee drains a nearly empty vault        | Owner signs `maxFee`; refill reverts if the vault cannot pay. Revert reason is generic (see AUDIT_SCOPE) | Low      |
| Registry stake theft / reward manipulation    | Pull-based claims, CEI, 7-day unstake delay, `nonReentrant`                                              | Low      |
| TVL risk during launch                        | Guarded launch: per-vault native balance cap and vault-count cap (factory owner)                         | Medium   |

### 4.4 SDK, key files and state

| Threat                                  | Mitigation                                                                                  | Residual |
| --------------------------------------- | ------------------------------------------------------------------------------------------- | -------- |
| Key file stolen                         | AES-256-GCM + scrypt N=2^17, passphrase ≥ 12 chars; metadata bound as AAD                   | Medium²  |
| Two processes sign with the same leaf   | Exclusive lock (O_EXCL / Web Locks); atomic reservation; crash tests (SIGKILL)              | Low      |
| State file lost or restored from backup | Bitmap sync from chain before every op; leaves signed but never mined are a residual risk   | Medium³  |
| Same key file used on two machines      | Documented as forbidden; lock is per-host only                                              | Medium³  |
| Malicious RPC lies about state          | Digest computed locally and compared with the vault; a lying RPC can cause DoS, not forgery | Low      |

² A stolen agent file plus passphrase allows spending within the policy until the owner revokes.
³ If a signed operation was never broadcast and the state is lost, re-signing that leaf for a
different message creates two signatures for one leaf. The SDK never releases a reserved leaf, but
restoring an old state file defeats this. Recovery guidance: refill to a new keyset (RECOVERY.md).

### 4.5 Relayer

| Threat                           | Mitigation                                                                            | Residual |
| -------------------------------- | ------------------------------------------------------------------------------------- | -------- |
| Hot-wallet drain via failing ops | Simulation before accept and before send; factory-registered vaults only (D-31, D-32) | Low      |
| Spam / DoS                       | IP and per-vault rate limits, size and gas caps, API keys optional (D-35)             | Medium   |
| Hot key theft                    | Mode-600 file, container read-only, small float, balance alerts (D-33)                | Medium   |
| Censorship                       | Users can switch relayers or submit directly with any wallet                          | Low      |

### 4.6 MCP server (agent side)

| Threat                                   | Mitigation                                                                             | Residual |
| ---------------------------------------- | -------------------------------------------------------------------------------------- | -------- |
| Prompt injection makes the agent pay out | Bounded by the on-chain policy (limits, allowlist); no owner operations exposed        | Medium⁴  |
| Secrets leak into model context or logs  | Passphrase/key path only from env; redacted from every output; owner key files refused | Low      |
| Concurrent tool calls reuse a leaf       | Serialised signing tools plus the state manager lock                                   | Low      |

⁴ This is the core design point: policy limits are the blast radius of a compromised agent.

### 4.7 Web dashboard

| Threat                                 | Mitigation                                                                               | Residual |
| -------------------------------------- | ---------------------------------------------------------------------------------------- | -------- |
| Malicious JS (hosting/supply chain)    | Static export, CSP without third-party origins, lockfile, CI; run locally for high value | Medium   |
| Phishing clone of the site             | Users verify the domain; owner keys never needed for viewing                             | Medium   |
| User loses owner backup                | Create blocked until backup downloaded and confirmed (D-38)                              | Low      |
| XSS through on-chain data (event args) | React escaping; no `dangerouslySetInnerHTML`                                             | Low      |

### 4.8 Chain and infrastructure (out of QKEY's control)

- Robinhood Chain sequencer, ArbOS, settlement layer and bridges use ECDSA and their own trust
  assumptions. A CRQC able to break ECDSA could attack the chain itself; QKEY cannot prevent that.
- Sequencer censorship or reorgs: deadlines limit stale operations; no other mitigation.
- ERC-20 tokens held by vaults have their own admin and upgrade risks.

## 5. Explicit non-goals

- Making Robinhood Chain or the relayer quantum-resistant.
- Protecting an owner whose device and passphrase are both compromised.
- Understanding the semantics of arbitrary allowlisted protocols.
- Recovering lost owner keys (there is deliberately no backdoor).

## 6. Open items before mainnet

- Independent audit of `src/` (scope in AUDIT_SCOPE.md) and of the WOTS+ construction.
- Testnet soak with real relayer traffic (TESTNET_REPORT.md).
- Bug bounty and an incident runbook drill (INCIDENT_RUNBOOK.md).
