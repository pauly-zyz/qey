import { buildApp } from "./app.js";

const port = Number(process.env.RELAYER_PORT ?? 8787);
const host = process.env.RELAYER_HOST ?? "127.0.0.1";

const app = buildApp({ logger: true });
app.listen({ port, host }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
