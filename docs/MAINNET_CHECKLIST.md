# Mainnet checklist (Robinhood Chain, chain 4663)

**No mainnet deployment happens without the project owner's explicit, written approval.** The deploy
script refuses chain 4663 unless `QKEY_CONFIRM_MAINNET=I_HAVE_OWNER_APPROVAL` is set, the admin
is a contract (multisig), the guarded-launch caps are finite, and no test token is deployed.

## A. Decisions the owner must make

- [x] Launch network: Robinhood Chain mainnet (D-49, 2026-12-15).
- [x] Fees: 0.0005 ETH per vault, 0.00025 ETH per refill (hard caps 0.01 / 0.005 ETH).
- [x] Guarded-launch caps: 0.1 ETH per vault, 100 vaults.
- [x] Admin Safe owner: `0x4b08C1DbE28e4e260037299e8cb4B34c7FBe2195` (1-of-1 at launch; add signers).
- [ ] $QKEY: supply, allocation, vesting and launch venue (`docs/TOKENOMICS.md`, [ISI OLEH CHOKY]).
      The token is NOT deployed by `Deploy.s.sol` on mainnet; `FeeManager.setQkeyPricing` is a
      timelocked call made later.
- [ ] Multisig signers and threshold (recommended: 3-of-5, hardware wallets).
- [ ] Auditor selected and audit completed (scope: `docs/AUDIT_SCOPE.md`).
- [ ] Bug bounty program and a security contact address.
- [ ] Legal review of token and fee mechanics for the target jurisdictions.

## B. Before deployment

- [x] Network facts verified on the public RPCs and explorers (2026-12-15, `config/networks.json`):
      chain ID 4663, ArbOS 61 (Cancun opcodes PUSH0/MCOPY/TSTORE work), Safe 1.3.0 / 1.4.1,
      Multicall3, CREATE2 deployer and EntryPoints present, explorer `robinhoodchain.blockscout.com`.
- [x] Full rehearsal on an anvil **fork of Robinhood Chain mainnet** with chain ID 4663 (real
      mainnet state and the mainnet guards): Safe via `script/create-safe.sh`, `Deploy.s.sol` with
      the launch parameters, SDK lifecycle e2e, relayer + MCP e2e and the dashboard Playwright e2e
      all passed (`PROGRESS.md`, 2026-12-15).
- [x] Re-check gas price and RPC on deployment day (0.02 gwei).
- [x] Deployer: fresh account, funded with about 0.002 ETH on Robinhood Chain (rehearsal used
      about 0.0001 ETH for the Safe and all contracts). It has no privileges after deployment.

## C. Deployment commands (requires owner approval)

```bash
cd packages/contracts
export RPC=https://rpc.mainnet.chain.robinhood.com
# 1. Admin Safe (prints its address):
RPC_URL=$RPC SAFE_OWNERS=0x4b08C1DbE28e4e260037299e8cb4B34c7FBe2195 script/create-safe.sh --account <deployer>
# 2. System, with the launch parameters from .env.example:
export QKEY_ADMIN=<SAFE> QKEY_CREATE_FEE_WEI=500000000000000 QKEY_REFILL_FEE_WEI=250000000000000
export QKEY_RELAYER_MIN_STAKE_WEI=100000000000000000 QKEY_MAX_VAULT_BALANCE_WEI=100000000000000000
export QKEY_MAX_VAULTS=100 QKEY_TIMELOCK_DELAY=172800 QKEY_DEPLOY_TEST_TOKEN=false
export QKEY_DEPLOYMENTS_FILE=../../deployments/robinhood-mainnet.json
forge script script/Deploy.s.sol --rpc-url $RPC --account <deployer>            # dry run
QKEY_CONFIRM_MAINNET=I_HAVE_OWNER_APPROVAL \
forge script script/Deploy.s.sol --rpc-url $RPC --account <deployer> --broadcast --slow
```

## D. Right after deployment

- [x] Verify every contract on Blockscout (done 2026-12-16, see `docs/MAINNET_REPORT.md`):
      `forge verify-contract <addr> <path:Name> --chain-id 4663 --verifier blockscout --verifier-url https://robinhoodchain.blockscout.com/api/ --constructor-args <abi-encoded>`.
- [x] Check on-chain: `FeeManager.owner() == timelock`, `FeeManager.factory() == VaultFactory`,
      `VaultFactory.owner() == Safe`, timelock `getMinDelay() >= 172800`, proposer/executor roles
      held by the Safe only, the deployer holds no role.
- [x] Commit `deployments/robinhood-mainnet.json` (the website reads it).
- [ ] Relayer: mainnet config (`apps/relayer/deploy/`), hot wallet with a small ETH float.
- [x] Smoke test with tiny amounts (0.0003 ETH; relayer step covered by the fork e2e): create a vault, fund 0.01 ETH, one agent transfer, one
      over-limit attempt (must be rejected), refill, freeze + unfreeze, withdraw everything. Record
      transaction hashes in `docs/MAINNET_REPORT.md`.

## E. Raising caps (after a stable period)

The Safe calls `VaultFactory.setGuardedLaunch(maxVaultNativeBalance, maxVaults)` directly
(no timelock, so caps can also be lowered quickly in an incident). Fee changes go through the
timelock: Safe → `TimelockController.schedule(...)` → wait 48 h → `execute(...)`.

```bash
cast calldata "setGuardedLaunch(uint256,uint256)" <newCapWei> <newMaxVaults>
cast calldata "setFees(uint256,uint256)" <createWei> <refillWei>   # target: FeeManager, via timelock
```
