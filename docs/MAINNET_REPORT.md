# Mainnet report (Elysium, chain 99901)

Status: **not deployed yet**. This file collects the pre-deployment evidence that replaces the
public testnet phase (D-41) and, after deployment, the addresses and smoke-test transactions.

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

_Pending: Safe address, deployer funding and broadcast._

## Smoke test on mainnet (tiny amounts)

_Pending._
