const ITEMS = [
  "WOTS+ one-time keys",
  "keccak256",
  "Merkle keysets",
  "EIP-712 operations",
  "on-chain leaf bitmap",
  "rolling 24 h limits",
  "target + selector allowlist",
  "MCP server",
  "TypeScript SDK",
  "gas in HYPE",
  "relayer reimbursed by policy",
  "guardian can only freeze",
  "Elysium mainnet",
];

/** An endless, slowly scrolling strip of what QKEY is built from. */
export function Marquee() {
  const row = (hidden: boolean) => (
    <ul
      className="marquee-track flex shrink-0 items-center gap-10 pr-10"
      aria-hidden={hidden || undefined}
    >
      {ITEMS.map((t) => (
        <li
          key={t}
          className="flex items-center gap-10 font-mono text-sm whitespace-nowrap text-neutral-500"
        >
          <span>{t}</span>
          <span className="h-1.5 w-1.5 rotate-45 bg-accent/60" />
        </li>
      ))}
    </ul>
  );
  return (
    <div className="marquee relative flex overflow-hidden border-y border-white/[0.06] bg-black/20 py-4">
      {row(false)}
      {row(true)}
    </div>
  );
}
