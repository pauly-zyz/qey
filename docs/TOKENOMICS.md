# $QKEY tokenomics (draft)

> **Ticker: $QKEY** (changed from $QEY on 2026-12-07 because $QEY is already used by another
> project). The product is still called QKEY. Deployed contracts use the identifiers `qeyToken`,
> `payWithQey`, `qeyPerHype` and `setQeyPricing` and say "$QKEY" in their NatSpec comments; both
> refer to the $QKEY token. The deployed, explorer-verified sources are intentionally left
> unchanged so the repository keeps matching the on-chain bytecode.

> Status: **draft, not final.** Fields marked `[ISI OLEH CHOKY]` are decisions reserved for the
> project owner. No token is launched by this repository. The real $QKEY may be a token launched
> elsewhere (for example on a launchpad); its address is configured in `FeeManager.setQeyPricing`
> through the 48-hour timelock. `QKEYToken.sol` is a **testnet-only** stand-in.

## What is fixed in code

| Item                   | Value                                                                                                                  | Where                          |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| Fees charged           | Vault creation, agent keyset refill                                                                                    | `FeeManager`                   |
| Payment assets         | HYPE, or $QKEY at a discount                                                                                           | `FeeManager`                   |
| Hard cap, creation fee | 2 HYPE                                                                                                                 | `MAX_CREATE_FEE_HYPE`          |
| Hard cap, refill fee   | 1 HYPE                                                                                                                 | `MAX_REFILL_FEE_HYPE`          |
| Max $QKEY discount     | 50%                                                                                                                    | `MAX_QEY_DISCOUNT_BPS`         |
| Default split          | 50% burn/buyback, 30% treasury, 20% relayer pool                                                                       | constructor                    |
| Max treasury share     | 50%                                                                                                                    | `MAX_TREASURY_BPS`             |
| Burn mechanics         | $QKEY fees: `burn()` if supported, else sent to `0x...dEaD`; HYPE fees: sent to `buybackReceiver` for buyback-and-burn | `_distributeQey`, `distribute` |
| Relayer pool           | Pro-rata to HYPE stakers in `RelayerRegistry`; 7-day unstake delay                                                     | `RelayerRegistry`              |
| Admin                  | Multisig -> TimelockController (>= 48 h, enforced on-chain)                                                            | `TimelockOwned`                |

Agent operations themselves carry **no protocol fee**; the agent only reimburses the relayer's gas
(capped by policy).

## $QKEY pricing for fee payments

`quote($QKEY) = feeHYPE * qeyPerHype / 1e18 * (1 - discount)`. `qeyPerHype` is set by the timelock;
there is no on-chain oracle in v1, so the rate must be reviewed regularly. Users are protected by
the 48 h delay, by exact approvals (creation) and by the signed `maxFee` (refill).

## Owner decisions

- Total supply: `[ISI OLEH CHOKY]`
- Allocation (team / community / liquidity / treasury / relayer incentives): `[ISI OLEH CHOKY]`
- Vesting schedules: `[ISI OLEH CHOKY]`
- Launch venue (launchpad / DEX on Elysium or HyperEVM): `[ISI OLEH CHOKY]`
- Launch date and initial liquidity: `[ISI OLEH CHOKY]`
- Initial fees (creation, refill) in HYPE: `[ISI OLEH CHOKY]` (suggested: 0.1 HYPE / 0.05 HYPE)
- $QKEY discount: `[ISI OLEH CHOKY]` (suggested: 20%)
- Treasury and buyback receiver addresses (multisigs): `[ISI OLEH CHOKY]`
- Relayer minimum stake: `[ISI OLEH CHOKY]`

## Disclaimers

$QKEY is a utility token for fee payment and relayer rewards. Nothing here is an offer or a promise
of returns. Legal review per target jurisdiction is required before any launch.
