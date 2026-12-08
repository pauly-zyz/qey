import { describe, expect, it } from "vitest";
import { withLegacyEnv } from "../src/config.js";

describe("legacy QEY_* env (0.1.x configs)", () => {
  it("maps QEY_* to QKEY_* only when the new name is unset", () => {
    const env = withLegacyEnv({ QEY_RPC_URL: "http://old", QEY_CHAIN_ID: "1", QKEY_CHAIN_ID: "2" });
    expect(env.QKEY_RPC_URL).toBe("http://old");
    expect(env.QKEY_CHAIN_ID).toBe("2");
  });
});
