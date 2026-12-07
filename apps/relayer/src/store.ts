import { DatabaseSync } from "node:sqlite";
import type { OpRecord, OpStatus, SubmitOpRequest } from "@qey/sdk";

export interface StoredOp extends OpRecord {
  request: SubmitOpRequest;
  fee: string;
}

/** SQLite-backed operation store (node:sqlite). */
export class OpStore {
  private db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS ops (
        id TEXT PRIMARY KEY,
        vault TEXT NOT NULL,
        keyset_id TEXT NOT NULL,
        leaf_index TEXT NOT NULL,
        kind TEXT NOT NULL,
        status TEXT NOT NULL,
        request TEXT NOT NULL,
        fee TEXT NOT NULL,
        tx_hash TEXT,
        block_number TEXT,
        call_success INTEGER,
        relayer_fee TEXT,
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (vault, keyset_id, leaf_index)
      );
      CREATE INDEX IF NOT EXISTS ops_status ON ops(status);
    `);
  }

  /** Inserts a new op; returns false if (vault, keysetId, leafIndex) already exists. */
  insert(op: StoredOp): boolean {
    try {
      this.db
        .prepare(
          `INSERT INTO ops (id, vault, keyset_id, leaf_index, kind, status, request, fee, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          op.id,
          op.vault.toLowerCase(),
          op.keysetId,
          op.leafIndex,
          op.kind,
          op.status,
          JSON.stringify(op.request),
          op.fee,
          op.createdAt,
          op.updatedAt,
        );
      return true;
    } catch (e) {
      if (String(e).includes("UNIQUE")) return false;
      throw e;
    }
  }

  update(
    id: string,
    patch: Partial<
      Pick<OpRecord, "status" | "txHash" | "blockNumber" | "callSuccess" | "relayerFee" | "error">
    >,
  ): void {
    const cur = this.get(id);
    if (!cur) throw new Error(`unknown op ${id}`);
    const n = { ...cur, ...patch, updatedAt: new Date().toISOString() };
    this.db
      .prepare(
        `UPDATE ops SET status=?, tx_hash=?, block_number=?, call_success=?, relayer_fee=?, error=?, updated_at=? WHERE id=?`,
      )
      .run(
        n.status,
        n.txHash ?? null,
        n.blockNumber ?? null,
        n.callSuccess === undefined ? null : n.callSuccess ? 1 : 0,
        n.relayerFee ?? null,
        n.error ?? null,
        n.updatedAt,
        id,
      );
  }

  /** Releases a duplicate-key slot for an op that never reached the chain (rejected before submit). */
  delete(id: string): void {
    this.db.prepare(`DELETE FROM ops WHERE id=?`).run(id);
  }

  get(id: string): StoredOp | null {
    const r = this.db.prepare(`SELECT * FROM ops WHERE id=?`).get(id) as
      Record<string, unknown> | undefined;
    return r ? rowToOp(r) : null;
  }

  byStatus(status: OpStatus): StoredOp[] {
    return (
      this.db.prepare(`SELECT * FROM ops WHERE status=? ORDER BY created_at`).all(status) as Record<
        string,
        unknown
      >[]
    ).map(rowToOp);
  }

  countRecentForVault(vault: string, sinceIso: string): number {
    const r = this.db
      .prepare(`SELECT COUNT(*) AS c FROM ops WHERE vault=? AND created_at>=?`)
      .get(vault.toLowerCase(), sinceIso) as { c: number };
    return Number(r.c);
  }

  close(): void {
    this.db.close();
  }
}

function rowToOp(r: Record<string, unknown>): StoredOp {
  const req = JSON.parse(r.request as string);
  return {
    id: r.id as string,
    status: r.status as OpStatus,
    kind: r.kind as "agent" | "owner",
    vault: req.vault,
    keysetId: r.keyset_id as string,
    leafIndex: r.leaf_index as string,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
    request: req,
    fee: r.fee as string,
    ...(r.tx_hash ? { txHash: r.tx_hash as `0x${string}` } : {}),
    ...(r.block_number ? { blockNumber: r.block_number as string } : {}),
    ...(r.call_success === null || r.call_success === undefined
      ? {}
      : { callSuccess: r.call_success === 1 }),
    ...(r.relayer_fee ? { relayerFee: r.relayer_fee as string } : {}),
    ...(r.error ? { error: r.error as string } : {}),
  };
}
