"use client";

import { useCallback, useEffect, useState } from "react";
import { useAccount, usePublicClient, useWalletClient } from "wagmi";
import {
  getAddress,
  isAddress,
  parseEther,
  parseEventLogs,
  parseUnits,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import {
  IndexedDbStateBackend,
  Keyset,
  LeafStateManager,
  MIN_PASSPHRASE_LENGTH,
  NATIVE,
  OwnerClient,
  agentVaultAbi,
  decryptKeyFile,
  encryptKeyset,
  feeManagerAbi,
  keyFileInfo,
  keysetKey,
  parseKeyFile,
  vaultFactoryAbi,
} from "@qey/sdk";
import { publicConfig } from "@/lib/config";
import { deployment } from "@/lib/deployment";
import { downloadJson, nextFrame } from "@/lib/download";
import { formatEth } from "@/lib/format";
import { defaultPolicyForm, toPolicyInput, type PolicyForm } from "@/lib/policy-form";
import { PolicyEditor } from "./PolicyEditor";
import { AddressLink, Field, Notice, TxLink, errMsg } from "./ui";

/** Blocks scanned for history (the public RPC allows at most 10M per address-only query). */
const HISTORY_BLOCKS = 9_000_000n;

interface Status {
  balance: bigint;
  frozen: boolean;
  guardian: Address;
  paused: boolean;
  expiry: bigint;
  maxRelayerFee: bigint;
  nativeMaxPerTx: bigint;
  nativeDaily: bigint;
  nativeRemaining: bigint;
  agentKeysetId: bigint;
  agentLeft: bigint;
  agentTotal: number;
  ownerKeysetId: bigint;
  ownerLeft: bigint;
  ownerTotal: number;
}

interface HistoryRow {
  block: bigint;
  tx: Hex;
  name: string;
  detail: string;
}

export function ManageVault({ initialVault }: { initialVault?: Address | null }) {
  const publicClient = usePublicClient();
  const { data: wallet } = useWalletClient();
  const { address } = useAccount();
  const [vaultInput, setVaultInput] = useState(initialVault ?? "");
  const [vault, setVault] = useState<Address | null>(initialVault ?? null);
  const [status, setStatus] = useState<Status | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [owner, setOwner] = useState<OwnerClient | null>(null);
  const [ownerFileText, setOwnerFileText] = useState<string | null>(null);
  const [ownerPass, setOwnerPass] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ msg: string; tx?: Hex } | null>(null);

  // action form state
  const [refillHeight, setRefillHeight] = useState(7);
  const [refillPass, setRefillPass] = useState("");
  const [revokeId, setRevokeId] = useState("");
  const [rotatePass, setRotatePass] = useState("");
  const [wdTo, setWdTo] = useState("");
  const [wdAmount, setWdAmount] = useState("");
  const [wdToken, setWdToken] = useState("");
  const [policy, setPolicy] = useState<PolicyForm>(defaultPolicyForm);

  const read = useCallback(
    async <T,>(functionName: string, args: unknown[] = []): Promise<T> =>
      (await publicClient!.readContract({
        address: vault!,
        abi: agentVaultAbi,
        functionName: functionName as never,
        args: args as never,
      })) as T,
    [publicClient, vault],
  );

  const refresh = useCallback(async () => {
    if (!vault || !publicClient) return;
    setError(null);
    try {
      if (publicConfig.factory) {
        const ok = await publicClient.readContract({
          address: publicConfig.factory,
          abi: vaultFactoryAbi,
          functionName: "isVault",
          args: [vault],
        });
        if (!ok)
          throw new Error("This address is not a vault created by the configured QKEY factory.");
      }
      const [balance, frozen, guardian, cfg, lim, rem, agentId, ownerId] = await Promise.all([
        publicClient.getBalance({ address: vault }),
        read<boolean>("frozen"),
        read<Address>("guardian"),
        read<{ expiry: bigint; paused: boolean; maxRelayerFee: bigint }>("policyConfig"),
        read<{ maxPerTx: bigint; dailyLimit: bigint }>("tokenLimit", [NATIVE]),
        read<bigint>("remainingDaily", [NATIVE]),
        read<bigint>("activeAgentKeysetId"),
        read<bigint>("ownerKeysetId"),
      ]);
      const [agentKs, ownerKs, agentLeft, ownerLeft] = await Promise.all([
        agentId > 0n
          ? read<{ height: number }>("getKeyset", [agentId])
          : Promise.resolve({ height: 0 }),
        read<{ height: number }>("getKeyset", [ownerId]),
        agentId > 0n ? read<bigint>("remainingLeaves", [agentId]) : Promise.resolve(0n),
        read<bigint>("remainingLeaves", [ownerId]),
      ]);
      setStatus({
        balance,
        frozen,
        guardian,
        paused: cfg.paused,
        expiry: BigInt(cfg.expiry),
        maxRelayerFee: BigInt(cfg.maxRelayerFee),
        nativeMaxPerTx: BigInt(lim.maxPerTx),
        nativeDaily: BigInt(lim.dailyLimit),
        nativeRemaining: rem,
        agentKeysetId: agentId,
        agentLeft,
        agentTotal: agentId > 0n ? 2 ** Number(agentKs.height) : 0,
        ownerKeysetId: ownerId,
        ownerLeft,
        ownerTotal: 2 ** Number(ownerKs.height),
      });
      // Address-only filter: Robinhood Chain's public RPC allows 10M blocks per query, but only
      // 100k when several event topics are OR-ed. Events are decoded locally instead.
      const latest = await publicClient.getBlockNumber();
      const floor =
        deployment.deployedAtBlock !== null && publicConfig.chainId === deployment.chainId
          ? BigInt(deployment.deployedAtBlock)
          : 0n;
      const recent = latest > HISTORY_BLOCKS ? latest - HISTORY_BLOCKS : 0n;
      const from = recent > floor ? recent : floor;
      const raw = await publicClient
        .getLogs({ address: vault, fromBlock: from, toBlock: "latest" })
        .catch((e: unknown) => {
          console.warn("history query failed:", e instanceof Error ? e.message : String(e));
          return [];
        });
      const logs = parseEventLogs({ abi: agentVaultAbi, logs: raw });
      setHistory(
        logs
          .filter((l) => l.eventName !== "LeafUsed" && l.eventName !== "Received")
          .slice(-50)
          .reverse()
          .map((l) => ({
            block: l.blockNumber!,
            tx: l.transactionHash!,
            name: l.eventName!,
            detail: Object.entries((l.args ?? {}) as Record<string, unknown>)
              .filter(([k]) => k !== "returnData")
              .map(([k, v]) => `${k}=${typeof v === "bigint" ? v.toString() : String(v)}`)
              .join(" "),
          })),
      );
    } catch (e) {
      setStatus(null);
      setError(errMsg(e));
    }
  }, [vault, publicClient, read]);

  useEffect(() => {
    // Loading on-chain data when the vault changes is the intended side effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  async function unlock() {
    if (!ownerFileText || !vault || !publicClient) return;
    setError(null);
    if (ownerPass.length < MIN_PASSPHRASE_LENGTH)
      return setError("Enter the owner backup passphrase.");
    setBusy("Decrypting the owner key file…");
    await nextFrame();
    try {
      const file = parseKeyFile(JSON.parse(ownerFileText));
      const info = keyFileInfo(file);
      if (info.kind !== "owner") throw new Error("This is not an OWNER key file.");
      if (getAddress(info.vault) !== vault)
        throw new Error("This key file belongs to another vault.");
      if (info.chainId !== BigInt(publicClient.chain!.id))
        throw new Error("This key file is for another chain.");
      const keyset: Keyset = await decryptKeyFile(file, ownerPass);
      const kk = keysetKey(info.chainId, info.vault, info.keysetId);
      const state = await LeafStateManager.open(new IndexedDbStateBackend(kk), {
        keysetKey: kk,
        size: keyset.size,
      });
      setOwner(
        new OwnerClient({
          publicClient,
          vault,
          keyset,
          state,
          ...(wallet ? { submitter: { type: "direct" as const, wallet } } : {}),
        }),
      );
      setOwnerPass("");
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  /** Runs an owner action with the wallet as gas payer. */
  async function ownerAction(label: string, fn: (c: OwnerClient) => Promise<{ txHash?: Hex }>) {
    if (!owner || !wallet || !publicClient)
      return setError("Unlock the owner key file and connect a wallet (it pays gas only).");
    setError(null);
    setResult(null);
    setBusy(`${label}: signing with a one-time owner key…`);
    try {
      const c = new OwnerClient({
        publicClient,
        vault: owner.vault,
        keyset: owner.keyset,
        state: owner.state,
        submitter: { type: "direct", wallet },
      });
      const r = await fn(c);
      setResult({ msg: `${label}: done`, ...(r.txHash ? { tx: r.txHash } : {}) });
      await refresh();
    } catch (e) {
      setError(`${label} failed: ${errMsg(e)}`);
    } finally {
      setBusy(null);
    }
  }

  async function refill() {
    if (refillPass.length < MIN_PASSPHRASE_LENGTH)
      return setError(`Agent passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`);
    await ownerAction("Refill", async (c) => {
      const nextId = await c.nextKeysetId();
      setBusy("Generating the new agent keyset…");
      await nextFrame();
      const ks = Keyset.generate({
        chainId: BigInt(publicClient!.chain!.id),
        vault: c.vault,
        keysetId: nextId,
        height: refillHeight,
      });
      const file = await encryptKeyset(ks, "agent", refillPass, { scryptN: publicConfig.scryptN });
      // Offer the key file before submitting: if the tx succeeds the agent needs it.
      downloadJson(`qkey-agent-${c.vault.slice(0, 10)}-ks${nextId}.keyset.json`, file);
      let maxFee = 0n;
      if (publicConfig.factory) {
        const fm = (await publicClient!.readContract({
          address: publicConfig.factory,
          abi: vaultFactoryAbi,
          functionName: "feeManager",
        })) as Address;
        if (fm !== zeroAddress)
          maxFee = (await publicClient!.readContract({
            address: fm,
            abi: feeManagerAbi,
            functionName: "quoteRefill",
            args: [false],
          })) as bigint;
      }
      setBusy("Refill: signing with a one-time owner key…");
      return c.refill({
        root: ks.info.root,
        height: refillHeight,
        expectedKeysetId: nextId,
        maxFee,
      });
    });
  }

  async function rotateOwner() {
    if (rotatePass.length < MIN_PASSPHRASE_LENGTH)
      return setError(`New owner passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`);
    const cur = owner;
    await ownerAction("Rotate owner keyset", async (c) => {
      const nextId = await c.nextKeysetId();
      setBusy("Generating the new owner keyset…");
      await nextFrame();
      const height = Math.round(Math.log2(c.keyset.size));
      const ks = Keyset.generate({
        chainId: BigInt(publicClient!.chain!.id),
        vault: c.vault,
        keysetId: nextId,
        height,
      });
      const file = await encryptKeyset(ks, "owner", rotatePass, { scryptN: publicConfig.scryptN });
      // The new backup is downloaded BEFORE the rotation is submitted.
      downloadJson(`qkey-owner-${c.vault.slice(0, 10)}-ks${nextId}.keyset.json`, file);
      setBusy("Rotate: signing with a one-time owner key…");
      const r = await c.rotateOwnerKeyset({ root: ks.info.root, height, expectedKeysetId: nextId });
      await cur?.state.close();
      setOwner(null);
      setRotatePass("");
      return r;
    });
  }

  async function freeze() {
    if (!wallet || !publicClient || !vault) return;
    setError(null);
    setBusy("Freeze: waiting for the guardian wallet…");
    try {
      const hash = await wallet.writeContract({
        address: vault,
        abi: agentVaultAbi,
        functionName: "freeze",
        chain: publicClient.chain,
        account: wallet.account,
      });
      await publicClient.waitForTransactionReceipt({ hash });
      setResult({ msg: "Vault frozen", tx: hash });
      await refresh();
    } catch (e) {
      setError(`Freeze failed: ${errMsg(e)}`);
    } finally {
      setBusy(null);
    }
  }

  const isGuardian = status && address && status.guardian.toLowerCase() === address.toLowerCase();

  return (
    <div className="space-y-6">
      <div className="card flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field label="Vault address">
          <input
            className="input"
            data-testid="vault-input"
            placeholder="0x…"
            value={vaultInput}
            onChange={(e) => setVaultInput(e.target.value)}
          />
        </Field>
        <button
          className="btn-primary sm:w-40"
          onClick={() =>
            isAddress(vaultInput)
              ? setVault(getAddress(vaultInput))
              : setError("Enter a valid vault address.")
          }
        >
          Load
        </button>
        <button className="btn-ghost sm:w-32" onClick={() => void refresh()} disabled={!vault}>
          Refresh
        </button>
      </div>

      {status && vault ? (
        <div className="grid gap-4 md:grid-cols-4" data-testid="vault-status">
          <Stat label="Balance" value={`${formatEth(status.balance)} ETH`} />
          <Stat
            label="Agent keys left"
            value={
              status.agentKeysetId > 0n ? `${status.agentLeft} / ${status.agentTotal}` : "none"
            }
            sub={`keyset #${status.agentKeysetId}`}
            warn={status.agentTotal > 0 && Number(status.agentLeft) < status.agentTotal * 0.2}
          />
          <Stat
            label="Remaining today"
            value={`${formatEth(status.nativeRemaining)} ETH`}
            sub={`daily ${formatEth(status.nativeDaily)} · per tx ${formatEth(status.nativeMaxPerTx)}`}
          />
          <Stat
            label="Owner keys left"
            value={`${status.ownerLeft} / ${status.ownerTotal}`}
            sub={`keyset #${status.ownerKeysetId}`}
            warn={status.ownerLeft <= 2n}
          />
          <div className="card md:col-span-4">
            <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm text-neutral-300">
              <span>
                Vault: <AddressLink address={vault} />
              </span>
              <span data-testid="frozen-state">
                State:{" "}
                {status.frozen ? (
                  <b className="text-red-300">FROZEN</b>
                ) : status.paused ? (
                  <b className="text-amber-300">paused</b>
                ) : (
                  <b className="text-accent">active</b>
                )}
              </span>
              <span>
                Guardian:{" "}
                {status.guardian === zeroAddress ? (
                  "none"
                ) : (
                  <AddressLink address={status.guardian} />
                )}
              </span>
              <span>
                Policy expiry:{" "}
                {status.expiry === 0n
                  ? "never"
                  : new Date(Number(status.expiry) * 1000).toLocaleString()}
              </span>
              <span>Max relayer fee: {formatEth(status.maxRelayerFee)} ETH</span>
            </div>
          </div>
        </div>
      ) : null}

      {vault && status ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="card space-y-4">
            <h3 className="text-lg font-medium">Owner key file</h3>
            {owner ? (
              <Notice kind="ok">
                Owner key file unlocked for this session ({owner.state.remaining()} keys left
                locally). It stays in memory only.
              </Notice>
            ) : (
              <>
                <Field label="Encrypted owner backup (.json)">
                  <input
                    className="input"
                    type="file"
                    accept="application/json,.json"
                    data-testid="owner-file"
                    onChange={async (e) =>
                      setOwnerFileText((await e.target.files?.[0]?.text()) ?? null)
                    }
                  />
                </Field>
                <Field label="Passphrase">
                  <input
                    className="input"
                    type="password"
                    data-testid="unlock-pass"
                    value={ownerPass}
                    onChange={(e) => setOwnerPass(e.target.value)}
                  />
                </Field>
                <button
                  className="btn-primary"
                  onClick={unlock}
                  disabled={!ownerFileText || !!busy}
                  data-testid="unlock"
                >
                  Unlock
                </button>
              </>
            )}
            {owner ? (
              <div className="border-t border-white/10 pt-4">
                <h4 className="mb-2 font-medium">Rotate owner keyset</h4>
                <p className="mb-3 text-xs text-neutral-500">
                  Replaces the owner keys (if the backup may be compromised or keys run low). The
                  new encrypted backup downloads first; the old one stops working.
                </p>
                <div className="flex gap-2">
                  <input
                    className="input"
                    type="password"
                    placeholder="new owner passphrase"
                    value={rotatePass}
                    onChange={(e) => setRotatePass(e.target.value)}
                    autoComplete="new-password"
                  />
                  <button className="btn-ghost" onClick={rotateOwner} disabled={!!busy}>
                    Rotate
                  </button>
                </div>
              </div>
            ) : null}
            <div className="border-t border-white/10 pt-4">
              <h4 className="mb-2 font-medium">Guardian</h4>
              <p className="mb-3 text-xs text-neutral-500">
                The guardian (ECDSA) can only freeze. Unfreezing needs an owner key.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  className="btn-danger"
                  onClick={freeze}
                  disabled={!isGuardian || status.frozen || !!busy}
                  data-testid="freeze"
                >
                  Freeze (guardian)
                </button>
                <button
                  className="btn-ghost"
                  onClick={() => ownerAction("Unfreeze", (c) => c.unfreeze())}
                  disabled={!owner || !status.frozen || !!busy}
                  data-testid="unfreeze"
                >
                  Unfreeze (owner)
                </button>
              </div>
            </div>
          </section>

          <section className="card space-y-4">
            <h3 className="text-lg font-medium">Refill agent keys</h3>
            <p className="text-xs text-neutral-500">
              Registers a new agent keyset; the previous one stops working. The new agent key file
              downloads first.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="New keyset size">
                <select
                  className="input"
                  value={refillHeight}
                  onChange={(e) => setRefillHeight(Number(e.target.value))}
                >
                  {[4, 5, 6, 7, 8, 9, 10].map((h) => (
                    <option key={h} value={h}>
                      {2 ** h} keys
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="New agent passphrase">
                <input
                  className="input"
                  type="password"
                  value={refillPass}
                  onChange={(e) => setRefillPass(e.target.value)}
                  autoComplete="new-password"
                />
              </Field>
            </div>
            <button className="btn-primary" onClick={refill} disabled={!owner || !!busy}>
              Refill
            </button>
            <div className="border-t border-white/10 pt-4">
              <h4 className="mb-2 font-medium">Revoke keyset</h4>
              <div className="flex gap-2">
                <input
                  className="input"
                  placeholder={`keyset id (active: ${status.agentKeysetId})`}
                  value={revokeId}
                  onChange={(e) => setRevokeId(e.target.value)}
                />
                <button
                  className="btn-danger"
                  disabled={!owner || !/^\d+$/.test(revokeId) || !!busy}
                  onClick={() => ownerAction("Revoke", (c) => c.revoke(BigInt(revokeId)))}
                >
                  Revoke
                </button>
              </div>
            </div>
          </section>

          <section className="card space-y-4">
            <h3 className="text-lg font-medium">Withdraw</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="To">
                <input
                  className="input"
                  data-testid="wd-to"
                  placeholder="0x…"
                  value={wdTo}
                  onChange={(e) => setWdTo(e.target.value)}
                />
              </Field>
              <Field label="Amount">
                <input
                  className="input"
                  data-testid="wd-amount"
                  placeholder="1.0"
                  value={wdAmount}
                  onChange={(e) => setWdAmount(e.target.value)}
                />
              </Field>
              <Field label="Token (empty = ETH)">
                <input
                  className="input"
                  placeholder="0x… (18 decimals)"
                  value={wdToken}
                  onChange={(e) => setWdToken(e.target.value)}
                />
              </Field>
            </div>
            <button
              className="btn-primary"
              data-testid="withdraw"
              disabled={!owner || !isAddress(wdTo) || !wdAmount || !!busy}
              onClick={() =>
                ownerAction("Withdraw", (c) =>
                  c.withdraw({
                    to: getAddress(wdTo),
                    amount: wdToken ? parseUnits(wdAmount, 18) : parseEther(wdAmount),
                    ...(wdToken && isAddress(wdToken) ? { token: getAddress(wdToken) } : {}),
                  }),
                )
              }
            >
              Withdraw
            </button>
          </section>

          <section className="card space-y-4 lg:col-span-2">
            <h3 className="text-lg font-medium">Edit policy</h3>
            <p className="text-xs text-neutral-500">
              Saving replaces the policy config and the limits listed here (set a limit to 0 to
              disable a token). Allowlist entries listed here are added; prefix the function with a
              minus sign (for example -native) to remove an entry.
            </p>
            <PolicyEditor value={policy} onChange={setPolicy} />
            <button
              className="btn-primary"
              disabled={!owner || !!busy}
              onClick={() =>
                ownerAction("Set policy", async (c) => {
                  const b = await publicClient!.getBlock();
                  return c.setPolicy(toPolicyInput(policy, b.timestamp));
                })
              }
            >
              Save policy
            </button>
          </section>
        </div>
      ) : null}

      {busy ? <Notice kind="info">{busy}</Notice> : null}
      {error ? <Notice kind="error">{error}</Notice> : null}
      {result ? (
        <Notice kind="ok">
          {result.msg}
          {result.tx ? (
            <>
              {" "}
              (tx <TxLink hash={result.tx} />)
            </>
          ) : null}
        </Notice>
      ) : null}

      {vault && status ? (
        <section className="card">
          <h3 className="mb-4 text-lg font-medium">History</h3>
          {history.length === 0 ? (
            <p className="text-sm text-neutral-500">No events found in recent blocks.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm" data-testid="history">
                <thead className="text-xs text-neutral-500 uppercase">
                  <tr>
                    <th className="py-2 pr-4">Block</th>
                    <th className="py-2 pr-4">Event</th>
                    <th className="py-2 pr-4">Details</th>
                    <th className="py-2">Tx</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((h) => (
                    <tr
                      key={`${h.tx}-${h.name}-${h.detail}`}
                      className="border-t border-white/5 align-top"
                    >
                      <td className="py-2 pr-4 font-mono">{h.block.toString()}</td>
                      <td className="py-2 pr-4">{h.name}</td>
                      <td className="py-2 pr-4 font-mono text-xs break-all text-neutral-400">
                        {h.detail}
                      </td>
                      <td className="py-2">
                        <TxLink hash={h.tx} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  warn,
}: {
  label: string;
  value: string;
  sub?: string;
  warn?: boolean;
}) {
  return (
    <div className={`card ${warn ? "border-amber-400/40" : ""}`}>
      <div className="label">{label}</div>
      <div className="font-mono text-xl text-white">{value}</div>
      {sub ? <div className="mt-1 text-xs text-neutral-500">{sub}</div> : null}
    </div>
  );
}
