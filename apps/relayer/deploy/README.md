# Relayer deployment

1. Host: a small VM (1 vCPU, 1 GB RAM) with Docker and Caddy. Restrict SSH; enable automatic updates.
2. Key: create a dedicated hot-wallet key and write it to `apps/relayer/secrets/relayer.key`
   (`0x…`, mode 600, owner uid 1000). Fund it with a small float (for example 0.02–0.05 ETH on mainnet).
3. Config: copy `mainnet.env.example` (or set the testnet values) to `.env` next to the compose file.
4. Start: `docker compose -f apps/relayer/docker-compose.example.yml --env-file .env up -d`.
5. TLS: install `deploy/Caddyfile` with your domain; only `/health` and `/v1/*` are public.
6. Monitoring: scrape `/metrics` privately (Prometheus); alert on `qkey_relayer_balance_wei`, on
   failed ops and on `/v1/health` returning `degraded`. The built-in webhook alerts on low balance.
7. Incidents: see `docs/INCIDENT_RUNBOOK.md` (playbook 2).
