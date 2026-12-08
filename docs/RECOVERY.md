# Recovery guide

QKEY has **no backdoor**: nobody, including the QKEY team, can recover your keys or your funds.

## Owner backup

| Situation                                   | What to do                                                                                                                                                     |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lost the backup file, still have a copy     | Use the copy. Make a second copy now.                                                                                                                          |
| Lost the passphrase but the browser is open | Keys are in memory only for that tab: immediately rotate the owner keyset or withdraw everything.                                                              |
| Lost both                                   | The vault cannot be managed. The agent keeps working within its policy until its keys or the policy expiry run out. Policy expiry is your safety net: set one. |
| Backup may be stolen                        | Rotate the owner keyset now (new backup), or withdraw to a new vault.                                                                                          |
| Owner keys nearly exhausted                 | Rotate before the last key: the last owner key can only be used for rotation.                                                                                  |

## Agent key file

| Situation                                  | What to do                                                                                                                             |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Agent key file or passphrase lost          | Refill: a new agent keyset replaces the old one.                                                                                       |
| Agent host compromised                     | Guardian freeze or owner pause → revoke the keyset → refill on a clean host.                                                           |
| State file (`*.state.json`) lost/corrupted | The SDK resyncs used keys from the chain. To be safe after a crash during signing, refill rather than continue with the same key file. |
| "digest mismatch" / wrong vault errors     | The key file belongs to another vault or chain; check the configuration.                                                               |

## Why "refill instead of continuing"

A one-time key that signed an operation which never reached the chain is invisible on-chain. If
the local state is lost, the SDK might sign again with that key, and two signatures with one
WOTS+ key can let an attacker forge a third. The SDK never reuses a reserved key while its state
file exists. If the state file is lost, the safe move is a fresh keyset.

## Frozen vault

Only an owner key can unfreeze (dashboard → Manage vault → Unfreeze). Investigate first: the
guardian froze it for a reason.
