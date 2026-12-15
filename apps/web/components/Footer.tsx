import Link from "next/link";
import { Mark } from "./Mark";
import { explorerAddress } from "@/lib/config";
import { factoryAddress, networkName } from "@/lib/deployment";

export function Footer() {
  const factory = factoryAddress;
  const href = factory ? explorerAddress(factory) : null;
  return (
    <footer className="relative border-t border-white/[0.06] bg-black/30">
      <div className="mx-auto grid max-w-6xl gap-10 px-6 py-14 text-sm text-neutral-500 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <div className="flex items-center gap-2.5 font-semibold text-neutral-200">
            <Mark size={30} />
            QKEY
          </div>
          <p className="mt-3 max-w-xs leading-relaxed">
            Agent Vaults on {networkName}. Hash-based one-time keys and owner policies for AI
            agents.
          </p>
          <p className="mt-4 font-mono text-xs">
            VaultFactory{" "}
            {!factory ? (
              <span className="text-neutral-400">deployment pending</span>
            ) : href ? (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className="text-neutral-400 hover:text-accent"
              >
                {factory.slice(0, 6)}…{factory.slice(-4)}
              </a>
            ) : (
              <span className="text-neutral-400">
                {factory.slice(0, 6)}…{factory.slice(-4)}
              </span>
            )}
          </p>
        </div>
        <nav aria-label="Footer" className="grid grid-cols-2 gap-x-6 gap-y-2">
          <Link href="/dashboard" className="hover:text-neutral-200">
            Dashboard
          </Link>
          <Link href="/docs" className="hover:text-neutral-200">
            Quickstart
          </Link>
          <Link href="/docs#developers" className="hover:text-neutral-200">
            Developers
          </Link>
          <Link href="/docs#faq" className="hover:text-neutral-200">
            FAQ
          </Link>
          <Link href="/docs#recovery" className="hover:text-neutral-200">
            Recovery
          </Link>
          <Link href="/docs#security" className="hover:text-neutral-200">
            Security model
          </Link>
        </nav>
        <p className="leading-relaxed md:text-right">
          Guarded launch. Unaudited software. Start with small amounts. Not financial advice.
        </p>
      </div>
    </footer>
  );
}
