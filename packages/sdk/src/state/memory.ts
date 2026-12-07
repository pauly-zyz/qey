import type { PersistedState, StateBackend } from "./types.js";
import { StateLockedError } from "./types.js";

const locks = new Set<string>();

/** In-memory backend (tests, ephemeral agents). Lock is per name within the process. */
export class MemoryStateBackend implements StateBackend {
  #state: PersistedState | null = null;
  #locked = false;

  constructor(private readonly name = "default") {}

  async open(): Promise<void> {
    if (locks.has(this.name)) throw new StateLockedError(`state "${this.name}" is already open`);
    locks.add(this.name);
    this.#locked = true;
  }

  async read(): Promise<PersistedState | null> {
    return this.#state ? structuredClone(this.#state) : null;
  }

  async write(state: PersistedState): Promise<void> {
    this.#state = structuredClone(state);
  }

  async close(): Promise<void> {
    if (this.#locked) locks.delete(this.name);
    this.#locked = false;
  }
}
