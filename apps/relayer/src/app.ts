import Fastify, { type FastifyInstance } from "fastify";
import { SDK_VERSION } from "@qey/sdk";

/** Builds the relayer HTTP app. Operation endpoints are added in Phase 5. */
export function buildApp(opts: { logger?: boolean } = {}): FastifyInstance {
  const app = Fastify({ logger: opts.logger ?? false });

  app.get("/health", async () => ({ status: "ok", sdk: SDK_VERSION }));

  return app;
}
