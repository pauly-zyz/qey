import { parseEther } from "viem";
import { describe, expect, it } from "vitest";
import { formatEth } from "./format";

describe("formatEth", () => {
  it("rounds down to 6 decimals and trims zeros", () => {
    expect(formatEth(parseEther("0.009739999999999999"))).toBe("0.009739");
    expect(formatEth(parseEther("1.5"))).toBe("1.5");
    expect(formatEth(0n)).toBe("0");
  });
  it("marks dust instead of showing 0", () => {
    expect(formatEth(1n)).toBe("<0.000001");
  });
});
