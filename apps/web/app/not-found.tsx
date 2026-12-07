import Link from "next/link";
import { Footer } from "@/components/Footer";
import { Nav } from "@/components/Nav";

export default function NotFound() {
  return (
    <>
      <Nav />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col items-start justify-center px-6 py-24">
        <p className="font-mono text-sm text-accent">404</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Page not found</h1>
        <p className="mt-3 text-neutral-400">
          This page does not exist. Unlike a WOTS+ key, you can try again.
        </p>
        <div className="mt-8 flex gap-3">
          <Link href="/" className="btn-primary">
            Home
          </Link>
          <Link href="/docs" className="btn-ghost">
            Docs
          </Link>
        </div>
      </main>
      <Footer />
    </>
  );
}
