import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Code } from "@/components/Code";
import { Footer } from "@/components/Footer";
import { Nav } from "@/components/Nav";
import { explorerAddress } from "@/lib/config";
import { deployment, networkName } from "@/lib/deployment";
import { formatEther } from "viem";

export const metadata: Metadata = {
  title: "Docs",
  description:
    "Quickstart, developer guide, FAQ, recovery and security model for QKEY Agent Vaults on Robinhood Chain.",
};

const toc = [
  { id: "quickstart", label: "Quickstart for owners" },
  { id: "developers", label: "Developers (SDK, MCP, relayer)" },
  { id: "faq", label: "FAQ" },
  { id: "recovery", label: "Recovery" },
  { id: "security", label: "Security model" },
  { id: "contracts", label: "Contracts" },
];

const faq: { q: string; a: ReactNode }[] = [
  {
    q: "Is QKEY quantum-proof?",
    a: (
      <>
        No, and no product on {networkName} can honestly claim that today. QKEY makes{" "}
        <strong>fund authorization inside the vault</strong> rely on hash-based one-time signatures
        (WOTS+), which known quantum algorithms do not break efficiently. {networkName} itself, its
        settlement layer, the relayer and the optional guardian still use ECDSA.
      </>
    ),
  },
  {
    q: "Why one-time keys?",
    a: "WOTS+ keys are secure for exactly one signature. QKEY gives the agent many of them (a keyset) under one Merkle root, and the vault marks each used key in an on-chain bitmap so it can never be accepted twice.",
  },
  {
    q: "What happens when the agent runs out of keys?",
    a: "It stops. The owner refills with a new keyset from the dashboard. The status output warns when fewer than 20% of the keys are left.",
  },
  {
    q: "What can a compromised agent do?",
    a: "Only what the policy allows: up to the per-transaction and rolling 24-hour limits, to allowlisted targets, before the expiry. Freeze or revoke to stop it.",
  },
  {
    q: "What can the relayer do?",
    a: "Pay gas and submit your signed operations. It cannot change them, and it is reimbursed at most the fee cap you signed and set in the policy. If it refuses service, use another relayer or submit directly from any wallet.",
  },
  {
    q: "What can the guardian do?",
    a: "Only freeze the vault. Unfreezing needs an owner key.",
  },
  {
    q: "Who can upgrade or pause my vault?",
    a: "Nobody. Vaults are not upgradeable and have no admin. The factory owner (a multisig behind a 48-hour timelock) can only cap deposits into vaults and the creation of new vaults during the guarded launch.",
  },
  {
    q: "What does a transaction cost?",
    a: "Signature verification costs about 90k gas on average; a full agent transfer is about 230k gas. At the Robinhood Chain gas price observed at launch preparation (about 0.02 gwei) that is roughly 0.000005 ETH. The relayer fee is capped by your policy.",
  },
  {
    q: "Can I use one agent key file on two servers?",
    a: "No. Each machine would track used keys separately and could sign twice with the same key. Give each agent its own vault or keyset.",
  },
  {
    q: "Is the code audited?",
    a: "Not yet. Until an independent audit is done, keep amounts small; guarded-launch caps limit how much a vault can hold.",
  },
];

const recovery: [string, string][] = [
  ["Lost the owner backup, still have a copy", "Use the copy. Make a second copy now."],
  [
    "Lost the owner passphrase, browser tab still unlocked",
    "Keys are in memory only for that tab: immediately rotate the owner keyset or withdraw everything.",
  ],
  [
    "Lost owner backup and passphrase",
    "The vault cannot be managed. The agent keeps working within its policy until its keys or the policy expiry run out. Policy expiry is your safety net: set one.",
  ],
  [
    "Owner backup may be stolen",
    "Rotate the owner keyset now (new backup), or withdraw to a new vault.",
  ],
  [
    "Owner keys nearly exhausted",
    "Rotate before the last key: the last owner key can only be used for rotation.",
  ],
  ["Agent key file or passphrase lost", "Refill: a new agent keyset replaces the old one."],
  [
    "Agent host compromised",
    "Guardian freeze or owner pause, then revoke the keyset, then refill on a clean host.",
  ],
  [
    "Agent state file lost after a crash",
    "The SDK resyncs used keys from the chain, but a key that signed an operation which never landed is invisible on-chain. Refill rather than continue with the same key file.",
  ],
  [
    "Vault is frozen",
    "Only an owner key can unfreeze (Manage vault, Unfreeze). Investigate first: the guardian froze it for a reason.",
  ],
];

const contracts: [string, string | null, string][] = [
  ["VaultFactory", deployment.vaultFactory, "Creates vaults (CREATE2); guarded-launch caps"],
  ["FeeManager", deployment.feeManager, "Creation and refill fees, split and distribution"],
  ["RelayerRegistry", deployment.relayerRegistry, "Relayer stakes and fee rewards"],
  ["TimelockController", deployment.timelock, "48 h delay on every fee change"],
  ["Admin multisig (Safe)", deployment.admin, "Proposes timelock calls, sets launch caps"],
];

const sdkSnippet = `import { createPublicClient, http, parseEther } from "viem";
import { QkeyClient, RelayerClient, defineQkeyChain } from "@qey/sdk";
import { openKeyFile } from "@qey/sdk/node";

const chain = defineQkeyChain({
  chainId: 4663, name: "Robinhood Chain", rpcUrl: process.env.QKEY_RPC_URL!,
});
const publicClient = createPublicClient({ chain, transport: http() });
const { keyset, state } = await openKeyFile(process.env.QKEY_KEY_FILE!, process.env.QKEY_PASSPHRASE!);

const agent = new QkeyClient({
  publicClient, vault: keyset.info.vault, keyset, state,
  submitter: { type: "relayer", relayer: new RelayerClient(process.env.QKEY_RELAYER_URL!) },
});

const sim = await agent.simulate({ target: "0xRecipient", value: parseEther("0.1"), data: "0x" });
if (sim.ok) await agent.transfer({ to: "0xRecipient", amount: parseEther("0.1") });
console.log(await agent.getStatus()); // keys left, remaining daily limit
await state.close();`;

const relayerSnippet = `cp .env.example .env   # fill in the RELAYER_* values
docker compose -f apps/relayer/docker-compose.example.yml up -d
curl localhost:8787/v1/health`;

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 border-b border-white/5 pb-12">
      <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
      <div className="mt-5 space-y-4 leading-relaxed text-neutral-300">{children}</div>
    </section>
  );
}

function C({ children }: { children: ReactNode }) {
  return <code className="font-mono text-[0.9em] text-accent">{children}</code>;
}

export default function DocsPage() {
  return (
    <>
      <Nav />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-12">
        <h1 className="text-4xl font-semibold tracking-tight">Docs</h1>
        <p className="mt-3 max-w-2xl text-neutral-400">
          Everything you need to run an Agent Vault. Network: Robinhood Chain mainnet (chain 4663),
          guarded launch with deposit caps. QKEY is unaudited: start with small amounts.
        </p>

        <div className="mt-10 grid gap-10 lg:grid-cols-[220px_1fr]">
          <aside className="lg:sticky lg:top-24 lg:self-start">
            <nav aria-label="Docs sections" className="flex flex-wrap gap-2 lg:flex-col lg:gap-1">
              {toc.map((t) => (
                <a
                  key={t.id}
                  href={`#${t.id}`}
                  className="rounded-lg border border-white/10 px-3 py-1.5 text-sm text-neutral-300 hover:bg-white/5 hover:text-white lg:border-0"
                >
                  {t.label}
                </a>
              ))}
            </nav>
          </aside>

          <div className="min-w-0 space-y-12">
            <Section id="quickstart" title="Quickstart for owners">
              <h3 className="font-medium text-white">Before you start</h3>
              <ul className="list-disc space-y-1 pl-5">
                <li>
                  A browser wallet (for example MetaMask or Rabby) with a little ETH on Robinhood
                  Chain. It only <strong>pays gas</strong>; it never controls the vault.
                </li>
                <li>
                  Two strong passphrases (at least 12 characters): one for the{" "}
                  <strong>owner backup</strong>, one for the <strong>agent key file</strong>. Store
                  them in a password manager.
                </li>
              </ul>
              <h3 className="pt-2 font-medium text-white">Create a vault</h3>
              <ol className="list-decimal space-y-2 pl-5">
                <li>
                  Open the{" "}
                  <Link href="/dashboard" className="text-accent hover:underline">
                    dashboard
                  </Link>
                  , choose <strong>Create vault</strong> and connect your wallet.
                </li>
                <li>
                  Pick key counts. Owner keys are used for owner actions; the last one is reserved
                  for rotation. Agent keys: one per agent transaction (16 to 1,024).
                </li>
                <li>
                  Optional guardian: an address that can only <strong>freeze</strong> the vault, for
                  example your phone wallet.
                </li>
                <li>
                  Set the policy: ETH max per transaction and daily limit (rolling 24 h), ERC-20
                  limits, the allowlist (recipients with <C>native</C>, contract functions such as{" "}
                  <C>transfer(address,uint256)</C>), expiry and maximum relayer fee.
                </li>
                <li>
                  <strong>Generate keys in browser</strong>,{" "}
                  <strong>download the encrypted owner backup</strong>, tick the confirmation, then{" "}
                  <strong>Create vault</strong>. The create button stays disabled until the backup
                  is saved.
                </li>
                <li>
                  Download the <strong>agent key file</strong> and hand it, with its passphrase, to
                  your agent (MCP server or SDK).
                </li>
                <li>Send ETH or tokens to the vault address.</li>
              </ol>
              <h3 className="pt-2 font-medium text-white">Day to day</h3>
              <ul className="list-disc space-y-1 pl-5">
                <li>
                  <strong>Manage vault</strong> shows balance, agent keys left, remaining daily
                  limit and history.
                </li>
                <li>
                  Below 20% agent keys left: <strong>Refill</strong> (needs the owner backup) and
                  give the agent the new key file.
                </li>
                <li>
                  Something wrong? Freeze (guardian), or pause the policy / revoke the agent keyset
                  (owner), then investigate.
                </li>
                <li>
                  Keep the owner backup offline, in two places, separate from its passphrase. Never
                  give it to an agent: the MCP server refuses owner key files.
                </li>
              </ul>
            </Section>

            <Section id="developers" title="Developers">
              <p>
                The TypeScript SDK reserves each one-time key on disk <strong>before</strong>{" "}
                signing and never reuses it, checks the policy locally before a key is spent, and
                cross-checks the digest the vault computes against its own.
              </p>
              <Code title="install">
                {"npm install @qey/sdk viem\nnpx -y @qey/mcp   # MCP server"}
              </Code>
              <Code title="agent.ts — @qey/sdk">{sdkSnippet}</Code>
              <h3 className="pt-2 font-medium text-white">Give an AI agent a vault (MCP)</h3>
              <p>
                The MCP server exposes <C>qkey_status</C>, <C>qkey_transfer</C>, <C>qkey_call</C>,{" "}
                <C>qkey_simulate</C> and <C>qkey_history</C> to Claude Desktop, Claude Code or any
                MCP client. The key file path and passphrase come only from environment variables (
                <C>QKEY_KEY_FILE</C>, <C>QKEY_PASSPHRASE_FILE</C>) and never appear in tool output.
                Every result shows the keys left and the remaining daily limit. Operations reach the
                chain either through a relayer (<C>QKEY_RELAYER_URL</C>) or directly, paid by a
                small gas-only wallet (<C>QKEY_GAS_KEY_FILE</C>, chmod 600) that cannot move vault
                funds. See the{" "}
                <Link href="/#developers" className="text-accent hover:underline">
                  example configuration
                </Link>
                .
              </p>
              <h3 className="pt-2 font-medium text-white">Run a relayer</h3>
              <p>
                The relayer pays gas and is reimbursed by the vault within your caps. It simulates
                every operation before accepting and before broadcasting, and only serves vaults
                registered in the factory.
              </p>
              <Code title="shell">{relayerSnippet}</Code>
            </Section>

            <Section id="faq" title="FAQ">
              <div className="divide-y divide-white/5 rounded-2xl border border-white/10">
                {faq.map((f) => (
                  <details key={f.q} className="group px-5 py-4">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium text-white [&::-webkit-details-marker]:hidden">
                      {f.q}
                      <span
                        className="text-neutral-500 transition group-open:rotate-45"
                        aria-hidden
                      >
                        +
                      </span>
                    </summary>
                    <p className="mt-3 text-neutral-400">{f.a}</p>
                  </details>
                ))}
              </div>
            </Section>

            <Section id="recovery" title="Recovery">
              <p>
                QKEY has <strong>no backdoor</strong>: nobody, including the QKEY team, can recover
                your keys or your funds.
              </p>
              <div className="overflow-hidden rounded-2xl border border-white/10">
                <dl className="divide-y divide-white/5">
                  {recovery.map(([s, d]) => (
                    <div
                      key={s}
                      className="grid gap-1 px-5 py-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-6"
                    >
                      <dt className="font-medium text-white">{s}</dt>
                      <dd className="text-neutral-400">{d}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <p className="text-sm text-neutral-400">
                Why refill instead of continuing: two signatures with one WOTS+ key can let an
                attacker forge a third. If the local state is lost, a fresh keyset is the only safe
                option.
              </p>
            </Section>

            <Section id="security" title="Security model">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="card border-accent/30">
                  <h3 className="font-medium text-accent">Quantum-resistant</h3>
                  <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
                    <li>Authorization of agent and owner operations inside the vault (WOTS+)</li>
                    <li>Policy enforcement: limits, allowlist, expiry, pause</li>
                  </ul>
                </div>
                <div className="card border-amber-400/30">
                  <h3 className="font-medium text-amber-300">Still ECDSA / still trusted</h3>
                  <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
                    <li>{networkName}, its sequencer and its settlement layer</li>
                    <li>The relayer account that pays gas (cannot move vault funds)</li>
                    <li>The optional guardian (can only freeze)</li>
                    <li>Admin keys of the ERC-20 tokens you hold</li>
                    <li>This website&apos;s hosting and its dependencies</li>
                  </ul>
                </div>
              </div>
              <ul className="list-disc space-y-1 pl-5">
                <li>Each key is marked used on-chain before the operation executes.</li>
                <li>
                  Signatures are bound to chain ID, vault, keyset and key index, so they cannot be
                  replayed on another vault or chain.
                </li>
                <li>Vaults are immutable: no proxy, no delegatecall, no admin.</li>
                <li>
                  Fee changes go through a multisig and a 48-hour timelock, with hard-coded caps.
                </li>
                <li>
                  Keys are generated, encrypted and used only in your browser; this site has no
                  backend. For significant value, run the dashboard locally from a verified
                  checkout.
                </li>
              </ul>
            </Section>

            <Section id="contracts" title="Contracts">
              <p>
                {deployment.deployedAtBlock !== null ? (
                  <>
                    {networkName} mainnet (chain {deployment.chainId}), deployed at block{" "}
                    {deployment.deployedAtBlock.toLocaleString("en-US")}.{" "}
                    {deployment.sourceVerified
                      ? "Source code is verified on the explorer."
                      : "Source verification on the explorer is in progress; the sources are in this repository."}
                  </>
                ) : (
                  <>
                    {networkName} mainnet (chain {deployment.chainId}): deployment pending. The
                    addresses appear here once the contracts are live.
                  </>
                )}{" "}
                Vaults themselves have no admin and cannot be upgraded.
              </p>
              <div className="overflow-hidden rounded-2xl border border-white/10">
                <dl className="divide-y divide-white/5">
                  {contracts.map(([name, addr, role]) => {
                    const href = addr ? explorerAddress(addr) : null;
                    return (
                      <div
                        key={name}
                        className="grid gap-1 px-5 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-6"
                      >
                        <dt>
                          <div className="font-medium text-white">{name}</div>
                          <div className="text-sm text-neutral-500">{role}</div>
                        </dt>
                        <dd className="break-all font-mono text-sm">
                          {href ? (
                            <a href={href} className="text-accent hover:underline" rel="noreferrer">
                              {addr}
                            </a>
                          ) : (
                            (addr ?? <span className="text-neutral-500">pending</span>)
                          )}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </div>
              <p className="text-sm text-neutral-400">
                Guarded launch: at most {formatEther(deployment.maxVaultBalanceWei)} ETH per vault
                and {deployment.maxVaults} vaults. Create fee {formatEther(deployment.createFeeWei)}{" "}
                ETH, refill fee {formatEther(deployment.refillFeeWei)} ETH.
              </p>
            </Section>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
