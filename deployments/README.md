# Deployments

`testnet.json` / `mainnet.json` are written by `packages/contracts/script/Deploy.s.sol` and are
committed. `local*.json` files (anvil runs) are gitignored.

**Mainnet is deployed** (`mainnet.json`, report in `docs/MAINNET_REPORT.md`). Mainnet (Elysium, chain 99901) is the launch target; the public testnet phase was skipped by owner
decision (D-41). Follow `docs/MAINNET_CHECKLIST.md` for the mainnet deployment. The testnet
commands below remain for optional experiments.

Testnet deployment (Elysium testnet, chain 99801, optional):

```bash
cd packages/contracts
QKEY_ADMIN=<safe-or-admin-address> QKEY_DEPLOYMENTS_FILE=../../deployments/testnet.json \
forge script script/Deploy.s.sol --rpc-url https://testnet-rpc.elysium.kinetiq.xyz \
  --account <foundry-keystore-name> --broadcast
```

Then run the lifecycle check (needs about 0.05 testnet HYPE on the payer):

```bash
QKEY_DEPLOYMENTS_FILE=../../deployments/testnet.json \
QKEY_E2E_RPC_URL=https://testnet-rpc.elysium.kinetiq.xyz \
QKEY_E2E_KEY_FILE=/secure/path/testnet.key pnpm --filter @qey/sdk e2e
```

Mainnet: see `docs/MAINNET_CHECKLIST.md`. Never run without written approval from the owner.
