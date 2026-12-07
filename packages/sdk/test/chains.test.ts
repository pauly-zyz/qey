import { describe, expect, it } from "vitest";
import { defineElysiumChain } from "../src/index.js";

describe("defineElysiumChain", () => {
  it("builds a chain from config", () => {
    const chain = defineElysiumChain({
      chainId: 12345,
      name: "Test",
      rpcUrl: "http://127.0.0.1:8545",
      testnet: true,
    });
    expect(chain.id).toBe(12345);
    expect(chain.nativeCurrency.symbol).toBe("HYPE");
    expect(chain.blockExplorers).toBeUndefined();
  });

  it("rejects invalid input", () => {
    expect(() =>
      defineElysiumChain({ chainId: 0, name: "x", rpcUrl: "http://a", testnet: true }),
    ).toThrow();
    expect(() =>
      defineElysiumChain({ chainId: 1, name: "x", rpcUrl: "ftp://a", testnet: true }),
    ).toThrow();
  });
});
