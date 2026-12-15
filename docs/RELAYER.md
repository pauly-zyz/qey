# Relayer

The relayer submits WOTS+-signed vault operations and pays gas in ETH; the vault reimburses it,
capped by the operation's signed `maxRelayerFee` and the vault policy. The relayer never holds
user funds and cannot alter a signed operation (any change invalidates the signature).

## ERC-4337 on Robinhood Chain (checked 2026-12-15)

| Item                            | Finding                                                                   | Source                                                      |
| ------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------- |
| EntryPoint v0.6 `0x5FF1...2789` | bytecode present on mainnet and testnet (23,689 B)                        | `eth_getCode`, public RPCs                                  |
| EntryPoint v0.7 `0x0000...a032` | bytecode present on mainnet and testnet (16,035 B)                        | `eth_getCode`                                               |
| EntryPoint v0.8 `0x4337...F108` | bytecode present on mainnet and testnet (21,738 B)                        | `eth_getCode`                                               |
| EntryPoint v0.9 `0x4337...D009` | bytecode present on mainnet and testnet (22,425 B)                        | `eth_getCode`                                               |
| Bundler / paymaster             | none found; `eth_supportedEntryPoints` is not available on the public RPC | RPC (official docs not readable from the build environment) |

**Decision:** QKEY's own relayer is the primary path. Reasons: (1) no documented bundler or paymaster
service on Robinhood Chain; (2) ERC-4337 validation rules limit storage access and gas in `validateUserOp`,
which a ~100-160k-gas WOTS+ verification plus policy checks would strain; (3) the vault already
implements replay protection (bitmap) and fee caps natively. A 4337 adapter (`validateUserOp` that
verifies the WOTS+ signature) remains possible later without changing vault semantics.

## API (v1)

| Method | Path                                     | Description                                                                              |
| ------ | ---------------------------------------- | ---------------------------------------------------------------------------------------- |
| `GET`  | `/v1/health`                             | status, chain, relayer address, balance, low-balance flag                                |
| `GET`  | `/v1/quote?vault=0x..&kind=agent\|owner` | suggested `maxRelayerFee` (wei), gas price, validity                                     |
| `POST` | `/v1/ops`                                | submit `{kind, chainId, vault, op, signature, proof}`; 202 with record, 4xx on rejection |
| `GET`  | `/v1/ops/:id`                            | status: `queued` -> `submitted` -> `confirmed` / `failed`, or `rejected`                 |
| `GET`  | `/metrics`                               | Prometheus metrics                                                                       |

## Processing pipeline

1. Schema validation (zod), body limit 64 KiB, optional API keys, per-IP and per-vault rate limits.
2. `chainId` must match the connected chain; the vault must be registered in `VaultFactory.isVault`
   (the relayer never spends gas on arbitrary contracts); `deadline` must be at least
   `MIN_DEADLINE_SECONDS` away.
3. Duplicate `(vault, keysetId, leafIndex)` submissions are rejected (409).
4. Fee: `fee = min(op.maxRelayerFee, estimatedGas x gasPrice x (1 + FEE_MARGIN_BPS))`. If the signed
   cap is below cost and `ALLOW_UNPROFITABLE=false`, the op is rejected.
5. Simulation (`eth_call` of `executeAgentOp` / `executeOwnerOp` from the relayer address with the
   computed fee). Reverts are rejected with the decoded error.
6. Serial submission with a local nonce manager (resync on nonce errors), gas limit = estimate x 1.25,
   retries with backoff on transient RPC errors, receipt timeout.
7. Logs are decoded: inner call success (`AgentOpExecuted`) and fee paid (`RelayerPaid`).

State is stored in SQLite (`node:sqlite`, `RELAYER_DB_PATH`; `:memory:` for tests).

## Hot wallet

- Key from `RELAYER_PRIVATE_KEY_FILE` (file must not be group/world readable) - never in the repo
  or in plain env vars in production; use a secrets manager / KMS-mounted file.
- Balance check every `BALANCE_CHECK_SECONDS`; below `MIN_BALANCE_WEI` -> `degraded` health, error log
  and optional webhook (`ALERT_WEBHOOK_URL`); below `HARD_MIN_BALANCE_WEI` new ops get 503.
- Keep only operational float in the hot wallet; top up from a multisig.

## Running

```bash
pnpm --filter @qey/relayer build
RELAYER_RPC_URL=... RELAYER_CHAIN_ID=46630 RELAYER_FACTORY=0x... \
RELAYER_PRIVATE_KEY_FILE=/run/secrets/relayer_key node apps/relayer/dist/index.js
```

Docker: `docker build -f apps/relayer/Dockerfile -t qkey-relayer .` (see `apps/relayer/docker-compose.example.yml`).

## Limitations

- The relayer account itself is ECDSA (not quantum-resistant). It controls only its own gas float.
- A relayer can censor (refuse) operations; agents can use another relayer or submit directly.
