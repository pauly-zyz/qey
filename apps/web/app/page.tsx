import Link from "next/link";
import { Nav } from "@/components/Nav";
import { Code } from "@/components/Code";

const steps = [
  {
    n: "1",
    title: "Create a vault",
    body: "In your browser, generate an owner keyset and an agent keyset: hash-based one-time keys under Merkle roots. Download the encrypted owner backup. Only the two roots and your policy go on-chain.",
  },
  {
    n: "2",
    title: "Set the rules",
    body: "Per-token max per transaction, rolling 24-hour limits, an allowlist of contracts and functions, an expiry date, and a relayer fee cap. The vault enforces them on every agent transaction.",
  },
  {
    n: "3",
    title: "Hand the agent its keys",
    body: "Give your agent the encrypted agent key file, through the SDK or the MCP server. Each transaction uses one key, which can never be used again. When the keys run out, the agent stops until you refill.",
  },
];

const sdkSnippet = `import { QeyClient, RelayerClient } from "@qey/sdk";
import { openKeyFile } from "@qey/sdk/node";

const { keyset, state } = await openKeyFile("agent.keyset.json", process.env.QEY_PASSPHRASE!);
const agent = new QeyClient({
  publicClient, vault: keyset.info.vault, keyset, state,
  submitter: { type: "relayer", relayer: new RelayerClient(RELAYER_URL) },
});

await agent.transfer({ to: "0xRecipient", amount: parseEther("0.1") });
console.log(await agent.getStatus()); // keys left, remaining daily limit`;

const mcpSnippet = `{
  "mcpServers": {
    "qey": {
      "command": "node",
      "args": ["/path/to/qey/packages/mcp/dist/index.js"],
      "env": {
        "QEY_KEY_FILE": "/path/to/agent.keyset.json",
        "QEY_PASSPHRASE_FILE": "/path/to/agent.passphrase",
        "QEY_RPC_URL": "https://testnet-rpc.elysium.kinetiq.xyz",
        "QEY_CHAIN_ID": "99801",
        "QEY_RELAYER_URL": "https://your-relayer.example"
      }
    }
  }
}`;

export default function Home() {
  return (
    <>
      <Nav />
      <main>
        <section className="grid-bg border-b border-white/5">
          <div className="mx-auto max-w-6xl px-6 pt-20 pb-24 sm:pt-28">
            <p className="mb-6 inline-flex items-center gap-2 rounded-full border border-accent/30 bg-accent/10 px-3 py-1 text-xs text-accent">
              On Elysium · testnet preview · unaudited
            </p>
            <h1 className="max-w-4xl text-4xl font-semibold tracking-tight sm:text-6xl">
              QEY — Quantum keys for AI agents.
            </h1>
            <p className="mt-6 max-w-2xl text-lg text-neutral-300">
              An Agent Vault where your AI agent holds no private key that could be stolen and
              reused. It holds a set of hash-based one-time keys. Every transaction uses one fresh
              key and must pass your policy before any funds move.
            </p>
            <div className="mt-10 flex flex-wrap gap-3">
              <Link href="/dashboard" className="btn-primary px-6 py-3 text-base">
                Create a vault
              </Link>
              <a href="#how" className="btn-ghost px-6 py-3 text-base">
                How it works
              </a>
            </div>
            <dl className="mt-16 grid max-w-3xl grid-cols-2 gap-6 sm:grid-cols-4">
              {[
                ["WOTS+", "hash-based signatures"],
                ["1 key = 1 tx", "never reused"],
                ["24 h", "rolling spend limits"],
                ["0", "ECDSA keys hold funds"],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="font-mono text-2xl text-white">{k}</dt>
                  <dd className="text-sm text-neutral-400">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section id="how" className="mx-auto max-w-6xl px-6 py-24">
          <h2 className="text-3xl font-semibold tracking-tight">How it works</h2>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {steps.map((s) => (
              <div key={s.n} className="card">
                <div className="mb-4 grid h-9 w-9 place-items-center rounded-full bg-accent/15 font-mono text-accent">
                  {s.n}
                </div>
                <h3 className="text-lg font-medium">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-neutral-400">{s.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="wots" className="border-y border-white/5 bg-white/[0.02]">
          <div className="mx-auto grid max-w-6xl gap-12 px-6 py-24 md:grid-cols-2">
            <div>
              <h2 className="text-3xl font-semibold tracking-tight">Why WOTS+?</h2>
              <p className="mt-4 text-neutral-300">
                Ordinary wallets use ECDSA. A large enough quantum computer running Shor&apos;s
                algorithm could derive an ECDSA private key from its public key. WOTS+ (Winternitz
                One-Time Signatures) relies only on a hash function (keccak256). Known quantum
                attacks weaken hash functions far less.
              </p>
              <p className="mt-4 text-neutral-300">
                The trade-off: each WOTS+ key may sign <em>exactly once</em>. A second signature
                with the same key could let an attacker forge messages. QEY makes single use a hard
                rule: the vault marks each key as used in an on-chain bitmap <em>before</em>{" "}
                executing, and the SDK burns a key on disk before it signs anything.
              </p>
            </div>
            <ul className="space-y-4 text-sm">
              {[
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
              ].map(([t, d]) => (
                <li key={t} className="card !p-5">
                  <div className="font-medium text-white">{t}</div>
                  <div className="mt-1 text-neutral-400">{d}</div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="limits" className="mx-auto max-w-6xl px-6 py-24">
          <h2 className="text-3xl font-semibold tracking-tight">Honest limitations</h2>
          <p className="mt-4 max-w-3xl text-neutral-300">
            QEY is <strong>not</strong> &quot;100% quantum-proof&quot;, and nothing on Elysium today
            can be. Here is what is and isn&apos;t covered.
          </p>
          <div className="mt-10 grid gap-6 md:grid-cols-2">
            <div className="card border-accent/30">
              <h3 className="font-medium text-accent">Quantum-resistant</h3>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-neutral-300">
                <li>Authorization of funds inside the vault: agent and owner operations</li>
                <li>Policy enforcement: limits, allowlist, expiry, pause</li>
              </ul>
            </div>
            <div className="card border-amber-400/30">
              <h3 className="font-medium text-amber-300">Still ECDSA / still trusted</h3>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-neutral-300">
                <li>Elysium itself, its sequencer and its settlement to HyperEVM use ECDSA</li>
                <li>
                  The relayer that pays gas uses an ECDSA account. It cannot move vault funds, but
                  it can refuse service
                </li>
                <li>The optional guardian is ECDSA. It can only freeze</li>
                <li>Tokens you hold (ERC-20 contracts) have their own admin keys</li>
                <li>Contracts are unaudited. Use testnet funds only until an audit is done</li>
                <li>Lose your owner backup and passphrase and the vault cannot be recovered</li>
              </ul>
            </div>
          </div>
        </section>

        <section id="developers" className="border-t border-white/5 bg-white/[0.02]">
          <div className="mx-auto max-w-6xl px-6 py-24">
            <h2 className="text-3xl font-semibold tracking-tight">For developers</h2>
            <p className="mt-4 max-w-3xl text-neutral-300">
              Use the TypeScript SDK directly, or give any MCP-capable agent (Claude Desktop, Claude
              Code and others) the QEY tools:{" "}
              <code className="font-mono text-accent">qey_status</code>,{" "}
              <code className="font-mono text-accent">qey_transfer</code>,{" "}
              <code className="font-mono text-accent">qey_call</code>,{" "}
              <code className="font-mono text-accent">qey_simulate</code>,{" "}
              <code className="font-mono text-accent">qey_history</code>.
            </p>
            <div className="mt-10 grid gap-6 lg:grid-cols-2">
              <Code title="agent.ts — @qey/sdk">{sdkSnippet}</Code>
              <Code title="claude_desktop_config.json — @qey/mcp">{mcpSnippet}</Code>
            </div>
          </div>
        </section>
      </main>
      <footer className="border-t border-white/5">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-6 py-8 text-sm text-neutral-500 sm:flex-row sm:justify-between">
          <span>QEY · Agent Vaults on Elysium</span>
          <span>Testnet preview. Unaudited software. Not financial advice.</span>
        </div>
      </footer>
    </>
  );
}
