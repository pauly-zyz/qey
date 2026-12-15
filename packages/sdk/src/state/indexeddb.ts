import type { PersistedState, StateBackend } from "./types.js";
import { StateLockedError } from "./types.js";

const STORE = "leafState";

/**
 * IndexedDB backend (browsers). Each write is a single readwrite transaction (atomic, durable
 * once `oncomplete` fires). Cross-tab exclusivity uses the Web Locks API when available.
 */
export class IndexedDbStateBackend implements StateBackend {
  #db: IDBDatabase | null = null;
  #releaseLock: (() => void) | null = null;

  constructor(
    private readonly key: string,
    private readonly dbName = "qkey",
    private readonly factory: IDBFactory = globalThis.indexedDB,
  ) {}

  async open(): Promise<void> {
    await this.#lock();
    this.#db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = this.factory.open(this.dbName, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async read(): Promise<PersistedState | null> {
    const db = this.#requireDb();
    return new Promise((resolve, reject) => {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).get(this.key);
      req.onsuccess = () => resolve((req.result as PersistedState | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  }

  async write(state: PersistedState): Promise<void> {
    const db = this.#requireDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite", { durability: "strict" });
      tx.objectStore(STORE).put(state, this.key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("transaction aborted"));
    });
  }

  async close(): Promise<void> {
    this.#db?.close();
    this.#db = null;
    this.#releaseLock?.();
    this.#releaseLock = null;
  }

  #requireDb(): IDBDatabase {
    if (!this.#db) throw new Error("state not open");
    return this.#db;
  }

  async #lock(): Promise<void> {
    const locks = (globalThis.navigator as Navigator | undefined)?.locks;
    if (!locks) return; // single-context environments
    await new Promise<void>((resolve, reject) => {
      locks
        .request(`qkey:${this.key}`, { ifAvailable: true }, (lock) => {
          if (!lock) {
            reject(new StateLockedError("this key file is already open in another tab"));
            return undefined;
          }
          resolve();
          return new Promise<void>((release) => {
            this.#releaseLock = release;
          });
        })
        .catch(reject);
    });
  }
}
