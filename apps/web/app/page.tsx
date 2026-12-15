import Link from "next/link";
import type { ReactNode } from "react";
import { Nav } from "@/components/Nav";
import { Code } from "@/components/Code";
import { Footer } from "@/components/Footer";
import { Mark } from "@/components/Mark";
import { AgentConsole } from "@/components/landing/AgentConsole";
import { KeysetDemo } from "@/components/landing/KeysetDemo";
import { Reveal } from "@/components/fx/Reveal";
import { HashRain } from "@/components/fx/HashRain";
import { Marquee } from "@/components/fx/Marquee";
import { LiveStats } from "@/components/fx/LiveStats";
import { deployment, factoryAddress, isLive, networkName } from "@/lib/deployment";

const Icon = ({ d }: { d: string }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d={d}
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const steps: { n: string; title: string; body: string; icon: string }[] = [
  {
    n: "01",
    title: "Create a vault",
    icon: "M12 3l8 4v5c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V7l8-4z M9 12l2 2 4-4",
    body: "In your browser, generate an owner keyset and an agent keyset: hash-based one-time keys under Merkle roots. Download the encrypted owner backup. Only the two roots and your policy go on-chain.",
  },
  {
    n: "02",
    title: "Set the rules",
    icon: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0 M16 4v4M10 10v4M18 16v4",
    body: "Per-token max per transaction, rolling 24-hour limits, an allowlist of contracts and functions, an expiry date, and a relayer fee cap. The vault enforces them on every agent transaction.",
  },
  {
    n: "03",
    title: "Hand the agent its keys",
    icon: "M15 7a4 4 0 1 1-3.9 5H3v3h3v2h3v-2h2.1A4 4 0 0 1 15 7z M16 10.5h.01",
    body: "Give your agent the encrypted agent key file, through the SDK or the MCP server. Each transaction uses one key, which can never be used again. When the keys run out, the agent stops until you refill.",
  },
];

const specs: [string, string][] = [
  [
    "Keyset",
    "Up to 1,024 one-time keys under one Merkle root. Only the 32-byte root goes on-chain.",
  ],
  [
    "Signature",
    "67 hash chains (n = 32 bytes, w = 16), 2,144 bytes, verified on-chain for about 90k gas.",
  ],
  [
    "Domain separation",
    "Every hash is bound to chain ID, vault, keyset and key index, so a signature cannot be replayed on another vault or chain.",
  ],
  [
    "Owner keys too",
    "Refill, revoke, policy changes and withdrawals are signed by a separate owner keyset. An optional ECDSA guardian can only freeze.",
  ],
];

const sdkSnippet = `import { QkeyClient, RelayerClient } from "@qey/sdk";
import { openKeyFile } from "@qey/sdk/node";

const { keyset, state } = await openKeyFile("agent.keyset.json", process.env.QKEY_PASSPHRASE!);
const agent = new QkeyClient({
  publicClient, vault: keyset.info.vault, keyset, state,
  submitter: { type: "relayer", relayer: new RelayerClient(RELAYER_URL) },
});

await agent.transfer({ to: "0xRecipient", amount: parseEther("0.1") });
console.log(await agent.getStatus()); // keys left, remaining daily limit`;

const mcpSnippet = `{
  "mcpServers": {
    "qkey": {
      "command": "npx",
      "args": ["-y", "@qey/mcp"],
      "env": {
        "QKEY_KEY_FILE": "/path/to/agent.keyset.json",
        "QKEY_PASSPHRASE_FILE": "/path/to/agent.passphrase",
        "QKEY_RPC_URL": "https://rpc.mainnet.chain.robinhood.com",
        "QKEY_CHAIN_ID": "4663",
        "QKEY_GAS_KEY_FILE": "/path/to/gas.key"
      }
    }
  }
}`;

function SectionHead({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="max-w-3xl">
      <p className="eyebrow">{eyebrow}</p>
      <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-4xl">{title}</h2>
      {children ? (
        <div className="mt-4 text-lg leading-relaxed text-neutral-400">{children}</div>
      ) : null}
    </div>
  );
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export default function Home() {
  return (
    <>
      <Nav />
      <main className="flex-1 overflow-x-clip">
        {/* Hero */}
        <section className="spot relative">
          <div className="aurora" />
          <div className="grid-bg absolute inset-0" />
          <HashRain className="absolute inset-0 h-full w-full opacity-70 [mask-image:radial-gradient(ellipse_70%_60%_at_70%_30%,#000,transparent)]" />
          <div className="relative mx-auto grid max-w-6xl grid-cols-1 items-center gap-14 px-6 pt-16 pb-20 sm:pt-24 lg:grid-cols-[1.1fr_0.9fr] lg:pb-20">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-accent/25 bg-accent/[0.08] px-3 py-1 text-xs text-accent">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60 motion-reduce:hidden" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
                </span>
                {isLive ? "Live" : "Launching"} on {networkName} · guarded launch · unaudited
              </p>
              <h1 className="mt-7 text-[2.6rem] leading-[1.05] font-semibold tracking-[-0.03em] text-white sm:text-6xl lg:text-[4.2rem]">
                QKEY — <span className="text-gradient shimmer">Quantum keys</span> for AI agents.
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-neutral-300">
                An Agent Vault where your AI agent holds no private key that could be stolen and
                reused. It holds a set of hash-based one-time keys. Every transaction uses one fresh
                key and must pass your policy before any funds move.
              </p>
              <div className="mt-9 flex flex-wrap gap-3">
                <Link href="/dashboard" className="btn-primary shine px-6 py-3 text-base">
                  Create a vault
                  <span aria-hidden="true">→</span>
                </Link>
                <a href="#how" className="btn-ghost px-6 py-3 text-base">
                  How it works
                </a>
              </div>
              <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-xs text-neutral-500">
                <span>npx -y @qey/mcp</span>
                <span className="h-3 w-px bg-white/15" />
                <span>npm i @qey/sdk</span>
                <span className="h-3 w-px bg-white/15" />
                <span>chain {deployment.chainId}</span>
              </div>
            </div>

            <div className="relative mx-auto w-full max-w-md min-w-0 lg:max-w-none">
              <div className="absolute top-6 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-accent/20 blur-[90px]" />
              <div className="float relative mx-auto -mb-4 w-fit translate-x-6">
                <Mark
                  size={300}
                  animated
                  className="drop-shadow-[0_0_30px_rgba(124,243,200,0.25)]"
                />
              </div>
              <div className="relative">
                <AgentConsole />
              </div>
            </div>
          </div>

          <div className="relative mx-auto max-w-6xl px-6 pb-16">
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 md:grid-cols-4">
              {[
                ["WOTS+", "hash-based signatures"],
                ["1 key = 1 tx", "never reused"],
                ["24 h", "rolling spend limits"],
                ["0", "ECDSA keys hold funds"],
              ].map(([k, v]) => (
                <div key={k} className="bg-[#070a0e]/95 px-5 py-5 backdrop-blur">
                  <dt className="font-mono text-xl whitespace-nowrap text-white sm:text-2xl">
                    {k}
                  </dt>
                  <dd className="mt-1 text-sm text-neutral-500">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-4">
              <LiveStats />
            </div>
          </div>
        </section>

        <Marquee />

        {/* How it works */}
        <section id="how" className="relative mx-auto max-w-6xl scroll-mt-20 px-6 py-24 sm:py-28">
          <Reveal>
            <SectionHead eyebrow="Three steps" title="How it works">
              Set it up once in the browser. After that, your agent transacts on its own, inside the
              limits you chose.
            </SectionHead>
          </Reveal>
          <div className="relative mt-14 grid gap-6 md:grid-cols-3">
            <div className="absolute top-11 right-[16%] left-[16%] hidden h-px bg-gradient-to-r from-accent/0 via-accent/40 to-accent-2/0 md:block">
              <span className="spark" />
            </div>
            {steps.map((s, i) => (
              <Reveal key={s.n} delay={i * 140}>
                <div className="card group h-full bg-[#080b0f] backdrop-blur-none transition hover:-translate-y-1 hover:border-accent/30">
                  <div className="flex items-center justify-between">
                    <div className="grid h-11 w-11 place-items-center rounded-xl border border-accent/25 bg-accent/10 text-accent">
                      <Icon d={s.icon} />
                    </div>
                    <span className="font-mono text-sm text-neutral-600 transition group-hover:text-accent/70">
                      {s.n}
                    </span>
                  </div>
                  <h3 className="mt-5 text-lg font-medium text-white">{s.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-neutral-400">{s.body}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </section>

        {/* WOTS+ */}
        <section
          id="wots"
          className="relative scroll-mt-20 border-y border-white/[0.06] bg-white/[0.015]"
        >
          <div className="mx-auto grid max-w-6xl gap-14 px-6 py-24 sm:py-28 lg:grid-cols-2">
            <div>
              <p className="eyebrow">The cryptography</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                Why WOTS+?
              </h2>
              <p className="mt-5 leading-relaxed text-neutral-300">
                Ordinary wallets use ECDSA. A large enough quantum computer running Shor&apos;s
                algorithm could derive an ECDSA private key from its public key. WOTS+ (Winternitz
                One-Time Signatures) relies only on a hash function (keccak256). Known quantum
                attacks weaken hash functions far less.
              </p>
              <p className="mt-4 leading-relaxed text-neutral-300">
                The trade-off: each WOTS+ key may sign <em>exactly once</em>. A second signature
                with the same key could let an attacker forge messages. QKEY makes single use a hard
                rule: the vault marks each key as used in an on-chain bitmap <em>before</em>{" "}
                executing, and the SDK burns a key on disk before it signs anything.
              </p>
              <ul className="mt-8 grid gap-3 text-sm sm:grid-cols-2">
                {specs.map(([t, d]) => (
                  <li key={t} className="card !p-4">
                    <div className="flex items-center gap-2 font-medium text-white">
                      <span className="h-1.5 w-1.5 rotate-45 bg-accent" />
                      {t}
                    </div>
                    <div className="mt-1.5 leading-relaxed text-neutral-400">{d}</div>
                  </li>
                ))}
              </ul>
            </div>
            <div className="lg:sticky lg:top-24 lg:self-start">
              <Reveal>
                <KeysetDemo />
              </Reveal>
            </div>
          </div>
        </section>

        {/* Limitations */}
        <section id="limits" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-24 sm:py-28">
          <Reveal>
            <SectionHead eyebrow="No hype" title="Honest limitations">
              QKEY is <strong className="text-white">not</strong> &quot;100% quantum-proof&quot;,
              and nothing on {networkName} today can be. Here is what is and isn&apos;t covered.
            </SectionHead>
          </Reveal>
          <div className="mt-12 grid gap-6 md:grid-cols-2">
            <Reveal className="h-full">
              <div className="card h-full border-accent/25 bg-gradient-to-b from-accent/[0.07] to-transparent">
                <h3 className="flex items-center gap-2 font-medium text-accent">
                  <Icon d="M5 12l4 4L19 6" />
                  Quantum-resistant
                </h3>
                <ul className="mt-4 space-y-3 text-sm text-neutral-300">
                  <li className="flex gap-2">
                    <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-accent" />
                    Authorization of funds inside the vault: agent and owner operations
                  </li>
                  <li className="flex gap-2">
                    <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-accent" />
                    Policy enforcement: limits, allowlist, expiry, pause
                  </li>
                </ul>
              </div>
            </Reveal>
            <Reveal delay={140} className="h-full">
              <div className="card h-full border-amber-400/25 bg-gradient-to-b from-amber-400/[0.06] to-transparent">
                <h3 className="flex items-center gap-2 font-medium text-amber-300">
                  <Icon d="M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
                  Still ECDSA / still trusted
                </h3>
                <ul className="mt-4 space-y-3 text-sm text-neutral-300">
                  {[
                    `${networkName} itself, its sequencer and its settlement layer use ECDSA`,
                    "The relayer that pays gas uses an ECDSA account. It cannot move vault funds, but it can refuse service",
                    "The optional guardian is ECDSA. It can only freeze",
                    "Tokens you hold (ERC-20 contracts) have their own admin keys",
                    "Contracts are unaudited. Keep amounts small; launch caps limit deposits until an audit is done",
                    "Lose your owner backup and passphrase and the vault cannot be recovered",
                  ].map((t) => (
                    <li key={t} className="flex gap-2">
                      <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-amber-300" />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
          </div>
        </section>

        {/* Developers */}
        <section
          id="developers"
          className="relative scroll-mt-20 border-t border-white/[0.06] bg-white/[0.015]"
        >
          <div className="mx-auto max-w-6xl px-6 py-24 sm:py-28">
            <Reveal>
              <SectionHead eyebrow="SDK + MCP" title="For developers">
                Use the TypeScript SDK directly, or give any MCP-capable agent (Claude Desktop,
                Claude Code and others) the QKEY tools.
              </SectionHead>
            </Reveal>
            <div className="mt-6 flex flex-wrap gap-2">
              {["qkey_status", "qkey_transfer", "qkey_call", "qkey_simulate", "qkey_history"].map(
                (t) => (
                  <code
                    key={t}
                    className="rounded-lg border border-accent/20 bg-accent/[0.07] px-2.5 py-1 font-mono text-xs text-accent"
                  >
                    {t}
                  </code>
                ),
              )}
            </div>
            <div className="mt-10 grid gap-6 lg:grid-cols-2">
              <Reveal>
                <Code title="agent.ts — @qey/sdk">{sdkSnippet}</Code>
              </Reveal>
              <Reveal delay={140}>
                <Code title="claude_desktop_config.json — @qey/mcp">{mcpSnippet}</Code>
              </Reveal>
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="mx-auto max-w-6xl px-6 py-24">
          <div className="glow-border spot relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-accent/[0.12] via-[#0a0f14] to-accent-2/[0.12] px-8 py-14 sm:px-14">
            <div className="grid-bg absolute inset-0 opacity-60" />
            <div className="absolute -top-10 -right-10 opacity-30 sm:opacity-60">
              <Mark size={260} animated />
            </div>
            <div className="relative max-w-xl">
              <h2 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                Give your agent a vault, not a private key.
              </h2>
              <p className="mt-4 text-neutral-300">
                Create a vault in your browser in a few minutes. Your keys never leave your device.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/dashboard" className="btn-primary shine px-6 py-3 text-base">
                  Open dashboard
                </Link>
                <Link href="/docs" className="btn-ghost px-6 py-3 text-base">
                  Read the docs
                </Link>
              </div>
              <p className="mt-8 font-mono text-xs text-neutral-500">
                {factoryAddress
                  ? `VaultFactory ${short(factoryAddress)} · ${networkName}`
                  : `Mainnet deployment on ${networkName} coming soon`}
              </p>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
