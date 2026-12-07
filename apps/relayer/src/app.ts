import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { getAddress, type Address, type Hex } from "viem";
import type { SubmitOpRequest } from "@qey/sdk";
import { RelayerHttpError, RELAYER_VERSION, type RelayerService } from "./service.js";

const hex = z.string().regex(/^0x([0-9a-fA-F]{2})*$/, "hex bytes");
const addr = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "address");
const uint = z.string().regex(/^\d{1,78}$/, "decimal uint");

export const SubmitSchema = z.object({
  kind: z.enum(["agent", "owner"]),
  chainId: uint,
  vault: addr,
  op: z.object({
    opType: z.number().int().min(0).max(255),
    keysetId: uint,
    leafIndex: uint,
    target: addr,
    value: uint,
    data: hex.refine((d) => d.length <= 2 + 2 * 16_384, "calldata too large"),
    maxRelayerFee: uint,
    deadline: uint,
  }),
  signature: hex.refine((s) => s.length === 2 + 2 * 2144, "signature must be 2144 bytes"),
  proof: z
    .array(z.string().regex(/^0x[0-9a-fA-F]{64}$/))
    .min(4)
    .max(10),
});

export interface AppOptions {
  service?: RelayerService;
  logger?: boolean | object;
  apiKeys?: string[];
  corsOrigins?: string[];
  rateLimitPerMinute?: number;
}

const PUBLIC_PATHS = new Set(["/health", "/v1/health", "/metrics"]);

/** Builds the relayer HTTP app. Without a service only the static `/health` route exists. */
export function buildApp(opts: AppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 64 * 1024, trustProxy: true });
  const svc = opts.service;

  void app.register(cors, { origin: opts.corsOrigins?.length ? opts.corsOrigins : false });
  void app.register(rateLimit, { max: opts.rateLimitPerMinute ?? 60, timeWindow: "1 minute" });

  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("cache-control", "no-store");
    return payload;
  });

  const keys = (opts.apiKeys ?? [])
    .map((k) => k.trim())
    .filter(Boolean)
    .map((k) => Buffer.from(k));
  if (keys.length) {
    app.addHook("onRequest", async (req, reply) => {
      if (PUBLIC_PATHS.has(req.url.split("?")[0]!)) return;
      const got = Buffer.from((req.headers.authorization ?? "").replace(/^Bearer /, ""));
      const ok = keys.some((k) => k.length === got.length && timingSafeEqual(k, got));
      if (!ok) return reply.code(401).send({ error: "unauthorized", code: "UNAUTHORIZED" });
    });
  }

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof RelayerHttpError) {
      return reply.code(err.statusCode).send({ error: err.message, code: err.code });
    }
    if (err instanceof z.ZodError) {
      return reply
        .code(400)
        .send({ error: "invalid request", code: "INVALID_REQUEST", issues: err.issues });
    }
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) app.log.error(err);
    return reply
      .code(status)
      .send({ error: status >= 500 ? "internal error" : (err as Error).message });
  });

  app.get("/health", async () => ({ status: "ok", version: RELAYER_VERSION }));

  if (!svc) return app;

  app.get("/v1/health", async () => svc.health());

  app.get("/v1/quote", async (req) => {
    const q = z
      .object({ vault: addr, kind: z.enum(["agent", "owner"]).default("agent") })
      .parse(req.query);
    return svc.quote(getAddress(q.vault), q.kind);
  });

  app.post("/v1/ops", async (req, reply) => {
    const b = SubmitSchema.parse(req.body);
    const request: SubmitOpRequest = {
      ...b,
      vault: getAddress(b.vault),
      signature: b.signature as Hex,
      proof: b.proof as Hex[],
      op: { ...b.op, target: getAddress(b.op.target) as Address, data: b.op.data as Hex },
    };
    const rec = await svc.submit(request);
    return reply.code(202).send(rec);
  });

  app.get("/v1/ops/:id", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const r = svc.getOp(id);
    if (!r) return reply.code(404).send({ error: "not found", code: "NOT_FOUND" });
    return r;
  });

  app.get("/metrics", async (_req, reply) => {
    reply.header("content-type", svc.metrics.registry.contentType);
    return svc.metrics.registry.metrics();
  });

  return app;
}
