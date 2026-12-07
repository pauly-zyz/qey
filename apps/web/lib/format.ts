import { formatEther } from "viem";

/** Formats a wei amount as HYPE with at most `digits` decimals, rounded down (never overstates). */
export function formatHype(wei: bigint, digits = 6): string {
  const [int, frac = ""] = formatEther(wei).split(".");
  const cut = frac.slice(0, digits).replace(/0+$/, "");
  if (!cut && wei > 0n && int === "0") return `<0.${"0".repeat(digits - 1)}1`;
  return cut ? `${int}.${cut}` : int;
}
