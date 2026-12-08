import type { FastifyInstance } from "fastify";
import { buildApp } from "./app.js";
import { loadConfig, readPrivateKeyFile } from "./config.js";
import { createMetrics } from "./metrics.js";
import { RelayerService, type Logger } from "./service.js";

const config = loadConfig();
if (!config.RELAYER_PRIVATE_KEY_FILE) {
  throw new Error("RELAYER_PRIVATE_KEY_FILE is required (file with mode 600)");
}

const split = (s?: string) =>
  s
    ? s
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean)
    : [];

// The service logs through the Fastify (pino) logger once the server exists.
const holder: { server?: FastifyInstance } = {};
const logger: Logger = {
  info: (o, m) => holder.server?.log.info(o, m),
  warn: (o, m) => holder.server?.log.warn(o, m),
  error: (o, m) => holder.server?.log.error(o, m),
};

const service = new RelayerService(
  config,
  readPrivateKeyFile(config.RELAYER_PRIVATE_KEY_FILE),
  createMetrics(),
  { logger },
);
const server = (holder.server = buildApp({
  service,
  logger: { level: config.LOG_LEVEL },
  apiKeys: split(config.RELAYER_API_KEYS),
  corsOrigins: split(config.RELAYER_CORS_ORIGINS),
  rateLimitPerMinute: config.RATE_LIMIT_PER_MINUTE,
}));

await service.start();
await server.listen({ host: config.RELAYER_HOST, port: config.RELAYER_PORT });
server.log.info(
  { relayer: service.address, chainId: config.RELAYER_CHAIN_ID },
  "QKEY relayer started",
);

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.once(sig, () => {
    void (async () => {
      server.log.info("shutting down");
      await server.close();
      await service.stop();
      process.exit(0);
    })();
  });
}
