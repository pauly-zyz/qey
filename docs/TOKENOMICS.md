# $QKEY tokenomics (draft)

> **Ticker: $QKEY.** Launch network: Robinhood Chain (chain 4663, gas in ETH). The contracts use
> `qkeyToken`, `payWithQkey`, `qkeyPerNative` and `setQkeyPricing` (renamed for the Robinhood Chain
> deployment, D-49).

> Status: **draft, not final.** Fields marked `[ISI OLEH CHOKY]` are decisions reserved for the
> project owner. No token is launched by this repository. The real $QKEY may be a token launched
> elsewhere (for example on a launchpad); its address is configured in `FeeManager.setQkeyPricing`
> through the 48-hour timelock. `QKEYToken.sol` is a **testnet-only** stand-in.

## What is fixed in code

| Item                   | Value                                                                                                                 | Where                           |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Fees charged           | Vault creation, agent keyset refill                                                                                   | `FeeManager`                    |
| Payment assets         | ETH, or $QKEY at a discount                                                                                           | `FeeManager`                    |
| Hard cap, creation fee | 0.01 ETH                                                                                                              | `MAX_CREATE_FEE_NATIVE`         |
| Hard cap, refill fee   | 0.005 ETH                                                                                                             | `MAX_REFILL_FEE_NATIVE`         |
| Max $QKEY discount     | 50%                                                                                                                   | `MAX_QKEY_DISCOUNT_BPS`         |
| Default split          | 50% burn/buyback, 30% treasury, 20% relayer pool                                                                      | constructor                     |
| Max treasury share     | 50%                                                                                                                   | `MAX_TREASURY_BPS`              |
| Burn mechanics         | $QKEY fees: `burn()` if supported, else sent to `0x...dEaD`; ETH fees: sent to `buybackReceiver` for buyback-and-burn | `_distributeQkey`, `distribute` |
| Relayer pool           | Pro-rata to ETH stakers in `RelayerRegistry`; 7-day unstake delay                                                     | `RelayerRegistry`               |
| Admin                  | Multisig -> TimelockController (>= 48 h, enforced on-chain)                                                           | `TimelockOwned`                 |

Agent operations themselves carry **no protocol fee**; the agent only reimburses the relayer's gas
(capped by policy).

## $QKEY pricing for fee payments

`quote($QKEY) = feeETH * qkeyPerNative / 1e18 * (1 - discount)`. `qkeyPerNative` is set by the timelock;
there is no on-chain oracle in v1, so the rate must be reviewed regularly. Users are protected by
the 48 h delay, by exact approvals (creation) and by the signed `maxFee` (refill).

## Owner decisions

- Total supply: `[ISI OLEH CHOKY]`
- Allocation (team / community / liquidity / treasury / relayer incentives): `[ISI OLEH CHOKY]`
- Vesting schedules: `[ISI OLEH CHOKY]`
- Launch venue (launchpad / DEX on Robinhood Chain): `[ISI OLEH CHOKY]`
- Launch date and initial liquidity: `[ISI OLEH CHOKY]`
- Initial fees (creation, refill): decided, 0.0005 ETH / 0.00025 ETH (D-49)
- $QKEY discount: `[ISI OLEH CHOKY]` (suggested: 20%)
- Treasury and buyback receiver addresses (multisigs): `[ISI OLEH CHOKY]`
- Relayer minimum stake: 0.1 ETH at deployment (changeable through the timelock)

## Disclaimers

$QKEY is a utility token for fee payment and relayer rewards. Nothing here is an offer or a promise
of returns. Legal review per target jurisdiction is required before any launch.
