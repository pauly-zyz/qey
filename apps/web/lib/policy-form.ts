import { getAddress, isAddress, parseEther, parseUnits, toFunctionSelector, type Hex } from "viem";
import { NATIVE, type PolicyInput } from "@qey/sdk";

export interface AllowRow {
  target: string;
  /** "native" (plain ETH transfer), a 4-byte selector or a function signature. */
  fn: string;
}

export interface TokenRow {
  token: string;
  decimals: string;
  maxPerTx: string;
  dailyLimit: string;
}

export interface PolicyForm {
  nativeMaxPerTx: string;
  nativeDaily: string;
  maxRelayerFee: string;
  allowAnyNativeRecipient: boolean;
  expiryDays: string;
  paused: boolean;
  tokens: TokenRow[];
  allows: AllowRow[];
}

export const defaultPolicyForm = (): PolicyForm => ({
  nativeMaxPerTx: "0.02",
  nativeDaily: "0.05",
  maxRelayerFee: "0.0005",
  allowAnyNativeRecipient: false,
  expiryDays: "90",
  paused: false,
  tokens: [],
  allows: [{ target: "", fn: "native" }],
});

export function selectorFrom(fn: string): Hex {
  const f = fn.trim();
  if (f === "" || f.toLowerCase() === "native") return "0x00000000";
  if (/^0x[0-9a-fA-F]{8}$/.test(f)) return f.toLowerCase() as Hex;
  if (/^\w+\(.*\)$/.test(f)) return toFunctionSelector(f);
  throw new Error(
    `invalid function "${fn}": use "native", 0x12345678 or transfer(address,uint256)`,
  );
}

/**
 * Converts the form into contract policy parameters.
 * `previous` lists allowlist entries / tokens that must be explicitly removed on update.
 */
export function toPolicyInput(
  f: PolicyForm,
  nowSeconds: bigint,
  previous?: { allows: Array<{ target: string; selector: Hex }>; tokens: string[] },
): PolicyInput {
  const days = Number(f.expiryDays || "0");
  if (!Number.isFinite(days) || days < 0) throw new Error("expiry must be a number of days");
  const limits: PolicyInput["limits"] = [
    {
      token: NATIVE,
      maxPerTx: parseEther(f.nativeMaxPerTx || "0"),
      dailyLimit: parseEther(f.nativeDaily || "0"),
    },
  ];
  for (const t of f.tokens) {
    if (!isAddress(t.token)) throw new Error(`invalid token address ${t.token}`);
    const d = Number(t.decimals || "18");
    limits.push({
      token: getAddress(t.token),
      maxPerTx: parseUnits(t.maxPerTx || "0", d),
      dailyLimit: parseUnits(t.dailyLimit || "0", d),
    });
  }
  for (const p of previous?.tokens ?? []) {
    if (!limits.some((l) => l.token.toLowerCase() === p.toLowerCase())) {
      limits.push({ token: getAddress(p), maxPerTx: 0n, dailyLimit: 0n });
    }
  }
  const allows: PolicyInput["allows"] = [];
  for (const a of f.allows) {
    if (!a.target.trim()) continue;
    if (!isAddress(a.target)) throw new Error(`invalid allowlist address ${a.target}`);
    const remove = a.fn.trim().startsWith("-");
    allows.push({
      target: getAddress(a.target),
      selector: selectorFrom(remove ? a.fn.trim().slice(1) : a.fn),
      allowed: !remove,
    });
  }
  for (const p of previous?.allows ?? []) {
    const kept = allows.some(
      (a) => a.target.toLowerCase() === p.target.toLowerCase() && a.selector === p.selector,
    );
    if (!kept) allows.push({ target: getAddress(p.target), selector: p.selector, allowed: false });
  }
  for (const l of limits) {
    if (l.maxPerTx > l.dailyLimit)
      throw new Error("max per transaction cannot exceed the daily limit");
  }
  return {
    config: {
      expiry: days > 0 ? nowSeconds + BigInt(Math.round(days * 86400)) : 0n,
      paused: f.paused,
      allowAnyNativeRecipient: f.allowAnyNativeRecipient,
      maxRelayerFee: parseEther(f.maxRelayerFee || "0"),
    },
    limits,
    allows,
  };
}
