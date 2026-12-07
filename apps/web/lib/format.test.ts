import { parseEther } from "viem";
import { describe, expect, it } from "vitest";
import { formatHype } from "./format";

describe("formatHype", () => {
  it("rounds down to 6 decimals and trims zeros", () => {
    expect(formatHype(parseEther("0.009739999999999999"))).toBe("0.009739");
    expect(formatHype(parseEther("1.5"))).toBe("1.5");
    expect(formatHype(0n)).toBe("0");
  });
  it("marks dust instead of showing 0", () => {
    expect(formatHype(1n)).toBe("<0.000001");
  });
});
