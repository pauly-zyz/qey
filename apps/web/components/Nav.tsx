"use client";

import Link from "next/link";
import { Mark } from "./Mark";

const links = [
  { href: "/#how", label: "How it works" },
  { href: "/#limits", label: "Limitations" },
  { href: "/#developers", label: "Developers" },
  { href: "/docs", label: "Docs" },
];

export function Nav() {
  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#05070a]/70 backdrop-blur-xl backdrop-saturate-150">
      <nav
        aria-label="Main"
        className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4"
      >
        <Link href="/" className="group flex items-center gap-2.5 font-semibold tracking-tight">
          <Mark
            size={34}
            className="transition group-hover:drop-shadow-[0_0_8px_rgba(124,243,200,0.6)]"
          />
          <span className="text-[17px]">QKEY</span>
          <span className="hidden rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 font-mono text-[10px] font-medium text-accent sm:inline">
            $QKEY
          </span>
        </Link>
        <div className="flex items-center gap-2 text-sm text-neutral-300 md:gap-1">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="hidden rounded-lg px-3 py-1.5 transition hover:bg-white/5 hover:text-white md:inline"
            >
              {l.label}
            </Link>
          ))}
          <Link href="/dashboard" className="btn-primary shine md:ml-3">
            Open dashboard
          </Link>
          {/* Mobile menu: a native disclosure, works without JavaScript. */}
          <details
            className="group relative md:hidden"
            onClick={(e) => {
              // Close the menu once a link inside it was chosen.
              if ((e.target as HTMLElement).closest("a")) e.currentTarget.open = false;
            }}
          >
            <summary
              aria-label="Menu"
              className="grid h-9 w-9 cursor-pointer list-none place-items-center rounded-lg border border-white/10 hover:bg-white/5 [&::-webkit-details-marker]:hidden"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M4 7h16M4 12h16M4 17h16"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  className="group-open:hidden"
                />
                <path
                  d="M6 6l12 12M18 6L6 18"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  className="hidden group-open:block"
                />
              </svg>
            </summary>
            <div className="absolute right-0 mt-2 w-52 rounded-xl border border-white/10 bg-[#0b0f14]/95 p-2 shadow-xl backdrop-blur-xl">
              {links.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  className="block rounded-lg px-3 py-2 hover:bg-white/5 hover:text-white"
                >
                  {l.label}
                </Link>
              ))}
            </div>
          </details>
        </div>
      </nav>
    </header>
  );
}
