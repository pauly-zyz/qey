"use client";

import { useEffect, useState } from "react";

const N = 16;
const LEVELS = 5; // 16 leaves -> root
const W = 560;
const H = 270;
const PAD = 24;
const yAt = (l: number) => H - 40 - ((H - 80) * l) / (LEVELS - 1);
const xAt = (l: number, i: number) => {
  const span = (W - 2 * PAD) / N;
  return PAD + span * (1 << l) * (i + 0.5);
};

/**
 * Animated 16-key keyset: each step signs one transaction with the next leaf, lights its Merkle
 * path to the root and burns the leaf. When the keyset is exhausted the owner refills it.
 */
export function KeysetDemo() {
  // step 0..N-1: leaf `step` is being used; N..N+2: exhausted / refill pause.
  const [step, setStep] = useState(5);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => setStep((s) => (s + 1) % (N + 3)), 700);
    return () => clearInterval(id);
  }, []);

  const active = step < N ? step : -1;
  const used = Math.min(step, N);
  const left = step < N ? N - used : step === N + 2 ? N : 0;

  return (
    <div className="card relative overflow-hidden">
      <div className="mb-2 flex items-center justify-between font-mono text-xs">
        <span className="text-neutral-400">keyset #2 · 16 one-time keys</span>
        <span className={left === 0 ? "text-amber-300" : "text-accent"}>
          {step === N + 2 ? "refilled " : left === 0 ? "exhausted " : "keys left "}
          {left}/{N}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        role="img"
        aria-label="Merkle tree of 16 one-time keys"
      >
        {Array.from({ length: LEVELS - 1 }, (_, l) =>
          Array.from({ length: N >> l }, (_, i) => {
            const on = active >= 0 && i === active >> l;
            const xa = xAt(l, i);
            const xb = xAt(l + 1, i >> 1);
            const ym = (yAt(l) + yAt(l + 1)) / 2;
            return (
              <path
                key={`${l}-${i}`}
                d={`M${xa} ${yAt(l)} C${xa} ${ym} ${xb} ${ym} ${xb} ${yAt(l + 1)}`}
                fill="none"
                stroke={on ? "#7cf3c8" : "rgba(255,255,255,0.12)"}
                strokeWidth={on ? 2 : 1}
                style={{ transition: "stroke .3s" }}
              />
            );
          }),
        )}
        {Array.from({ length: LEVELS - 2 }, (_, k) => k + 1).map((l) =>
          Array.from({ length: N >> l }, (_, i) => {
            const on = active >= 0 && i === active >> l;
            return (
              <circle
                key={`n${l}-${i}`}
                cx={xAt(l, i)}
                cy={yAt(l)}
                r={on ? 4.5 : 3.5}
                fill={on ? "#7cf3c8" : "rgba(255,255,255,0.25)"}
                style={{ transition: "fill .3s" }}
              />
            );
          }),
        )}
        <g transform={`translate(${xAt(LEVELS - 1, 0)} ${yAt(LEVELS - 1)}) rotate(45)`}>
          <rect
            x={-7}
            y={-7}
            width={14}
            height={14}
            fill="#7cf3c8"
            opacity={active >= 0 ? 1 : 0.6}
          />
        </g>
        <text
          x={xAt(LEVELS - 1, 0) + 18}
          y={yAt(LEVELS - 1) + 4}
          className="fill-neutral-500 font-mono"
          fontSize="11"
        >
          merkle root (on-chain)
        </text>
        {Array.from({ length: N }, (_, i) => {
          const x = xAt(0, i) - 9;
          const y = yAt(0) - 9;
          const burned = step === N + 2 ? false : i < used && i !== active;
          const isActive = i === active;
          return (
            <g key={`l${i}`}>
              <rect
                x={x}
                y={y}
                width={18}
                height={18}
                rx={4}
                fill={isActive ? "#ffffff" : burned ? "transparent" : "#7cf3c8"}
                fillOpacity={isActive ? 1 : burned ? 0 : 0.8}
                stroke={burned ? "rgba(255,255,255,0.25)" : "none"}
                style={{
                  transition: "all .3s",
                  filter: isActive ? "drop-shadow(0 0 6px #fff)" : undefined,
                }}
              />
              {burned ? (
                <path
                  d={`M${x + 5} ${y + 13} L${x + 13} ${y + 5}`}
                  stroke="rgba(255,255,255,0.35)"
                />
              ) : null}
            </g>
          );
        })}
        <text x={PAD} y={H - 8} className="fill-neutral-500 font-mono" fontSize="11">
          1 leaf = 1 transaction · used leaves are burned on-chain
        </text>
      </svg>
      <p
        className="mt-2 h-5 font-mono text-xs text-neutral-400 motion-reduce:hidden"
        aria-live="off"
      >
        {active >= 0
          ? `tx #${active + 1}: signed with leaf #${active}, path verified against the root`
          : step === N
            ? "keyset exhausted: the agent stops until the owner refills"
            : step === N + 1
              ? "owner signs a refill with the owner keyset…"
              : "new keyset registered: 16 fresh keys"}
      </p>
    </div>
  );
}
