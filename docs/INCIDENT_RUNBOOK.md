# Incident runbook

Roles: **Incident lead** (owner or delegate), **Safe signers**, **Relayer operator**,
**Comms**. Keep a timestamped log of every action in a private channel.

## Severity

| Level | Examples                                                                          | Response time |
| ----- | --------------------------------------------------------------------------------- | ------------- |
| SEV-1 | Funds being drained, signature forgery, critical contract bug actively exploited  | Immediate     |
| SEV-2 | Exploitable bug found (not yet used), relayer key compromised, dashboard tampered | < 4 h         |
| SEV-3 | Relayer outage, RPC outage, UI bug without fund risk                              | < 24 h        |

## Levers available (and their limits)

| Lever                                  | Who                    | Effect                                                    |
| -------------------------------------- | ---------------------- | --------------------------------------------------------- |
| `AgentVault.freeze()`                  | Each vault's guardian  | Stops that vault's agent operations; owner ops still work |
| Owner: pause policy / revoke keyset    | Each vault owner       | Stops the agent until the owner acts                      |
| Owner: withdraw                        | Each vault owner       | Moves funds out with an owner key                         |
| `VaultFactory.setGuardedLaunch(0, 0)`  | Safe (no timelock)     | Blocks new vaults and native ETH deposits (not ERC-20)    |
| Relayer: stop service / rotate key     | Relayer operator       | Stops relaying (users can still submit directly)          |
| Vercel: roll back / disable deployment | Web admin              | Stops serving a tampered or broken dashboard              |
| Fee changes                            | Safe via 48 h timelock | Not an emergency lever                                    |

There is **no** admin key that can pause or move funds in existing vaults. This is by design.
Protection of vault funds in an incident relies on owners and guardians acting.

## Playbooks

### 1. Contract vulnerability (SEV-1/2)

1. Confirm privately; do not discuss in public channels. Estimate affected vaults and value.
2. Safe: `setGuardedLaunch(0, 0)` to stop new exposure (signers on standby, pre-signed if possible).
3. Notify vault owners through all channels: "pause your agent (policy pause or revoke) and
   withdraw to a fresh address". Provide exact dashboard steps.
4. Notify guardians to freeze vaults they protect.
5. Contact the auditor and, if needed, a white-hat group. Prepare a fixed version and a migration
   guide (new factory, owners withdraw and re-create).
6. Post-mortem within 7 days.

### 2. Relayer hot wallet compromised (SEV-2)

1. Stop the relayer (`docker compose stop relayer`). The attacker can only spend the gas float;
   vault funds are not at risk (D-30).
2. Generate a new key, move the remaining float, update `RELAYER_PRIVATE_KEY_FILE`, restart.
3. Rotate API keys; review host access; publish a status update.

### 3. Dashboard tampered / supply-chain alert (SEV-2)

1. Roll back to the last known-good Vercel deployment or disable the domain.
2. Tell users not to enter owner passphrases until further notice; point them to running the
   dashboard locally from a verified commit.
3. Audit the dependency diff and the CI logs; rotate Vercel and GitHub tokens.

### 4. Agent misbehaving or compromised (single vault, owner-side)

1. Guardian `freeze()` or owner policy pause.
2. Owner revokes the agent keyset, reviews history, withdraws if needed.
3. Refill with a new keyset only after the agent host is clean.

### 5. Owner suspects key file theft

1. Rotate the owner keyset (`RotateOwnerKeyset`) from the remaining backup immediately.
2. Withdraw funds to a fresh vault if in doubt.

### 6. Chain / RPC / sequencer incident (SEV-3)

1. Check the Robinhood Chain status page and announcements. Nothing to do on-chain.
2. Relayer: pause submissions while the chain is unstable (pending ops expire via deadlines).

## Contacts (fill in)

- Incident lead: [ISI OLEH CHOKY]
- Safe signers: [ISI OLEH CHOKY]
- Auditor emergency contact: [ISI OLEH CHOKY]
- Robinhood Chain contact: [ISI OLEH CHOKY]
