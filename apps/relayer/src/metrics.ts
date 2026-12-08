import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from "prom-client";

export function createMetrics() {
  const registry = new Registry();
  collectDefaultMetrics({ register: registry, prefix: "qkey_relayer_" });
  return {
    registry,
    opsReceived: new Counter({
      name: "qkey_relayer_ops_received_total",
      help: "Operations received",
      labelNames: ["kind"],
      registers: [registry],
    }),
    opsRejected: new Counter({
      name: "qkey_relayer_ops_rejected_total",
      help: "Operations rejected before submission",
      labelNames: ["reason"],
      registers: [registry],
    }),
    opsConfirmed: new Counter({
      name: "qkey_relayer_ops_confirmed_total",
      help: "Operations confirmed on-chain",
      labelNames: ["kind", "call_success"],
      registers: [registry],
    }),
    opsFailed: new Counter({
      name: "qkey_relayer_ops_failed_total",
      help: "Operations that failed after submission",
      registers: [registry],
    }),
    gasUsed: new Histogram({
      name: "qkey_relayer_gas_used",
      help: "Gas used per operation",
      buckets: [100e3, 200e3, 300e3, 400e3, 600e3, 1e6, 2e6],
      registers: [registry],
    }),
    balance: new Gauge({
      name: "qkey_relayer_balance_wei",
      help: "Hot wallet balance (wei, as float)",
      registers: [registry],
    }),
    queueDepth: new Gauge({
      name: "qkey_relayer_queue_depth",
      help: "Operations waiting for submission",
      registers: [registry],
    }),
  };
}

export type Metrics = ReturnType<typeof createMetrics>;
