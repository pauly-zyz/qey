import { describe, expect, it } from "vitest";
import { Keyset, decryptKeyFile, encryptKeyset, parseKeyFile, MIN_SCRYPT_N } from "../src/index.js";

const ks = Keyset.generate({
  chainId: 46630n,
  vault: "0x1111111111111111111111111111111111111111",
  keysetId: 2n,
  height: 4,
});
const pass = "correct horse battery staple";

describe("key file", () => {
  it("round-trips and never contains the seed in clear", async () => {
    const f = await encryptKeyset(ks, "agent", pass, { scryptN: MIN_SCRYPT_N });
    const seedHex = Buffer.from(ks.exportSeed()).toString("hex");
    expect(JSON.stringify(f)).not.toContain(seedHex);
    expect(f.leafPublicKeys).toHaveLength(16);
    const back = await decryptKeyFile(JSON.parse(JSON.stringify(f)), pass);
    expect(back.info.root).toBe(ks.info.root);
    expect(Buffer.from(back.exportSeed()).toString("hex")).toBe(seedHex);
  });

  it("rejects a wrong passphrase", async () => {
    const f = await encryptKeyset(ks, "agent", pass, { scryptN: MIN_SCRYPT_N });
    await expect(decryptKeyFile(f, "wrong passphrase!!")).rejects.toThrow(/wrong passphrase/);
  });

  it("detects tampered metadata (AAD binding)", async () => {
    const f = await encryptKeyset(ks, "agent", pass, { scryptN: MIN_SCRYPT_N });
    await expect(decryptKeyFile({ ...f, keysetId: "3" }, pass)).rejects.toThrow();
    await expect(decryptKeyFile({ ...f, kind: "owner" }, pass)).rejects.toThrow();
    await expect(
      decryptKeyFile({ ...f, vault: "0x2222222222222222222222222222222222222222" }, pass),
    ).rejects.toThrow();
  });

  it("detects tampered cached public keys", async () => {
    const f = await encryptKeyset(ks, "agent", pass, { scryptN: MIN_SCRYPT_N });
    const pks = f.leafPublicKeys!.slice();
    pks[3] = `0x${"00".repeat(32)}`;
    await expect(decryptKeyFile({ ...f, leafPublicKeys: pks }, pass)).rejects.toThrow(
      /root mismatch/,
    );
  });

  it("enforces passphrase length and scrypt bounds", async () => {
    await expect(encryptKeyset(ks, "agent", "short", { scryptN: MIN_SCRYPT_N })).rejects.toThrow(
      /at least/,
    );
    await expect(encryptKeyset(ks, "agent", pass, { scryptN: 1024 })).rejects.toThrow(/scrypt N/);
  });

  it("validates structure", () => {
    expect(() => parseKeyFile({})).toThrow();
    expect(() => parseKeyFile({ format: "qkey-keyset", version: 2 })).toThrow();
  });
});
