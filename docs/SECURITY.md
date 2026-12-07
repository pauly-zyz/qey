# Security model and decisions

Every cryptographic or security-relevant decision is recorded here with its rationale.

## Scope and honest limitations

- **Quantum-resistant:** authorization of fund movements and admin actions inside an Agent Vault
  (WOTS+ one-time signatures under a Merkle root).
- **Not quantum-resistant:** Elysium's own transaction signing and consensus/settlement path, the
  parent chains it settles to, the relayer's gas-paying account, and the optional guardian (ECDSA,
  freeze-only by design). QEY must never be described as "100% quantum-proof".

## Decision log

| #   | Date       | Decision                                                                                                         | Rationale                                                                                                                        |
| --- | ---------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| D-0 | 2026-12-07 | Secrets (keys, seeds, keyset material) are never committed; `.env`, `keysets/`, `*.keyset.json` are gitignored.  | Repo contents are public-by-default risk; one-time keys leaking would allow forged authorization.                                |
| D-1 | 2026-12-07 | Network parameters are loaded from config/env, and marked unverified until confirmed from official Kinetiq docs. | A wrong chain ID breaks replay protection (signatures will be domain-bound to chain ID) and could send funds to the wrong chain. |
| D-2 | 2026-12-07 | The guardian role can only freeze; it can never move funds or change policy.                                     | Keeps the only ECDSA-controlled vault role strictly risk-reducing.                                                               |

## Pending decisions (Phase 1)

- Hash function (keccak256 for cheap on-chain verification vs. alternatives), WOTS+ parameters
  (n, w, len), tweakable-hash / address scheme, domain separation between agent and owner keysets,
  message binding (chain ID, vault address, nonce/leaf index), Merkle tree construction (leaf
  hashing, second-preimage protection).
