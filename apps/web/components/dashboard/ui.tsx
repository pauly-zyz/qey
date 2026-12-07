"use client";

import type { ReactNode } from "react";
import { explorerAddress, explorerTx } from "@/lib/config";

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-neutral-500">{hint}</span> : null}
    </label>
  );
}

export function Notice({
  kind,
  children,
}: {
  kind: "info" | "warn" | "error" | "ok";
  children: ReactNode;
}) {
  const cls = {
    info: "border-accent-2/30 bg-accent-2/10 text-indigo-100",
    warn: "border-amber-400/30 bg-amber-400/10 text-amber-100",
    error: "border-red-400/40 bg-red-500/10 text-red-200",
    ok: "border-accent/30 bg-accent/10 text-emerald-100",
  }[kind];
  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      className={`rounded-xl border px-4 py-3 text-sm ${cls}`}
    >
      {children}
    </div>
  );
}

export function TxLink({ hash }: { hash: string }) {
  const url = explorerTx(hash);
  const short = `${hash.slice(0, 10)}…${hash.slice(-6)}`;
  return url ? (
    <a className="font-mono text-accent underline" href={url} target="_blank" rel="noreferrer">
      {short}
    </a>
  ) : (
    <span className="font-mono">{short}</span>
  );
}

export function AddressLink({ address }: { address: string }) {
  const url = explorerAddress(address);
  return url ? (
    <a
      className="font-mono break-all text-accent underline"
      href={url}
      target="_blank"
      rel="noreferrer"
    >
      {address}
    </a>
  ) : (
    <span className="font-mono break-all">{address}</span>
  );
}

export const errMsg = (e: unknown): string => {
  const m =
    e instanceof Error ? ((e as { shortMessage?: string }).shortMessage ?? e.message) : String(e);
  return m.split("\n")[0]!.slice(0, 400);
};
