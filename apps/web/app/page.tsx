export default function Home() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-24">
      <h1 className="text-4xl font-semibold tracking-tight">QEY</h1>
      <p className="text-xl text-neutral-300">Quantum keys for AI agents.</p>
      <p className="text-neutral-400">
        Agent Vaults on Elysium. Each agent transaction is authorized by a one-time WOTS+ hash-based
        signature and checked against the owner&apos;s policy.
      </p>
      <p className="text-sm text-neutral-500">
        Scope note: hash-based signatures protect fund authorization inside the vault. Elysium
        itself and the relayer still use ECDSA. Under construction - not for use with real funds.
      </p>
    </main>
  );
}
