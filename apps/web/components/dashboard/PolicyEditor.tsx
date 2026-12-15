"use client";

import type { PolicyForm } from "@/lib/policy-form";
import { Field } from "./ui";

export function PolicyEditor({
  value,
  onChange,
}: {
  value: PolicyForm;
  onChange: (p: PolicyForm) => void;
}) {
  const set = <K extends keyof PolicyForm>(k: K, v: PolicyForm[K]) =>
    onChange({ ...value, [k]: v });
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="ETH max per tx">
          <input
            className="input"
            data-testid="native-max"
            value={value.nativeMaxPerTx}
            onChange={(e) => set("nativeMaxPerTx", e.target.value)}
            inputMode="decimal"
          />
        </Field>
        <Field label="ETH daily limit (rolling 24 h)">
          <input
            className="input"
            data-testid="native-daily"
            value={value.nativeDaily}
            onChange={(e) => set("nativeDaily", e.target.value)}
            inputMode="decimal"
          />
        </Field>
        <Field label="Max relayer fee per tx (ETH)">
          <input
            className="input"
            value={value.maxRelayerFee}
            onChange={(e) => set("maxRelayerFee", e.target.value)}
            inputMode="decimal"
          />
        </Field>
        <Field label="Expires in (days, 0 = never)">
          <input
            className="input"
            value={value.expiryDays}
            onChange={(e) => set("expiryDays", e.target.value)}
            inputMode="numeric"
          />
        </Field>
        <label className="flex items-center gap-2 pt-6 text-sm text-neutral-300">
          <input
            type="checkbox"
            checked={value.allowAnyNativeRecipient}
            onChange={(e) => set("allowAnyNativeRecipient", e.target.checked)}
          />
          Allow ETH to any recipient
        </label>
        <label className="flex items-center gap-2 pt-6 text-sm text-neutral-300">
          <input
            type="checkbox"
            checked={value.paused}
            onChange={(e) => set("paused", e.target.checked)}
          />
          Pause agent
        </label>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="label !mb-0">ERC-20 limits</span>
          <button
            type="button"
            className="btn-ghost !px-2 !py-1 text-xs"
            onClick={() =>
              set("tokens", [
                ...value.tokens,
                { token: "", decimals: "18", maxPerTx: "", dailyLimit: "" },
              ])
            }
          >
            + token
          </button>
        </div>
        {value.tokens.length === 0 ? (
          <p className="text-xs text-neutral-500">No ERC-20 can be spent by the agent.</p>
        ) : null}
        {value.tokens.map((t, i) => (
          <div key={i} className="mb-2 grid gap-2 sm:grid-cols-[2fr_0.6fr_1fr_1fr_auto]">
            {(["token", "decimals", "maxPerTx", "dailyLimit"] as const).map((k) => (
              <input
                key={k}
                className="input"
                placeholder={
                  {
                    token: "0x token",
                    decimals: "decimals",
                    maxPerTx: "max per tx",
                    dailyLimit: "daily limit",
                  }[k]
                }
                value={t[k]}
                onChange={(e) =>
                  set(
                    "tokens",
                    value.tokens.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)),
                  )
                }
              />
            ))}
            <button
              type="button"
              className="btn-ghost"
              onClick={() =>
                set(
                  "tokens",
                  value.tokens.filter((_, j) => j !== i),
                )
              }
            >
              ✕
            </button>
          </div>
        ))}
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="label !mb-0">Allowlist (target + function)</span>
          <button
            type="button"
            className="btn-ghost !px-2 !py-1 text-xs"
            onClick={() => set("allows", [...value.allows, { target: "", fn: "native" }])}
          >
            + entry
          </button>
        </div>
        <p className="mb-2 text-xs text-neutral-500">
          Function: <code>native</code> for plain ETH transfers, a signature like{" "}
          <code>transfer(address,uint256)</code>, or a 4-byte selector.
        </p>
        {value.allows.map((a, i) => (
          <div key={i} className="mb-2 grid gap-2 sm:grid-cols-[2fr_1.5fr_auto]">
            <input
              className="input"
              data-testid={`allow-target-${i}`}
              placeholder="0x target / recipient"
              value={a.target}
              onChange={(e) =>
                set(
                  "allows",
                  value.allows.map((x, j) => (j === i ? { ...x, target: e.target.value } : x)),
                )
              }
            />
            <input
              className="input"
              placeholder="native"
              value={a.fn}
              onChange={(e) =>
                set(
                  "allows",
                  value.allows.map((x, j) => (j === i ? { ...x, fn: e.target.value } : x)),
                )
              }
            />
            <button
              type="button"
              className="btn-ghost"
              onClick={() =>
                set(
                  "allows",
                  value.allows.filter((_, j) => j !== i),
                )
              }
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
