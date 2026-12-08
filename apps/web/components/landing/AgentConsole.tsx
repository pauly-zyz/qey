"use client";

import { useEffect, useState } from "react";

type Line = { kind: "cmd" | "ok" | "warn" | "dim"; text: string };

// An illustrative MCP session (example values), replayed in a loop.
const SCRIPT: Line[] = [
  { kind: "cmd", text: "qkey_status" },
  { kind: "dim", text: "Keys left: 16/16 · daily limit left: 0.10 HYPE" },
  { kind: "cmd", text: 'qkey_transfer { to: "0x773a…DfE3", amount: "0.01" }' },
  { kind: "dim", text: "policy ✓  leaf #0 reserved → signed (WOTS+)" },
  { kind: "ok", text: "confirmed · relayer paid 0.0005 HYPE · keys 15/16" },
  { kind: "cmd", text: 'qkey_transfer { to: "0x773a…DfE3", amount: "0.06" }' },
  { kind: "warn", text: "REJECTED by policy: maxPerTx 0.05 HYPE · no key used" },
  { kind: "cmd", text: "qkey_history" },
  { kind: "dim", text: "block 19974523 · leaf #0 → 0x773a…DfE3 · success" },
];

const color: Record<Line["kind"], string> = {
  cmd: "text-white",
  ok: "text-accent",
  warn: "text-amber-300",
  dim: "text-neutral-400",
};

export function AgentConsole() {
  const [n, setN] = useState(SCRIPT.length);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let i = -1;
    const id = setInterval(() => {
      i = i >= SCRIPT.length + 3 ? 0 : i + 1; // hold the full log briefly, then replay
      setN(Math.min(i, SCRIPT.length));
    }, 900);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="card overflow-hidden !p-0 shadow-2xl shadow-black/50">
      <div className="flex items-center gap-2 border-b border-white/10 bg-white/[0.03] px-4 py-2.5">
        <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
        <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
        <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
        <span className="ml-2 font-mono text-[11px] text-neutral-500">
          agent ↔ qkey-mcp · example
        </span>
      </div>
      <div className="h-[268px] space-y-1.5 overflow-hidden p-4 font-mono text-[11px] sm:text-[12.5px] leading-relaxed">
        {SCRIPT.slice(0, n).map((l, i) => (
          <div
            key={i}
            className={`fade-up truncate ${color[l.kind]} ${l.kind === "cmd" ? "pt-1.5" : "pl-4"}`}
          >
            {l.kind === "cmd" ? <span className="mr-2 text-accent">›</span> : null}
            {l.text}
          </div>
        ))}
        <span className="caret inline-block h-4 w-2 translate-y-0.5 bg-accent/80" />
      </div>
    </div>
  );
}
