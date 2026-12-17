import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { Providers } from "./providers";
import { Spotlight } from "@/components/fx/Spotlight";
import { NetworkBackdrop } from "@/components/fx/NetworkBackdrop";
import { SITE_URL } from "@/lib/site";

const description =
  "Agent Vaults on Robinhood Chain where every agent transaction is authorized by a one-time, hash-based (WOTS+) key and checked against the owner's policy.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "QKEY - Quantum keys for AI agents", template: "%s - QKEY" },
  description,
  applicationName: "QKEY",
  openGraph: {
    type: "website",
    url: SITE_URL,
    siteName: "QKEY",
    title: "QKEY - Quantum keys for AI agents",
    description,
  },
  twitter: { card: "summary_large_image", title: "QKEY - Quantum keys for AI agents", description },
};

export const viewport: Viewport = { themeColor: "#0a0a0a", colorScheme: "dark" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col bg-ink text-neutral-100 antialiased">
        <noscript>
          <style>{".reveal{opacity:1!important;transform:none!important}"}</style>
        </noscript>
        <NetworkBackdrop />
        <Spotlight />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
