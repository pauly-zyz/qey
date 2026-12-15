# Thread: mainnet guarded launch

1/
AI agents are getting wallets. Most of them get a normal private key: one leak and everything goes.

We built something different: QKEY. Quantum keys for AI agents. Now live on Robinhood Chain mainnet, guarded launch. 🧵

2/
In a QKEY Agent Vault, your agent holds no reusable private key.
It holds a set of one-time, hash-based keys (WOTS+). Each transaction uses one fresh key and burns it forever.

3/
Every agent transaction must also pass YOUR policy, enforced by the vault contract:
• max per transaction
• rolling 24 h limit per token
• allowlist of contracts and functions
• expiry date
• relayer fee cap

4/
If the agent gets prompt-injected or compromised, the damage is capped by the policy.
If something looks wrong, a guardian can freeze the vault and the owner can revoke the keys.

5/
Why hash-based? A large enough quantum computer could break ECDSA. Hash-based signatures hold up much better.

Honest scope: QKEY protects fund authorization inside the vault. Robinhood Chain itself and the relayer still use ECDSA. Nobody can claim "100% quantum-proof" today, and we don't.

6/
For builders:
• TypeScript SDK
• MCP server: plug it into Claude and other MCP-capable agents (qkey_status, qkey_transfer, qkey_call, qkey_simulate, qkey_history)
• your own relayer, or ours

7/
Status: unaudited, guarded launch with deposit caps. Start small.
Try it: [ISI OLEH CHOKY: link dashboard]
Docs: [ISI OLEH CHOKY: link docs]
