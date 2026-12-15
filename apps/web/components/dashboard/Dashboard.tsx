"use client";

import { useEffect, useState } from "react";
import { useAccount, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { getAddress, isAddress, type Address } from "viem";
import { isConfigured, publicConfig } from "@/lib/config";
import { qkeyChain } from "@/lib/wagmi";
import { CreateVault } from "./CreateVault";
import { ManageVault } from "./ManageVault";
import { Notice } from "./ui";

export function Dashboard() {
  const { address, isConnected, chainId } = useAccount();
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain } = useSwitchChain();
  const [tab, setTab] = useState<"create" | "manage">("create");
  const [vault, setVault] = useState<Address | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    // Client-only state (URL, localStorage) is read after mount to avoid hydration mismatches.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
    const q = new URLSearchParams(window.location.search).get("vault");
    const last = q ?? localStorage.getItem("qkey:lastVault");
    if (last && isAddress(last)) {
      setVault(getAddress(last));
      if (q) setTab("manage");
    }
  }, []);

  if (!mounted) return null;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm text-neutral-400">
            {qkeyChain.name} (chain {qkeyChain.id}). Keys are generated and used only in this
            browser.
          </p>
        </div>
        {isConnected ? (
          <div className="flex items-center gap-2">
            <span
              className="rounded-lg border border-white/10 px-3 py-2 font-mono text-xs"
              data-testid="connected-address"
            >
              {address?.slice(0, 6)}…{address?.slice(-4)}
            </span>
            <button className="btn-ghost" onClick={() => disconnect()}>
              Disconnect
            </button>
          </div>
        ) : (
          <button
            className="btn-primary"
            disabled={isPending || connectors.length === 0}
            onClick={() => connect({ connector: connectors[0]!, chainId: qkeyChain.id })}
            data-testid="connect"
          >
            Connect wallet (gas payer)
          </button>
        )}
      </div>

      {!isConfigured() ? (
        <Notice kind="warn">
          This deployment is not configured with a QKEY VaultFactory yet (set
          NEXT_PUBLIC_QKEY_CHAIN_ID, NEXT_PUBLIC_QKEY_RPC_URL and NEXT_PUBLIC_QKEY_FACTORY).
          Contracts are not on a public network yet. You can explore the UI, but transactions will
          fail.
        </Notice>
      ) : null}
      {publicConfig.e2e ? (
        <Notice kind="info">Test mode: local devnet with a mock wallet.</Notice>
      ) : null}
      {isConnected && chainId !== qkeyChain.id ? (
        <Notice kind="warn">
          Your wallet is on another network.{" "}
          <button className="underline" onClick={() => switchChain({ chainId: qkeyChain.id })}>
            Switch to {qkeyChain.name}
          </button>
        </Notice>
      ) : null}
      <Notice kind="info">
        Your connected wallet (ECDSA) only pays gas for vault creation and owner actions. It never
        controls vault funds. Fund authorization uses your one-time WOTS+ owner and agent keys.
      </Notice>

      <div className="flex gap-2 border-b border-white/10">
        {(["create", "manage"] as const).map((t) => (
          <button
            key={t}
            data-testid={`tab-${t}`}
            className={`-mb-px border-b-2 px-4 py-2 text-sm ${tab === t ? "border-accent text-white" : "border-transparent text-neutral-400 hover:text-white"}`}
            onClick={() => setTab(t)}
          >
            {t === "create" ? "Create vault" : "Manage vault"}
          </button>
        ))}
      </div>

      {tab === "create" ? (
        <CreateVault
          onCreated={(v) => {
            setVault(v);
            setTab("manage");
          }}
        />
      ) : (
        <ManageVault key={vault ?? "none"} initialVault={vault} />
      )}
    </div>
  );
}
