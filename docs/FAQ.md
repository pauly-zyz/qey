# FAQ

**Is QKEY quantum-proof?**
No, and no product on Robinhood Chain can honestly claim that today. QKEY makes **fund authorization inside
the vault** rely on hash-based one-time signatures (WOTS+), which known quantum algorithms do not
break efficiently. Robinhood Chain itself, its settlement layer, the relayer and the optional
guardian still use ECDSA.

**Why one-time keys?**
WOTS+ keys are secure for exactly one signature. QKEY gives the agent many of them (a keyset) under
one Merkle root, and the vault marks each used key in an on-chain bitmap so it can never be
accepted twice.

**What happens when the agent runs out of keys?**
It stops. The owner refills with a new keyset from the dashboard. The status output warns below 20 %.

**What can a compromised agent do?**
Only what the policy allows: up to the per-transaction and rolling 24 h limits, to allowlisted
targets, before the expiry. Freeze or revoke to stop it.

**What can the relayer do?**
Pay gas and submit your signed operations. It cannot change them and is reimbursed at most the
fee cap you signed and set in the policy. If it refuses service, use another relayer or submit
directly from any wallet.

**What can the guardian do?**
Only freeze the vault. Unfreezing needs an owner key.

**Who can upgrade or pause my vault?**
Nobody. Vaults are not upgradeable and have no admin. The factory owner (a multisig) can only cap
deposits into vaults and the creation of new vaults during the guarded launch.

**What does a transaction cost?**
Signature verification costs about 90k gas on average; a full agent transfer is about 230k gas.
At the Robinhood Chain gas price observed before launch (about 0.02 gwei) that is roughly 0.000005 ETH. The relayer fee is capped by your policy.

**Can I use one agent key file on two servers?**
No. Each machine would track used keys separately and could sign twice with the same key. Give
each agent its own vault or keyset.

**I lost my owner backup.**
Then nobody can refill, change the policy or withdraw. The agent can keep spending within the
policy until its keys or the expiry run out. See [RECOVERY.md](RECOVERY.md).

**Is the code audited?**
Not yet. The audit scope is in [AUDIT_SCOPE.md](AUDIT_SCOPE.md). Until the audit, keep amounts small; launch caps limit how much a vault can hold.
