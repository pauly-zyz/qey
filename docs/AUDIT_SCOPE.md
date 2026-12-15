# Audit scope

Repository: `pauly-zyz/qey`, branch `claude/affectionate-dirac-u3z9hh`; the commit is fixed when
the audit is booked. Solidity 0.8.28 (`^0.8.24`), EVM `cancun`, optimizer 200 runs,
OpenZeppelin Contracts v5.7.0. Target chain: Robinhood Chain (Arbitrum Orbit, ArbOS 61, chain 4663).

## In scope (priority order)

| File                             | nSLOC | Notes                                                     |
| -------------------------------- | ----: | --------------------------------------------------------- |
| `src/crypto/WOTS.sol`            |    52 | Assembly WOTS+ public-key recovery (critical)             |
| `src/crypto/KeysetMerkle.sol`    |    38 | Prefixed positional Merkle tree                           |
| `src/crypto/WotsAuth.sol`        |    20 | Glue: digest → WOTS → Merkle root                         |
| `src/libraries/OperationLib.sol` |    49 | EIP-712-style operation digest                            |
| `src/libraries/Policy.sol`       |   136 | Limits, rolling window, allowlist, ERC-20 decoding        |
| `src/AgentVault.sol`             |   343 | Core wallet: agent/owner ops, leaf bitmap, fees, freeze   |
| `src/VaultFactory.sol`           |    65 | CREATE2 deployment, guarded-launch caps                   |
| `src/fees/FeeManager.sol`        |   187 | Fees, caps, split, distribution                           |
| `src/fees/RelayerRegistry.sol`   |   167 | Staking, rewards, unstake delay                           |
| `src/fees/TimelockOwned.sol`     |    27 | Timelock ownership enforcement                            |
| `script/Deploy.s.sol`            |     – | Deployment wiring and mainnet guards (review recommended) |

Total ≈ 1,084 nSLOC. Out of scope: `src/token/QKEYToken.sol` (testnet only), tests, TypeScript
packages (a separate review of `packages/sdk/src/crypto`, `keyfile.ts` and `state/` is
recommended).

## Specification and prior work

- `docs/CRYPTO.md`: normative WOTS+ / Merkle / digest specification with a gas table.
- `docs/SECURITY.md`: decision log D-0..D-40 and Slither triage (0 open findings).
- `docs/THREAT_MODEL.md`: assets, actors, threats, residual risks.
- Tests: 103 Foundry tests (unit, fuzz, 5 invariants, 76 cross-implementation vectors, FFI fuzz),
  99.8 % line coverage on `src/`, long fuzz campaign results in `TESTNET_REPORT.md`.

## Key properties to verify

1. A leaf can never authorize two operations; it is marked used before any external call.
2. No signature is valid across chains, vaults, keysets or leaf indices.
3. The WOTS+ verifier rejects every malformed or tampered signature and never reads out of bounds.
4. The agent can never exceed maxPerTx or the rolling 24 h limit per token, including through
   failed calls, reentrancy or batching within one block.
5. A frozen vault rejects all agent operations; the guardian can do nothing but freeze.
6. Relayer reimbursement never exceeds min(signed cap, policy cap).
7. Fee parameters cannot exceed hard-coded caps; admin actions are timelocked for at least 48 h.
8. Registry stake accounting is conservative; no reward can be claimed twice.

## Known issues and questions for auditors

- The policy meters only native value and standard ERC-20 selectors (D-12); allowlisted protocols
  can move value unmetered.
- Relayer fees are not counted toward the ETH daily limit (D-13); bounded by `maxRelayerFee`.
- A refill whose fee exceeds the vault balance reverts with a generic error (found in e2e testing).
  A descriptive custom error is a candidate improvement.
- Rolling-window conservativeness: 13 × 2 h buckets may block spends earlier than an exact window.
- `block.timestamp` from the Robinhood Chain sequencer is trusted for deadlines, buckets and expiry.
- Gas: worst-case verification is about 158k gas; a full agent transaction averages about 232k gas
  (e2e on anvil).
