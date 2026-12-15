# Deployments

| File                       | Network                        | Status                                         |
| -------------------------- | ------------------------------ | ---------------------------------------------- |
| `robinhood-mainnet.json`   | Robinhood Chain mainnet (4663) | deployed 2026-12-15 (`docs/MAINNET_REPORT.md`) |
| `elysium-mainnet.json`     | Elysium mainnet (99901)        | archived (D-49); sources at commit e0a74ef     |
| `elysium-mainnet-e2e.json` | Elysium mainnet smoke test     | archived                                       |

Files are written by `packages/contracts/script/Deploy.s.sol`. `local*.json` files (anvil runs) are
gitignored. Mainnet deployment follows `docs/MAINNET_CHECKLIST.md` and needs written owner approval.

Optional testnet deployment (Robinhood Chain testnet, chain 46630):

```bash
cd packages/contracts
QKEY_ADMIN=<safe-or-admin-address> QKEY_DEPLOYMENTS_FILE=../../deployments/testnet.json \
forge script script/Deploy.s.sol --rpc-url https://rpc.testnet.chain.robinhood.com \
  --account <foundry-keystore-name> --broadcast
```

Lifecycle check (needs about 0.01 testnet ETH on the payer):

```bash
QKEY_DEPLOYMENTS_FILE=../../deployments/testnet.json \
QKEY_E2E_RPC_URL=https://rpc.testnet.chain.robinhood.com \
QKEY_E2E_KEY_FILE=/secure/path/testnet.key pnpm --filter @qey/sdk e2e
```
