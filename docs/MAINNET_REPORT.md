# Mainnet report: Robinhood Chain (chain 4663)

Deployed 2026-12-15 with the owner's approval (D-49). Machine-readable:
[`deployments/robinhood-mainnet.json`](../deployments/robinhood-mainnet.json); smoke test:
[`deployments/robinhood-mainnet-e2e.json`](../deployments/robinhood-mainnet-e2e.json). Explorer:
`https://robinhoodchain.blockscout.com`.

## Contracts

| Contract                        | Address                                      |
| ------------------------------- | -------------------------------------------- |
| VaultFactory                    | `0x7C6001AA1a7fFd59B43549AaCe04f5b5d2ef6375` |
| FeeManager                      | `0x0E25F58dB07025d161eb2C24AA14706797C83112` |
| RelayerRegistry                 | `0x173A2fc72313A0015738A3C0Dd45d183DE778616` |
| TimelockController (48 h)       | `0xE1FF94b29Ca071B445fb26Aa67c42F5a7c820BBF` |
| Admin Safe 1.3.0 L2 (1-of-1)    | `0x44CAC375c194d84664C7dfb2936a88959E00fcf8` |
| Safe owner (project owner)      | `0x4b08C1DbE28e4e260037299e8cb4B34c7FBe2195` |
| Deployer (no privileges, empty) | `0x27c73e441ce668fAb0AdE27Bb737AB2586f020Be` |

Block 138,448,096. Parameters: create fee 0.0005 ETH, refill fee 0.00025 ETH, guarded launch
0.1 ETH per vault and 100 vaults, relayer minimum stake 0.1 ETH, treasury = buyback receiver = Safe,
no test token. Compiler 0.8.28, optimizer 200 runs, EVM cancun. Deployment gas cost about
0.00018 ETH (Safe included).

## On-chain checks (all passed)

`FeeManager.owner() == RelayerRegistry.owner() == timelock`, `FeeManager.factory() == VaultFactory`,
`VaultFactory.owner() == Safe`, `VaultFactory.feeManager() == FeeManager`, caps `1e17` / `100`,
fees `5e14` / `2.5e14`, `getMinDelay() == 172800`; proposer, executor and canceller roles held by
the Safe only; `DEFAULT_ADMIN_ROLE` held by the timelock itself only; the deployer holds no role.

Note: the Safe owner address has an EIP-7702 delegation on Robinhood Chain (implementation
`0x1c08…a174`, a smart-account contract with `validateUserOp` / `isValidSignature`, probably set by
the owner's wallet app). A fork test showed incoming ETH stays on the address, so it is not a
sweeper. The Safe accepts the owner's normal ECDSA signatures.

## Smoke test (real mainnet, tiny amounts)

`pnpm --filter @qey/sdk e2e` with `QKEY_E2E_FUND=0.0003`, `QKEY_E2E_PER_TX=0.000005`, transfers sent
back to the payer. Vault `0x155862691f7B82aB1c101C9131025672d21667e0`:

| Step                                      | Result                           |
| ----------------------------------------- | -------------------------------- |
| Create vault                              | ✅ `0x721f8430…4c7b`, 3.40 M gas |
| Fund 0.0003 ETH                           | ✅ `0x48b56ba6…aa5aa`            |
| 16 agent transfers until keyset exhausted | ✅ avg 235 k gas, max 266 k gas  |
| Exhausted keyset refused locally          | ✅                               |
| Refill (fee 0.00025 ETH) and transact     | ✅ `0xb816481e…f606`             |
| Over-limit transfer                       | ✅ rejected locally and on-chain |
| Guardian freeze blocks the agent          | ✅ `0x0ad37816…224a`             |
| Owner unfreeze, agent works again         | ✅ `0xbce27f39…c03b`             |
| Owner withdraw                            | ✅ `0x77717b4a…3865`             |

Total cost 0.00092 ETH including both protocol fees (0.00075 ETH, now held by the FeeManager for
distribution). Remaining deployer balance (0.000134 ETH) was returned to the owner's wallet
(`0xaf43a73d…3543`).

**Incident during the first smoke-test attempt:** the vault funding (0.0002 ETH) was below the
refill fee, which the vault pays, so the refill reverted. The test script kept that vault's owner
keyset only in memory, so its 0.00012 ETH (vault `0x65E12928B3C005120315DD42bd503d9215F14f73`) cannot
be withdrawn. The script now refuses to run when the funding cannot cover the refill fee and backs
up the owner keyset (encrypted) before creating the vault.

## Source verification (2026-12-16)

All four contracts (VaultFactory, FeeManager, RelayerRegistry, TimelockController) are verified on
`robinhoodchain.blockscout.com` from the standard-JSON inputs in
`deployments/verification/robinhood-mainnet/` (Blockscout API, via a browser session because plain
API clients get a bot challenge; submissions are rate-limited, so send them one at a time).
Blockscout reported RelayerRegistry as a partial match (bytecode equal, metadata hash differs); the
compiled code is identical to the repository source.

## Still open

- Add Safe signers (3-of-5 recommended), audit, $QKEY tokenomics, relayer hosting.
