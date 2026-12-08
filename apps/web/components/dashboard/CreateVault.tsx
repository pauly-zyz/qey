"use client";

import { useState } from "react";
import { useAccount, usePublicClient, useWalletClient } from "wagmi";
import { getAddress, isAddress, keccak256, toHex, zeroAddress, type Address, type Hex } from "viem";
import {
  Keyset,
  MIN_PASSPHRASE_LENGTH,
  createVaultArgs,
  encryptKeyset,
  feeManagerAbi,
  predictVaultAddress,
  vaultFactoryAbi,
  type KeyFileV1,
} from "@qey/sdk";
import { publicConfig } from "@/lib/config";
import { downloadJson, nextFrame } from "@/lib/download";
import { defaultPolicyForm, toPolicyInput, type PolicyForm } from "@/lib/policy-form";
import { PolicyEditor } from "./PolicyEditor";
import { AddressLink, Field, Notice, TxLink, errMsg } from "./ui";

type Prepared = {
  salt: Hex;
  vault: Address;
  ownerKs: Keyset;
  agentKs: Keyset;
  ownerFile: KeyFileV1;
};

const HEIGHTS = [4, 5, 6, 7, 8, 9, 10];

export function CreateVault({ onCreated }: { onCreated: (vault: Address) => void }) {
  const { address, isConnected } = useAccount();
  const publicClient = usePublicClient();
  const { data: wallet } = useWalletClient();
  const [policy, setPolicy] = useState<PolicyForm>(defaultPolicyForm);
  const [ownerHeight, setOwnerHeight] = useState(5);
  const [agentHeight, setAgentHeight] = useState(7);
  const [guardian, setGuardian] = useState("");
  const [ownerPass, setOwnerPass] = useState("");
  const [ownerPass2, setOwnerPass2] = useState("");
  const [agentPass, setAgentPass] = useState("");
  const [agentPass2, setAgentPass2] = useState("");
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [backupDownloaded, setBackupDownloaded] = useState(false);
  const [backupConfirmed, setBackupConfirmed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ vault: Address; tx: Hex } | null>(null);
  const [agentDownloaded, setAgentDownloaded] = useState(false);

  const factory = publicConfig.factory;

  function validate(): string | null {
    if (!factory) return "VaultFactory address is not configured (NEXT_PUBLIC_QKEY_FACTORY).";
    if (!isConnected || !address)
      return "Connect a wallet first. It only pays gas and never controls the vault.";
    if (ownerPass.length < MIN_PASSPHRASE_LENGTH)
      return `Owner passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`;
    if (ownerPass !== ownerPass2) return "Owner passphrases do not match.";
    if (agentPass.length < MIN_PASSPHRASE_LENGTH)
      return `Agent passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`;
    if (agentPass !== agentPass2) return "Agent passphrases do not match.";
    if (agentPass === ownerPass)
      return "Use different passphrases for the owner and the agent key files.";
    if (guardian && !isAddress(guardian)) return "Guardian must be an address (or empty).";
    return null;
  }

  async function prepare() {
    setError(null);
    const v = validate();
    if (v) return setError(v);
    try {
      toPolicyInput(policy, 0n); // validate early
      setBusy("Generating keys in your browser…");
      await nextFrame();
      const salt = keccak256(toHex(crypto.getRandomValues(new Uint8Array(32))));
      const vault = await predictVaultAddress(publicClient!, factory!, address!, salt);
      const chainId = BigInt(publicClient!.chain!.id);
      const ownerKs = Keyset.generate({ chainId, vault, keysetId: 1n, height: ownerHeight });
      await nextFrame();
      const agentKs = Keyset.generate({ chainId, vault, keysetId: 2n, height: agentHeight });
      setBusy("Encrypting the owner backup (scrypt)…");
      await nextFrame();
      const ownerFile = await encryptKeyset(ownerKs, "owner", ownerPass, {
        scryptN: publicConfig.scryptN,
      });
      setPrepared({ salt, vault, ownerKs, agentKs, ownerFile });
      setBackupDownloaded(false);
      setBackupConfirmed(false);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  function downloadBackup() {
    if (!prepared) return;
    downloadJson(`qkey-owner-${prepared.vault.slice(0, 10)}.keyset.json`, prepared.ownerFile);
    setBackupDownloaded(true);
  }

  async function create() {
    if (!prepared || !wallet || !publicClient || !factory) return;
    setError(null);
    try {
      setBusy("Waiting for your wallet…");
      const block = await publicClient.getBlock();
      const policyInput = toPolicyInput(policy, block.timestamp);
      const feeManager = (await publicClient.readContract({
        address: factory,
        abi: vaultFactoryAbi,
        functionName: "feeManager",
      })) as Address;
      const fee =
        feeManager === zeroAddress
          ? 0n
          : ((await publicClient.readContract({
              address: feeManager,
              abi: feeManagerAbi,
              functionName: "quoteCreate",
              args: [false],
            })) as bigint);
      const hash = await wallet.writeContract({
        address: factory,
        abi: vaultFactoryAbi,
        functionName: "createVault",
        args: createVaultArgs({
          salt: prepared.salt,
          ownerRoot: prepared.ownerKs.info.root,
          ownerHeight,
          agentRoot: prepared.agentKs.info.root,
          agentHeight,
          guardian: guardian ? getAddress(guardian) : zeroAddress,
          policy: policyInput,
        }),
        value: fee,
        chain: publicClient.chain,
        account: wallet.account,
      });
      setBusy("Waiting for confirmation…");
      const r = await publicClient.waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new Error("createVault transaction reverted");
      setCreated({ vault: prepared.vault, tx: hash });
      localStorage.setItem("qkey:lastVault", prepared.vault);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  async function downloadAgent() {
    if (!prepared) return;
    setBusy("Encrypting the agent key file…");
    await nextFrame();
    try {
      const f = await encryptKeyset(prepared.agentKs, "agent", agentPass, {
        scryptN: publicConfig.scryptN,
      });
      downloadJson(`qkey-agent-${prepared.vault.slice(0, 10)}-ks2.keyset.json`, f);
      setAgentDownloaded(true);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  if (created) {
    return (
      <div className="space-y-5" data-testid="vault-created">
        <Notice kind="ok">
          Vault created at <AddressLink address={created.vault} /> (tx <TxLink hash={created.tx} />
          ).
        </Notice>
        <div className="card space-y-3">
          <h3 className="font-medium">Last step: the agent key file</h3>
          <p className="text-sm text-neutral-400">
            Download the encrypted agent key file and give it to your agent (SDK or MCP server) with
            its passphrase. It can only act within the policy you set.
          </p>
          <button
            className="btn-primary"
            onClick={downloadAgent}
            disabled={!!busy}
            data-testid="download-agent"
          >
            Download agent key file
          </button>
          {agentDownloaded ? <Notice kind="ok">Agent key file downloaded.</Notice> : null}
        </div>
        <Notice kind="info">
          Send HYPE (or tokens) to the vault address to fund it. Keep the owner backup offline.
        </Notice>
        <button className="btn-ghost" onClick={() => onCreated(created.vault)}>
          Manage this vault →
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <section className="card space-y-5">
        <h3 className="text-lg font-medium">1. Keys</h3>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field
            label="Owner keys"
            hint="Each owner action uses one key. The last key is reserved for rotation."
          >
            <select
              className="input"
              value={ownerHeight}
              onChange={(e) => setOwnerHeight(Number(e.target.value))}
            >
              {HEIGHTS.map((h) => (
                <option key={h} value={h}>
                  {2 ** h} keys
                </option>
              ))}
            </select>
          </Field>
          <Field label="Agent keys" hint="One key per agent transaction. Refill later.">
            <select
              className="input"
              value={agentHeight}
              onChange={(e) => setAgentHeight(Number(e.target.value))}
            >
              {HEIGHTS.map((h) => (
                <option key={h} value={h}>
                  {2 ** h} keys
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Guardian (optional)"
            hint="An ECDSA address that can ONLY freeze the vault."
          >
            <input
              className="input"
              placeholder="0x…"
              value={guardian}
              onChange={(e) => setGuardian(e.target.value)}
            />
          </Field>
          <Field label="Owner backup passphrase">
            <input
              className="input"
              type="password"
              data-testid="owner-pass"
              value={ownerPass}
              onChange={(e) => setOwnerPass(e.target.value)}
              autoComplete="new-password"
            />
          </Field>
          <Field label="Repeat owner passphrase">
            <input
              className="input"
              type="password"
              data-testid="owner-pass2"
              value={ownerPass2}
              onChange={(e) => setOwnerPass2(e.target.value)}
              autoComplete="new-password"
            />
          </Field>
          <div />
          <Field label="Agent key file passphrase">
            <input
              className="input"
              type="password"
              data-testid="agent-pass"
              value={agentPass}
              onChange={(e) => setAgentPass(e.target.value)}
              autoComplete="new-password"
            />
          </Field>
          <Field label="Repeat agent passphrase">
            <input
              className="input"
              type="password"
              data-testid="agent-pass2"
              value={agentPass2}
              onChange={(e) => setAgentPass2(e.target.value)}
              autoComplete="new-password"
            />
          </Field>
        </div>
      </section>

      <section className="card space-y-5">
        <h3 className="text-lg font-medium">2. Policy</h3>
        <PolicyEditor value={policy} onChange={setPolicy} />
      </section>

      <section className="card space-y-4">
        <h3 className="text-lg font-medium">3. Generate, back up, create</h3>
        <button className="btn-primary" onClick={prepare} disabled={!!busy} data-testid="generate">
          {prepared ? "Regenerate keys" : "Generate keys in browser"}
        </button>
        {prepared ? (
          <div className="space-y-4">
            <p className="text-sm text-neutral-300">
              Vault address (predicted): <AddressLink address={prepared.vault} />
            </p>
            <Notice kind="warn">
              Your owner keys exist only in this browser tab. Without the backup file and its
              passphrase you can never refill, change the policy or withdraw. Nobody can recover
              them for you.
            </Notice>
            <button className="btn-ghost" onClick={downloadBackup} data-testid="download-owner">
              Download encrypted owner backup
            </button>
            <label className="flex items-start gap-2 text-sm text-neutral-300">
              <input
                type="checkbox"
                data-testid="backup-confirm"
                disabled={!backupDownloaded}
                checked={backupConfirmed}
                onChange={(e) => setBackupConfirmed(e.target.checked)}
              />
              I stored the owner backup file and its passphrase in a safe place (ideally offline and
              in two locations).
            </label>
            <button
              className="btn-primary"
              onClick={create}
              disabled={!backupDownloaded || !backupConfirmed || !!busy}
              data-testid="create"
            >
              Create vault
            </button>
          </div>
        ) : null}
      </section>

      {busy ? <Notice kind="info">{busy}</Notice> : null}
      {error ? <Notice kind="error">{error}</Notice> : null}
    </div>
  );
}
