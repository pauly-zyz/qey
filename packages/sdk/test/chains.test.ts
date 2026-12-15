import { describe, expect, it } from "vitest";
import { defineQkeyChain } from "../src/index.js";

describe("defineQkeyChain", () => {
  it("builds a chain from config (ETH by default)", () => {
    const chain = defineQkeyChain({
      chainId: 12345,
      name: "Test",
      rpcUrl: "http://127.0.0.1:8545",
      testnet: true,
    });
    expect(chain.id).toBe(12345);
    expect(chain.nativeCurrency.symbol).toBe("ETH");
    expect(chain.blockExplorers).toBeUndefined();
  });

  it("accepts a custom native currency", () => {
    const chain = defineQkeyChain({
      chainId: 1,
      name: "x",
      rpcUrl: "http://a",
      testnet: true,
      nativeCurrency: { name: "Test", symbol: "TST", decimals: 18 },
    });
    expect(chain.nativeCurrency.symbol).toBe("TST");
  });

  it("rejects invalid input", () => {
    expect(() =>
      defineQkeyChain({ chainId: 0, name: "x", rpcUrl: "http://a", testnet: true }),
    ).toThrow();
    expect(() =>
      defineQkeyChain({ chainId: 1, name: "x", rpcUrl: "ftp://a", testnet: true }),
    ).toThrow();
  });
});
