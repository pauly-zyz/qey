# Mainnet checklist (Elysium, chain 99901)

**No mainnet deployment happens without the project owner's explicit, written approval.** The deploy
script refuses chain 99901 unless `QKEY_CONFIRM_MAINNET=I_HAVE_OWNER_APPROVAL` is set, the admin
is a contract (multisig), the guarded-launch caps are finite, and no test token is deployed.

## A. Decisions the owner must make (blocking)

- [ ] $QKEY: supply, allocation, vesting and launch venue (`docs/TOKENOMICS.md`, [ISI OLEH CHOKY]).
      The token is NOT deployed by `Deploy.s.sol` on mainnet; `FeeManager.setQeyPricing` is a
      timelocked call made later.
- [ ] Fees: create fee and refill fee in HYPE (hard caps 2 HYPE / 1 HYPE), $QKEY discount (max 50 %).
- [ ] Fee recipients: treasury address and buyback/burn receiver.
- [ ] Multisig signers and threshold (recommended: Safe, 3-of-5, hardware wallets, signers in
      different locations).
- [ ] Guarded-launch caps: max HYPE per vault (script allows at most 100) and max number of vaults.
- [ ] Auditor selected and audit completed (scope: `docs/AUDIT_SCOPE.md`); all high/medium findings fixed.
- [ ] Domain for the dashboard and relayer (for example `app.<domain>` and `relayer.<domain>`).
- [ ] Bug bounty program (platform, rewards) and a security contact address.
- [ ] Legal review of token and fee mechanics for the target jurisdictions.

## B. Before deployment

- [ ] **No public testnet phase** (owner decision 2026-12-07, D-41 in `docs/SECURITY.md`). The
      substitutes below are mandatory instead:
  - [ ] Full deploy + e2e lifecycle on an anvil **fork of Elysium mainnet** (real mainnet state),
        output attached to the release notes:
        `anvil --fork-url https://rpc.elysium.kinetiq.xyz --chain-id 31337`, then the local devnet
        commands in `docs/QUICKSTART_DEV.md` against `http://127.0.0.1:8545`. (The fork gets its own
        chain ID so the e2e script, which refuses chain 99901, can run; the mainnet guards are
        covered by `test/Deploy.t.sol`.)
  - [ ] Relayer run against the mainnet fork for at least 24 h with the e2e traffic replayed.
  - [ ] Launch caps for the first 30 days kept deliberately low (recommended: at most 1 HYPE per
        vault and 50 vaults) and raised only after the post-deploy smoke test (section D) and a
        quiet period.
- [ ] Re-confirm network facts from the official Kinetiq docs on deployment day: chain ID 99901,
      RPC, explorer, ArbOS version supports `cancun` opcodes (PUSH0, MCOPY, TSTORE).
- [ ] Safe multisig created on Elysium mainnet (Safe 1.3.0 L2 singleton and proxy factory exist at
      the canonical addresses; verify on the explorer). Record the address in `QKEY_ADMIN`.
- [ ] Deployer: fresh hardware-wallet account, funded with about 0.05 HYPE (dry-run estimate 12.9 M
      gas; check the current gas price). It has no privileges after deployment.
- [ ] Release commit tagged; CI green on that commit; audit report references the same commit.
- [ ] Dry run against mainnet state (no `--broadcast`), output reviewed by two people.

## C. Deployment command (requires owner approval, run by the owner)

```bash
cd packages/contracts
export QKEY_ADMIN=<SAFE_ADDRESS> QKEY_TREASURY=<TREASURY> QKEY_BUYBACK_RECEIVER=<BUYBACK>
export QKEY_CREATE_FEE_WEI=<FEE> QKEY_REFILL_FEE_WEI=<FEE> QKEY_RELAYER_MIN_STAKE_WEI=<STAKE>
export QKEY_MAX_VAULT_BALANCE_WEI=<CAP> QKEY_MAX_VAULTS=<N> QKEY_TIMELOCK_DELAY=172800
export QKEY_DEPLOY_TEST_TOKEN=false QKEY_DEPLOYMENTS_FILE=../../deployments/mainnet.json
# 1. dry run (no broadcast):
forge script script/Deploy.s.sol --rpc-url https://rpc.elysium.kinetiq.xyz --ledger --sender <DEPLOYER>
# 2. only after written approval:
QKEY_CONFIRM_MAINNET=I_HAVE_OWNER_APPROVAL \
forge script script/Deploy.s.sol --rpc-url https://rpc.elysium.kinetiq.xyz --ledger --sender <DEPLOYER> --broadcast --slow
```

## D. Right after deployment

- [x] Verify every contract on the explorer: done 2026-12-07 with
      `forge verify-contract <addr> <path:Name> --chain-id 99901 --verifier blockscout --verifier-url https://elysium.kinetiq.xyz/explorer/api/ --constructor-args <abi-encoded>`.
- [ ] Check on-chain: `FeeManager.owner() == timelock`, `FeeManager.factory() == VaultFactory`,
      `VaultFactory.owner() == Safe`, timelock `getMinDelay() >= 172800`, the proposer/executor role
      is held by the Safe only, and the deployer holds no role.
- [ ] Commit `deployments/mainnet.json`.
- [ ] Relayer: mainnet config (`apps/relayer/deploy/`), hot wallet funded with a small float,
      alert webhook tested, `/v1/health` monitored.
- [ ] Web: set `NEXT_PUBLIC_ELYSIUM_*` to mainnet values and `NEXT_PUBLIC_QKEY_FACTORY` in Vercel
      (already set to mainnet chain parameters in `vercel.json`).
- [ ] Smoke test on mainnet with tiny amounts (replaces the testnet run): create a vault from the
      dashboard, fund 0.01 HYPE, one agent transfer through the relayer, one over-limit attempt
      (must be rejected), refill, freeze + unfreeze, withdraw everything. Record transaction hashes
      in `docs/MAINNET_REPORT.md`.
- [ ] Publish addresses and the audit report; announce the guarded-launch caps.

## E. Raising caps (after a stable period)

The Safe calls `VaultFactory.setGuardedLaunch(maxVaultNativeBalance, maxVaults)` directly
(no timelock, so caps can also be lowered quickly in an incident). Fee changes go through the
timelock: Safe → `TimelockController.schedule(...)` → wait 48 h → `execute(...)`.

```bash
cast calldata "setGuardedLaunch(uint256,uint256)" <newCapWei> <newMaxVaults>
cast calldata "setFees(uint256,uint256)" <createWei> <refillWei>   # target: FeeManager, via timelock
```
