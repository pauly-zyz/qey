import { describe, expect, it } from "vitest";
import { parseEther } from "viem";
import { defaultPolicyForm, selectorFrom, toPolicyInput } from "./policy-form";

const A = "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc";

describe("policy form", () => {
  it("parses selectors", () => {
    expect(selectorFrom("native")).toBe("0x00000000");
    expect(selectorFrom("transfer(address,uint256)")).toBe("0xa9059cbb");
    expect(selectorFrom("0xA9059CBB")).toBe("0xa9059cbb");
    expect(() => selectorFrom("nonsense")).toThrow();
  });

  it("builds policy params with expiry, limits and removals", () => {
    const f = {
      ...defaultPolicyForm(),
      allows: [
        { target: A, fn: "native" },
        { target: A, fn: "-transfer(address,uint256)" },
      ],
    };
    const p = toPolicyInput(f, 1000n);
    expect(p.config.expiry).toBe(1000n + 90n * 86400n);
    expect(p.limits[0]).toMatchObject({
      maxPerTx: parseEther("0.02"),
      dailyLimit: parseEther("0.05"),
    });
    expect(p.allows).toEqual([
      { target: A, selector: "0x00000000", allowed: true },
      { target: A, selector: "0xa9059cbb", allowed: false },
    ]);
  });

  it("rejects maxPerTx above the daily limit and bad addresses", () => {
    expect(() =>
      toPolicyInput({ ...defaultPolicyForm(), nativeMaxPerTx: "5", nativeDaily: "1" }, 0n),
    ).toThrow(/exceed/);
    expect(() =>
      toPolicyInput({ ...defaultPolicyForm(), allows: [{ target: "0x123", fn: "native" }] }, 0n),
    ).toThrow(/invalid/);
  });
});
