> **Archived (2026-12-15).** This report covers the earlier Elysium deployment (chain 99901, gas in
> HYPE). QKEY moved its launch to Robinhood Chain (D-49); those contracts stay deployed but are no
> longer promoted. The verified sources are at git commit `e0a74ef`. Addresses:
> `deployments/elysium-mainnet.json`.

# Mainnet report (Elysium, chain 99901)

Status: **deployed 2026-12-07 (guarded launch), unaudited.** This file collects the pre-deployment
evidence that replaces the public testnet phase (D-41), the addresses and the smoke-test
transactions.

## Network check (2026-12-07)

| Check                                                    | Result          |
| -------------------------------------------------------- | --------------- |
| `eth_chainId` on `https://rpc.elysium.kinetiq.xyz`       | `99901` ✅      |
| Gas price                                                | 0.5001 gwei     |
| Safe 1.3.0 L2 singleton `0x3E5c…D36E`                    | code present ✅ |
| Safe proxy factory `0xa6B7…6AB2`                         | code present ✅ |
| Safe CompatibilityFallbackHandler `0xf48f…E5e4`          | code present ✅ |
| CREATE2 deployer `0x914d…43d7`, Multicall3 `0xcA11…CA11` | code present ✅ |

## Full deploy + e2e on an anvil fork of mainnet state

`anvil --fork-url https://rpc.elysium.kinetiq.xyz --chain-id 31337`, launch parameters as
recommended in `MAINNET_CHECKLIST.md`: create fee 0.01 HYPE, refill fee 0.005 HYPE, cap 1 HYPE per
vault, 50 vaults, no test token.

| Step                                                     | Result                                    |
| -------------------------------------------------------- | ----------------------------------------- |
| Deploy script (timelock, registry, fee manager, factory) | ✅ 11.6 M gas (≈ 0.0058 HYPE at 0.5 gwei) |
| Create vault (CREATE2, predicted address)                | ✅ 3,435,796 gas                          |
| 16 agent transactions until the keyset is exhausted      | ✅ avg 233,916 gas, max 279,710 gas       |
| Exhausted keyset rejected                                | ✅                                        |
| Refill (fee 0.005 HYPE) and transact with new keyset     | ✅                                        |
| Over-limit transfer rejected (local and on-chain)        | ✅                                        |
| Guardian freeze blocks the agent; owner unfreeze         | ✅                                        |
| Owner withdraw                                           | ✅                                        |

## Deployment

Block 19,251,972. Machine-readable: [`deployments/elysium-mainnet.json`](../deployments/elysium-mainnet.json).

| Contract                        | Address                                      |
| ------------------------------- | -------------------------------------------- |
| VaultFactory                    | `0xe04a56E5696fcA50b899387335ECf1beFecdB9d9` |
| FeeManager                      | `0x010a90bE9B8E778048A2EE1A0132413F37205b63` |
| RelayerRegistry                 | `0xb1bFfa2f0129A182018500F097984EAF40E27DAb` |
| TimelockController (48 h)       | `0x398efa2689f3EDB9Ac9050b77951a050Af8f902e` |
| Admin Safe 1.3.0 (1-of-1)       | `0x63a4AFC537CbD8310282e97cd658B34cC71d52d2` |
| Safe owner (project owner)      | `0x4b08C1DbE28e4e260037299e8cb4B34c7FBe2195` |
| Deployer (no role after deploy) | `0x22c918820d1F81782f43C763efcd9E2d10495bB4` |

Parameters: create fee 0.01 HYPE, refill fee 0.005 HYPE, relayer min stake 1 HYPE, max 1 HYPE per
vault, max 50 vaults, split 50 % buyback / 30 % treasury / 20 % relayer pool, treasury and
buyback receiver = Safe, no test token. Safe created with tx
`0x705d01ae4ddb65919c374dc45f6a7480e0173b7d114987f2b2554d78de2061d8`.

Post-deploy checks (all ✅): `FeeManager.owner() == timelock`, `FeeManager.factory() ==
VaultFactory`, `VaultFactory.owner() == Safe`, `getMinDelay() == 172800`, proposer / executor /
canceller roles held by the Safe only, `DEFAULT_ADMIN_ROLE` held by the timelock itself only, the
deployer holds no role.

Explorer source verification (2026-12-07): ✅ VaultFactory, FeeManager, RelayerRegistry,
TimelockController and the smoke-test AgentVault are verified on
`https://elysium.kinetiq.xyz/explorer` (solc v0.8.28, via the Blockscout-compatible API at
`https://elysium.kinetiq.xyz/explorer/api/`). Every vault has the same bytecode as the verified
AgentVault.

An earlier Safe `0x2B11ebC29271C754B1628Ff4652DCf3921B3bd6b` (owner `0x58eA…EC1F`) was created
by mistake and is not used by the protocol.

## Smoke test on mainnet (tiny amounts)

`QKEY_E2E_ALLOW_MAINNET=I_HAVE_OWNER_APPROVAL pnpm --filter @qey/sdk e2e` with the deployer as payer
and guardian. Full transaction list: [`deployments/elysium-mainnet-e2e.json`](../deployments/elysium-mainnet-e2e.json).

| Step                                                      | Result / tx                                                              |
| --------------------------------------------------------- | ------------------------------------------------------------------------ |
| Create vault `0x859E8D5371FFc78e6ABa4c510DA8E6C3d52492dc` | ✅ 3,435,808 gas, `0xdee42e70…c61ca9`                                    |
| Fund 0.02 HYPE                                            | ✅ `0x607d9638…4aaa`                                                     |
| 16 agent transfers until exhausted                        | ✅ avg 235,252 gas, max 283,982 gas                                      |
| Exhausted keyset rejected                                 | ✅                                                                       |
| Refill (fee 0.005 HYPE)                                   | ✅ `0xf9c6a62a…0061`                                                     |
| Over-limit rejected (local and on-chain)                  | ✅                                                                       |
| Guardian freeze blocks agent                              | ✅ `0xfb4fba27…ef9f4d`                                                   |
| Owner unfreeze, agent works again                         | ✅ `0x9b0733bd…588d9d`                                                   |
| Owner withdraw                                            | ✅ `0x07b6df75…015717`                                                   |
| `FeeManager.distribute()`                                 | ✅ 0.012 HYPE to the Safe, 0.003 HYPE to the registry, `0xec4afb77…edef` |

Dashboard (static build with mainnet config) loads the smoke-test vault's status and full event
history from the public RPC.

## Dashboard flow against the real deployment (mainnet fork)

`pnpm --filter @qey/web e2e:mainnet-fork` runs the Playwright dashboard test on an anvil fork of
Elysium mainnet with the deployed VaultFactory (real create fee and caps): generate keys in the
browser, download the encrypted owner backup (create stays disabled until it is confirmed), create
the vault (0.01 HYPE fee paid), fund 0.5 HYPE, unlock the owner file, withdraw 0.1 HYPE. ✅ passed
(2026-12-07).

Finding: the public anvil dev addresses carry EIP-7702 delegations to "sweeper" contracts on
Elysium mainnet, so HYPE sent there is forwarded immediately. Never use well-known test keys or
addresses on mainnet.

## Relayer + MCP agent flow against the real deployment (mainnet fork)

`pnpm --filter @qey/mcp e2e:relayer-fork` (script `packages/mcp/scripts/relayer-fork-e2e.ts`;
needs `anvil` on PATH and the built `sdk`, `relayer` and `mcp` packages) forks Elysium mainnet,
starts the real relayer (`apps/relayer/dist`) with a fresh hot-wallet key file, creates a vault
through the deployed VaultFactory (real 0.01 HYPE create fee; policy maxPerTx 0.05, daily 0.1,
maxRelayerFee 0.002, recipient allowlisted) and then drives the MCP server in relayer mode, with
config from env only and an encrypted agent key file:

| Step                                      | Result                                                      |
| ----------------------------------------- | ----------------------------------------------------------- |
| relayer `/v1/health`                      | `status: ok`                                                |
| `qkey_status`                             | Keys left 16/16, remaining daily limit 0.1 HYPE             |
| `qkey_transfer` 0.01 HYPE via relayer     | recipient +0.01; relayer reimbursed ~0.00047 HYPE (net > 0) |
| `qkey_simulate` 0.06 HYPE                 | `REJECTED (no key was used)`                                |
| `qkey_transfer` 0.06 HYPE (over maxPerTx) | tool error, no leaf used                                    |
| `qkey_history`                            | on-chain op (leaf #0, success) + session log, keys 15/16    |
| relayer `/v1/quote` (agent)               | suggested maxRelayerFee ~0.0007 HYPE                        |

✅ passed (2026-12-08, fork block ~19.97M). `qkey_call` is covered by the anvil test suite
(`packages/mcp/test`). Phases 5-6 are therefore verified against the deployed mainnet contracts,
not only against a local deployment.
