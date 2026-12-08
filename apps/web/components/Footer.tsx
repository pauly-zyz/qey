import Link from "next/link";

export function Footer() {
  return (
    <footer className="border-t border-white/5">
      <div className="mx-auto grid max-w-6xl gap-6 px-6 py-10 text-sm text-neutral-500 sm:grid-cols-3">
        <div>
          <div className="font-medium text-neutral-300">QKEY</div>
          <p className="mt-1">Agent Vaults on Elysium.</p>
        </div>
        <nav aria-label="Footer" className="flex flex-col gap-1">
          <Link href="/dashboard" className="hover:text-neutral-300">
            Dashboard
          </Link>
          <Link href="/docs" className="hover:text-neutral-300">
            Quickstart
          </Link>
          <Link href="/docs#faq" className="hover:text-neutral-300">
            FAQ
          </Link>
          <Link href="/docs#recovery" className="hover:text-neutral-300">
            Recovery
          </Link>
          <Link href="/docs#security" className="hover:text-neutral-300">
            Security model
          </Link>
        </nav>
        <p className="sm:text-right">
          Guarded launch. Unaudited software. Start with small amounts. Not financial advice.
        </p>
      </div>
    </footer>
  );
}
