# Single posts / explainers

## What is a one-time key?

A WOTS+ key can sign exactly one message. QKEY gives your agent a keyset of up to 1,024 of them
under one Merkle root. The vault marks every used key on-chain. Reuse is impossible, not just
discouraged.

## Policy = blast radius

Your agent can be wrong. Your agent can be tricked. With QKEY, the worst case is written in the
policy you set: limits, allowlist, expiry. Nothing more can leave the vault.

## Keys run out on purpose

When the keyset is used up, the agent stops until you refill. A natural checkpoint for a human
in the loop.

## Honest limitations

QKEY ≠ "quantum-proof chain". What is hash-based: authorization of funds in the vault. What is
still ECDSA: Robinhood Chain, the relayer, the optional guardian. We say it plainly because it matters.
