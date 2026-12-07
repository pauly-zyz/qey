import { open, readFile, rename, unlink, mkdir } from "node:fs/promises";
import { hostname } from "node:os";
import { dirname, basename, join } from "node:path";
import { randomBytes } from "node:crypto";
import type { PersistedState, StateBackend } from "./types.js";
import { StateLockedError } from "./types.js";

interface LockInfo {
  pid: number;
  host: string;
  createdAt: string;
}

/**
 * File backend (Node.js). Writes are atomic and durable: temp file + fsync + rename + directory
 * fsync. An exclusive lock file (`<state>.lock`, O_EXCL) is held from open() to close(); a lock
 * left by a dead process on the same host is taken over atomically.
 */
export class FileStateBackend implements StateBackend {
  #lockPath: string;
  #locked = false;

  constructor(readonly path: string) {
    this.#lockPath = `${path}.lock`;
  }

  async open(): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true, mode: 0o700 });
    await this.#acquire(true);
    this.#locked = true;
  }

  async read(): Promise<PersistedState | null> {
    try {
      return JSON.parse(await readFile(this.path, "utf8")) as PersistedState;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  }

  async write(state: PersistedState): Promise<void> {
    if (!this.#locked) throw new Error("state not locked");
    const tmp = join(
      dirname(this.path),
      `.${basename(this.path)}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`,
    );
    const fh = await open(tmp, "wx", 0o600);
    try {
      await fh.writeFile(JSON.stringify(state));
      await fh.sync();
    } finally {
      await fh.close();
    }
    await rename(tmp, this.path);
    await fsyncDir(dirname(this.path));
  }

  async close(): Promise<void> {
    if (!this.#locked) return;
    this.#locked = false;
    try {
      const info = await this.#readLock();
      if (info && info.pid === process.pid && info.host === hostname())
        await unlink(this.#lockPath);
    } catch {
      /* already gone */
    }
  }

  async #acquire(allowTakeover: boolean): Promise<void> {
    try {
      const fh = await open(this.#lockPath, "wx", 0o600);
      try {
        const info: LockInfo = {
          pid: process.pid,
          host: hostname(),
          createdAt: new Date().toISOString(),
        };
        await fh.writeFile(JSON.stringify(info));
        await fh.sync();
      } finally {
        await fh.close();
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const info = await this.#readLock();
      if (allowTakeover && info && info.host === hostname() && !isAlive(info.pid)) {
        // Atomically move the stale lock aside; only one contender can win this rename.
        try {
          await rename(this.#lockPath, `${this.#lockPath}.stale.${process.pid}.${Date.now()}`);
        } catch {
          /* someone else took it over */
        }
        return this.#acquire(false);
      }
      throw new StateLockedError(
        `key state is locked by pid ${info?.pid ?? "?"} on ${info?.host ?? "?"} (${this.#lockPath}). ` +
          "Two processes must never use the same key file.",
      );
    }
  }

  async #readLock(): Promise<LockInfo | null> {
    try {
      return JSON.parse(await readFile(this.#lockPath, "utf8")) as LockInfo;
    } catch {
      return null;
    }
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

async function fsyncDir(dir: string): Promise<void> {
  try {
    const fh = await open(dir, "r");
    try {
      await fh.sync();
    } finally {
      await fh.close();
    }
  } catch {
    /* not supported on some platforms (e.g. Windows) */
  }
}
