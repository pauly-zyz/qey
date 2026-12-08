import { describe, expect, it, beforeEach } from "vitest";
import "fake-indexeddb/auto";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir, hostname } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import {
  IndexedDbStateBackend,
  KeysetExhaustedError,
  LeafStateManager,
  MemoryStateBackend,
  StateLockedError,
} from "../src/index.js";
import { FileStateBackend } from "../src/node.js";

const KEY = "99801:0xabc:2";
let n = 0;
const mem = () => new MemoryStateBackend(`m${n++}`);

describe("LeafStateManager (memory)", () => {
  it("never hands out the same leaf twice under concurrency", async () => {
    const s = await LeafStateManager.open(mem(), { keysetKey: KEY, size: 128 });
    const got = await Promise.all(Array.from({ length: 128 }, () => s.reserve()));
    expect(new Set(got).size).toBe(128);
    await expect(s.reserve()).rejects.toBeInstanceOf(KeysetExhaustedError);
    expect(s.remaining()).toBe(0);
    await s.close();
  });

  it("keeps a reservation even if the caller fails afterwards", async () => {
    const s = await LeafStateManager.open(mem(), { keysetKey: KEY, size: 16 });
    const a = await s.reserve();
    // Simulated signing failure: nothing to undo; the next reservation must differ.
    const b = await s.reserve();
    expect(b).not.toBe(a);
    expect(s.isBurned(a)).toBe(true);
    await s.close();
  });

  it("syncs from the on-chain bitmap and skips used leaves", async () => {
    const s = await LeafStateManager.open(mem(), { keysetKey: KEY, size: 512 });
    await s.syncFromChain([0b1011n, 1n]); // leaves 0,1,3 and 256
    expect(s.isBurned(0) && s.isBurned(1) && s.isBurned(3) && s.isBurned(256)).toBe(true);
    expect(await s.reserve()).toBe(2);
    expect(await s.reserve()).toBe(4);
    expect(s.remaining()).toBe(512 - 6);
    await s.close();
  });

  it("warns below 20% remaining", async () => {
    const warnings: number[] = [];
    const s = await LeafStateManager.open(mem(), {
      keysetKey: KEY,
      size: 16,
      onLowKeys: (r) => warnings.push(r),
    });
    for (let i = 0; i < 13; i++) await s.reserve();
    expect(warnings).toEqual([3]);
    await s.close();
  });

  it("locks: a second open of the same state fails", async () => {
    const b1 = new MemoryStateBackend("shared");
    const b2 = new MemoryStateBackend("shared");
    const s = await LeafStateManager.open(b1, { keysetKey: KEY, size: 16 });
    await expect(LeafStateManager.open(b2, { keysetKey: KEY, size: 16 })).rejects.toBeInstanceOf(
      StateLockedError,
    );
    await s.close();
    const s2 = await LeafStateManager.open(b2, { keysetKey: KEY, size: 16 });
    await s2.close();
  });

  it("rejects state of another keyset and closed managers", async () => {
    const b = mem();
    const s = await LeafStateManager.open(b, { keysetKey: KEY, size: 16 });
    await s.close();
    await expect(s.reserve()).rejects.toThrow(/closed/);
    await expect(LeafStateManager.open(b, { keysetKey: "other", size: 16 })).rejects.toThrow(
      /belongs/,
    );
    await expect(LeafStateManager.open(b, { keysetKey: KEY, size: 32 })).rejects.toThrow(/size/);
    await expect(s.markBurned([99])).rejects.toThrow();
  });
});

describe("FileStateBackend", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "qkey-state-"));
  });

  it("persists across reopen and writes atomically", async () => {
    const path = join(dir, "k.state.json");
    const s = await LeafStateManager.open(new FileStateBackend(path), { keysetKey: KEY, size: 64 });
    const a = await Promise.all([s.reserve(), s.reserve(), s.reserve()]);
    await s.close();
    expect(existsSync(`${path}.lock`)).toBe(false);
    expect(readdirSync(dir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
    const s2 = await LeafStateManager.open(new FileStateBackend(path), {
      keysetKey: KEY,
      size: 64,
    });
    for (const i of a) expect(s2.isBurned(i)).toBe(true);
    expect(await s2.reserve()).toBe(3);
    await s2.close();
  });

  it("refuses a second opener while locked", async () => {
    const path = join(dir, "k.state.json");
    const s = await LeafStateManager.open(new FileStateBackend(path), { keysetKey: KEY, size: 16 });
    await expect(
      LeafStateManager.open(new FileStateBackend(path), { keysetKey: KEY, size: 16 }),
    ).rejects.toBeInstanceOf(StateLockedError);
    await s.close();
  });

  it("takes over a stale lock left by a dead process", async () => {
    const path = join(dir, "k.state.json");
    writeFileSync(
      `${path}.lock`,
      JSON.stringify({ pid: 2 ** 22 - 7, host: hostname(), createdAt: "x" }),
    );
    const s = await LeafStateManager.open(new FileStateBackend(path), { keysetKey: KEY, size: 16 });
    expect(JSON.parse(readFileSync(`${path}.lock`, "utf8")).pid).toBe(process.pid);
    await s.close();
  });

  it("does not take over a lock from another host", async () => {
    const path = join(dir, "k.state.json");
    writeFileSync(`${path}.lock`, JSON.stringify({ pid: 1, host: "other-host", createdAt: "x" }));
    await expect(
      LeafStateManager.open(new FileStateBackend(path), { keysetKey: KEY, size: 16 }),
    ).rejects.toBeInstanceOf(StateLockedError);
  });

  it("survives SIGKILL mid-run: every leaf handed out stays burned", async () => {
    const path = join(dir, "k.state.json");
    const child = spawn(
      process.execPath,
      ["--import", "tsx", join(__dirname, "fixtures/reserve-loop.ts"), path],
      {
        stdio: ["ignore", "pipe", "inherit"],
      },
    );
    const handed: number[] = [];
    await new Promise<void>((resolve) => {
      child.stdout.on("data", (d: Buffer) => {
        for (const line of d.toString().split("\n").filter(Boolean)) handed.push(Number(line));
        if (handed.length >= 40 && !child.killed) child.kill("SIGKILL");
      });
      child.on("exit", () => resolve());
    });
    expect(handed.length).toBeGreaterThanOrEqual(40);
    // The dead process left its lock; it is stale and taken over.
    const s = await LeafStateManager.open(new FileStateBackend(path), {
      keysetKey: KEY,
      size: 1024,
    });
    for (const i of handed) expect(s.isBurned(i)).toBe(true);
    const next = await s.reserve();
    expect(handed).not.toContain(next);
    await s.close();
  }, 30_000);

  it("two processes cannot use the same key state", async () => {
    const path = join(dir, "k.state.json");
    const run = () =>
      new Promise<{ code: number | null; out: string }>((resolve) => {
        const c = spawn(
          process.execPath,
          ["--import", "tsx", join(__dirname, "fixtures/hold-lock.ts"), path],
          {
            stdio: ["ignore", "pipe", "pipe"],
          },
        );
        let out = "";
        c.stdout.on("data", (d) => (out += d));
        c.stderr.on("data", (d) => (out += d));
        c.on("exit", (code) => resolve({ code, out }));
      });
    const results = await Promise.all([run(), run(), run()]);
    const ok = results.filter((r) => r.code === 0);
    const locked = results.filter((r) => r.out.includes("LOCKED"));
    expect(ok.length).toBeGreaterThanOrEqual(1);
    expect(ok.length + locked.length).toBe(3);
    // All successful processes ran one after another, never concurrently: indices are unique.
    const indices = ok.flatMap((r) => r.out.match(/LEAF (\d+)/g) ?? []);
    expect(new Set(indices).size).toBe(indices.length);
  }, 30_000);
});

describe("IndexedDbStateBackend", () => {
  it("persists reservations", async () => {
    const s = await LeafStateManager.open(new IndexedDbStateBackend("ks-1", "qkey-test"), {
      keysetKey: KEY,
      size: 16,
    });
    expect(await s.reserve()).toBe(0);
    expect(await s.reserve()).toBe(1);
    await s.close();
    const s2 = await LeafStateManager.open(new IndexedDbStateBackend("ks-1", "qkey-test"), {
      keysetKey: KEY,
      size: 16,
    });
    expect(await s2.reserve()).toBe(2);
    await s2.close();
  });
});
