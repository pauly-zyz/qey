import Link from "next/link";

export function Nav() {
  return (
    <header className="sticky top-0 z-20 border-b border-white/5 bg-neutral-950/80 backdrop-blur">
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-accent font-mono text-sm text-neutral-950">
            Q
          </span>
          QEY
        </Link>
        <div className="flex items-center gap-1 text-sm text-neutral-300 sm:gap-4">
          <Link href="/#how" className="hidden px-2 hover:text-white sm:inline">
            How it works
          </Link>
          <Link href="/#limits" className="hidden px-2 hover:text-white sm:inline">
            Limitations
          </Link>
          <Link href="/#developers" className="hidden px-2 hover:text-white sm:inline">
            Developers
          </Link>
          <Link href="/dashboard" className="btn-primary">
            Open dashboard
          </Link>
        </div>
      </nav>
    </header>
  );
}
