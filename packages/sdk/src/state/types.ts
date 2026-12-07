/** Persisted anti-reuse state for one keyset. */
export interface PersistedState {
  version: 1;
  /** `${chainId}:${vault lowercase}:${keysetId}` */
  keysetKey: string;
  size: number;
  /** Bitmap (hex, little-endian bit order within bytes) of leaves that must never be signed again. */
  burned: string;
  updatedAt: string;
}

/**
 * Storage backend. Implementations MUST make `write` atomic and durable before resolving, and
 * `open` MUST acquire an exclusive lock held until `close` (one process/tab per key file).
 */
export interface StateBackend {
  open(): Promise<void>;
  read(): Promise<PersistedState | null>;
  write(state: PersistedState): Promise<void>;
  close(): Promise<void>;
}

export class StateLockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StateLockedError";
  }
}

export class KeysetExhaustedError extends Error {
  constructor() {
    super("keyset exhausted: no unused leaves left; the owner must refill the vault");
    this.name = "KeysetExhaustedError";
  }
}

export const keysetKey = (chainId: bigint, vault: string, keysetId: bigint): string =>
  `${chainId}:${vault.toLowerCase()}:${keysetId}`;
