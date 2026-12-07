# Deployments

`testnet.json` / `mainnet.json` are written by `packages/contracts/script/Deploy.s.sol` and are
committed. `local*.json` files (anvil runs) are gitignored.

Testnet deployment (Elysium testnet, chain 99801):

```bash
cd packages/contracts
QEY_ADMIN=<safe-or-admin-address> QEY_DEPLOYMENTS_FILE=../../deployments/testnet.json \
forge script script/Deploy.s.sol --rpc-url https://testnet-rpc.elysium.kinetiq.xyz \
  --account <foundry-keystore-name> --broadcast
```

Then run the lifecycle check (needs about 0.05 testnet HYPE on the payer):

```bash
QEY_DEPLOYMENTS_FILE=../../deployments/testnet.json \
QEY_E2E_RPC_URL=https://testnet-rpc.elysium.kinetiq.xyz \
QEY_E2E_KEY_FILE=/secure/path/testnet.key pnpm --filter @qey/sdk e2e
```

Mainnet: see `docs/MAINNET_CHECKLIST.md`. Never run without written approval from the owner.
