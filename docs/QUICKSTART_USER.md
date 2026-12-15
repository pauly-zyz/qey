# Quickstart for vault owners

Network: Robinhood Chain mainnet (chain 4663), guarded launch with deposit caps. QKEY is unaudited: start
with small amounts.

## 1. Before you start

- A browser wallet (for example MetaMask or Rabby) with a little ETH. It only **pays gas**;
  it never controls the vault.
- Two strong passphrases (at least 12 characters): one for the **owner backup**, one for the
  **agent key file**. Store them in a password manager.

## 2. Create a vault

1. Open the dashboard → **Create vault** → **Connect wallet**.
2. Pick key counts. Owner keys are used for owner actions, and the last one is reserved for
   rotation. Agent keys: one per agent transaction (16–1,024).
3. Optional guardian: an address that can only **freeze** the vault, for example your phone wallet.
4. Set the policy:
   - ETH max per transaction and daily limit (rolling 24 h);
   - ERC-20 limits, if the agent may spend tokens;
   - allowlist: recipients (`native`) and contract functions (for example `transfer(address,uint256)`);
   - expiry and maximum relayer fee.
5. **Generate keys in browser** → **Download encrypted owner backup** → tick the confirmation →
   **Create vault**. The create button stays disabled until the backup is saved.
6. **Download agent key file** and hand it, with its passphrase, to your agent (MCP server or SDK).
7. Send ETH or tokens to the vault address.

## 3. Day to day

- **Manage vault** shows balance, agent keys left, remaining daily limit and history.
- Below 20 % agent keys left: **Refill** (needs the owner backup). Give the agent the new key file.
- Something wrong? Freeze (guardian) or pause the policy / revoke the agent keyset (owner), then
  investigate. Unfreezing needs an owner key.
- **Withdraw** moves funds out with an owner key.

## 4. Keep safe

- Keep the owner backup offline, in two places, separate from its passphrase.
- Never give the owner backup to an agent. The MCP server refuses owner key files.
- Use a key file on one machine only. Copying an agent key file to two machines risks key reuse.
- See [RECOVERY.md](RECOVERY.md) and [FAQ.md](FAQ.md).
