# Source verification: Robinhood Chain mainnet

**Status (2026-12-16): all four contracts are verified on Blockscout.** RelayerRegistry is a
partial match (metadata hash only). The files below stay for reproducibility.

The explorer API (`robinhoodchain.blockscout.com`) answers the build environment with a bot
challenge, so verification has to be done from a normal browser or computer. Everything needed is
here: compiler **v0.8.28+commit.7893614a**, optimizer on, 200 runs, EVM version **cancun**, no
via-IR.

**Option A, browser (no tools needed).** For each contract below open
`https://robinhoodchain.blockscout.com/address/<address>/contract-verification`, choose
**Solidity (Standard JSON input)**, compiler `v0.8.28+commit.7893614a`, upload the matching
`*.standard-input.json`, and paste the constructor arguments from `args.txt` (4th column) if asked.

**Option B, Foundry.** From `packages/contracts`: `../../deployments/verification/robinhood-mainnet/verify.sh`.

| Contract           | Address                                      | File                                     |
| ------------------ | -------------------------------------------- | ---------------------------------------- |
| VaultFactory       | `0x7C6001AA1a7fFd59B43549AaCe04f5b5d2ef6375` | `VaultFactory.standard-input.json`       |
| FeeManager         | `0x0E25F58dB07025d161eb2C24AA14706797C83112` | `FeeManager.standard-input.json`         |
| RelayerRegistry    | `0x173A2fc72313A0015738A3C0Dd45d183DE778616` | `RelayerRegistry.standard-input.json`    |
| TimelockController | `0xE1FF94b29Ca071B445fb26Aa67c42F5a7c820BBF` | `TimelockController.standard-input.json` |

Vaults created by the factory share the `AgentVault` bytecode; Blockscout usually matches them
once the factory is verified.
