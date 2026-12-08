"use client";

import { useState } from "react";

export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          /* clipboard unavailable: ignore */
        }
      }}
      className="rounded-md border border-white/10 px-2 py-0.5 font-mono text-[11px] text-neutral-400 transition hover:border-accent/40 hover:text-accent"
    >
      {done ? "copied" : "copy"}
    </button>
  );
}
