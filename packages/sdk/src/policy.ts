import { decodeAbiParameters, type Address, type Hex } from "viem";

export const NATIVE: Address = "0x0000000000000000000000000000000000000000";

const ERC20_TRANSFER = "0xa9059cbb";
const ERC20_APPROVE = "0x095ea7b3";
const ERC20_TRANSFER_FROM = "0x23b872dd";
const ERC20_INCREASE_ALLOWANCE = "0x39509351";

/** On-chain policy snapshot needed to pre-check an agent call locally. */
export interface PolicySnapshot {
  now: bigint;
  frozen: boolean;
  paused: boolean;
  expiry: bigint;
  allowAnyNativeRecipient: boolean;
  maxRelayerFee: bigint;
  activeAgentKeysetId: bigint;
  /** isAllowed(target, selector) results for the call being checked. */
  allowed: boolean;
  /** Limits of the assets the call spends. */
  limits: Record<string, { maxPerTx: bigint; dailyLimit: bigint; remainingDaily: bigint }>;
  balances?: Record<string, bigint>;
}

export interface CallIntent {
  target: Address;
  value: bigint;
  data: Hex;
}

/** Asset amounts a call spends, mirroring Policy.checkCall + native value. */
export function spentAssets(call: CallIntent): Array<{ token: Address; amount: bigint }> {
  const out: Array<{ token: Address; amount: bigint }> = [];
  if (call.value > 0n) out.push({ token: NATIVE, amount: call.value });
  const sel = call.data.slice(0, 10).toLowerCase();
  const args = `0x${call.data.slice(10)}` as Hex;
  if (
    [ERC20_TRANSFER, ERC20_APPROVE, ERC20_INCREASE_ALLOWANCE].includes(sel) &&
    call.data.length >= 2 + 136
  ) {
    const [, amount] = decodeAbiParameters(
      [{ type: "address" }, { type: "uint256" }],
      `0x${args.slice(2, 130)}`,
    );
    out.push({ token: call.target, amount });
  } else if (sel === ERC20_TRANSFER_FROM && call.data.length >= 2 + 200) {
    const [, , amount] = decodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint256" }],
      `0x${args.slice(2, 194)}`,
    );
    out.push({ token: call.target, amount });
  }
  return out;
}

export function selectorOf(data: Hex): Hex {
  return data.length >= 10 ? (data.slice(0, 10) as Hex) : "0x00000000";
}

export interface SimulationResult {
  ok: boolean;
  reasons: string[];
  spends: Array<{ token: Address; amount: bigint; remainingAfter: bigint }>;
}

/** Local mirror of the vault's agent-op checks. The chain remains the source of truth. */
export function simulatePolicy(
  call: CallIntent,
  s: PolicySnapshot,
  relayerFee = 0n,
): SimulationResult {
  const reasons: string[] = [];
  if (s.frozen) reasons.push("vault is frozen by the guardian");
  if (s.paused) reasons.push("policy is paused by the owner");
  if (s.expiry !== 0n && s.now > s.expiry) reasons.push("policy has expired");
  if (s.activeAgentKeysetId === 0n) reasons.push("no active agent keyset (owner must refill)");
  if (relayerFee > s.maxRelayerFee)
    reasons.push(`relayer fee ${relayerFee} exceeds policy cap ${s.maxRelayerFee}`);
  const dataLen = (call.data.length - 2) / 2;
  if (dataLen > 0 && dataLen < 4) reasons.push("malformed calldata");
  const sel = selectorOf(call.data).toLowerCase();
  if (
    ([ERC20_TRANSFER, ERC20_APPROVE, ERC20_INCREASE_ALLOWANCE].includes(sel) && dataLen < 68) ||
    (sel === ERC20_TRANSFER_FROM && dataLen < 100)
  ) {
    reasons.push("malformed ERC-20 calldata");
  }
  if (dataLen === 0) {
    if (!s.allowAnyNativeRecipient && !s.allowed)
      reasons.push(`recipient ${call.target} is not allowlisted`);
  } else if (!s.allowed) {
    reasons.push(`target ${call.target} with selector ${selectorOf(call.data)} is not allowlisted`);
  }
  const spends: SimulationResult["spends"] = [];
  for (const { token, amount } of spentAssets(call)) {
    const l = s.limits[token.toLowerCase()];
    if (!l || l.dailyLimit === 0n) {
      reasons.push(`asset ${token} has no spending limit configured`);
      continue;
    }
    if (amount > l.maxPerTx)
      reasons.push(`amount ${amount} exceeds maxPerTx ${l.maxPerTx} for ${token}`);
    if (amount > l.remainingDaily) {
      reasons.push(
        `amount ${amount} exceeds remaining daily limit ${l.remainingDaily} for ${token}`,
      );
    }
    const bal = s.balances?.[token.toLowerCase()];
    if (bal !== undefined && amount > bal) reasons.push(`insufficient balance of ${token}`);
    spends.push({
      token,
      amount,
      remainingAfter: l.remainingDaily > amount ? l.remainingDaily - amount : 0n,
    });
  }
  return { ok: reasons.length === 0, reasons, spends };
}
