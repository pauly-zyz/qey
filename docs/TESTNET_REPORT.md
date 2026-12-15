> **Archived.** Elysium testnet results from before the move to Robinhood Chain (D-49).

# Testnet report

Date: 2026-12-07. Network: Elysium testnet (chain 99801, `https://testnet-rpc.elysium.kinetiq.xyz`,
confirmed with `eth_chainId` = `0x185d9`).

## Status

| Item                                              | Status                                                     |
| ------------------------------------------------- | ---------------------------------------------------------- |
| Deploy script (`script/Deploy.s.sol`)             | Done; tested in Foundry (3 tests incl. mainnet guards)     |
| Dry run against live testnet state (no broadcast) | ✅ passed: 12.9 M gas total, about 0.0026 HYPE at 0.2 gwei |
| Full deploy + e2e on an anvil **fork of testnet** | ✅ all steps passed (below)                                |
| Broadcast to the public testnet                   | ⏭️ skipped by owner decision (D-41)                        |
| `deployments/testnet.json`                        | ⏭️ not produced                                            |
| Explorer verification                             | procedure below, applied to mainnet instead                |

On 2026-12-07 the project owner decided to skip the public testnet and launch directly on
mainnet behind a guarded launch (D-41 in `SECURITY.md`). The fork results below remain valid
evidence; the mainnet-fork run, launch caps and smoke test that replace the public testnet are
listed in `MAINNET_CHECKLIST.md`.

## E2E lifecycle (anvil fork of Elysium testnet, real testnet state)

Script: `pnpm --filter @qey/sdk e2e` (`packages/sdk/scripts/e2e.ts`). Fees configured as on
testnet: create 0.01 HYPE, refill 0.005 HYPE. Agent keyset of 16 keys, owner keyset of 16 keys.

| Step                                                          | Result                                                     |
| ------------------------------------------------------------- | ---------------------------------------------------------- |
| Create vault through the factory (CREATE2, predicted address) | ✅ 3,435,808 gas (deploys a full vault)                    |
| Fund vault with 0.02 HYPE                                     | ✅                                                         |
| 16 agent transfers until the keyset is exhausted              | ✅ average 234,319 gas, max 288,290 gas per transaction    |
| 17th transfer                                                 | ✅ rejected locally: "no unused keys left" (no key burned) |
| Owner refill (new keyset #3, fee 0.005 HYPE paid by vault)    | ✅ agent transacts again with the new key file             |
| Over-limit transfer (3 × maxPerTx)                            | ✅ rejected locally **and** by the vault in simulation     |
| Guardian freeze                                               | ✅ agent rejected ("vault is frozen by the guardian")      |
| Owner unfreeze                                                | ✅ agent works again                                       |
| Owner withdraw of the full balance                            | ✅ vault balance 0                                         |
| Total cost to the payer (fees + gas + recipient payments)     | 0.024 HYPE                                                 |

Note: an anvil fork uses the live testnet state but executes with anvil's EVM, not ArbOS. Gas
on Elysium is charged as L2 execution gas plus an L1 (HyperEVM) data component. The public
testnet run will record the real costs.

Finding from the e2e run: a refill whose fee exceeds the vault balance reverts without a
descriptive reason. Behaviour is safe (nothing changes, the owner leaf is not consumed because
the transaction reverts), but the UX can be improved; listed in AUDIT_SCOPE.md.

## Hardening results

| Check                                  | Result                                                                        |
| -------------------------------------- | ----------------------------------------------------------------------------- |
| Line / branch coverage (`src/`)        | 99.81 % / 99.24 % (536/537 lines, 131/132 branches)                           |
| Unit + fuzz + invariant tests          | 106 Foundry tests passing                                                     |
| Long campaign (`FOUNDRY_PROFILE=deep`) | 5 invariants: 300–500 runs × depth 100 (30,000–50,000 calls each), 0 failures |
|                                        | WOTS sign/verify and tamper fuzz: 2,000 runs each, 0 failures                 |
| Slither 0.11.6                         | 0 findings (91 detectors; exclusions triaged in SECURITY.md)                  |
| TS tests                               | SDK 38, relayer 12, MCP 10, web 3 unit + 8 Playwright                         |

## Explorer verification procedure

The testnet explorer currently sits behind a bot checkpoint, so its API could not be probed from
CI. Two options, in order of preference:

1. If the explorer exposes a Blockscout-compatible API:
   `forge verify-contract <address> src/VaultFactory.sol:VaultFactory --verifier blockscout --verifier-url https://elysium.kinetiq.xyz/testnet-explorer/api --constructor-args $(cast abi-encode "constructor(address,address,uint256,uint256)" ...)`
2. Otherwise, upload the standard JSON input on the explorer's verify page:
   `forge verify-contract <address> <path:Contract> --show-standard-json-input > vf.json`
   (compiler 0.8.28, optimizer 200 runs, EVM cancun).

Contracts to verify: TimelockController, RelayerRegistry, FeeManager, VaultFactory, QKEYToken
(testnet only). Vaults are deployed by the factory with identical bytecode; verify one example
vault so that the others match.
