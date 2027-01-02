import type { Notice } from "./model";

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS notice(id INTEGER PRIMARY KEY, body TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS seg(id INTEGER PRIMARY KEY, n INTEGER NOT NULL, data BLOB NOT NULL)",
  "CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS profile(id TEXT PRIMARY KEY, body TEXT NOT NULL, vec BLOB NOT NULL, seen INTEGER NOT NULL) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS saved(profile TEXT NOT NULL, notice INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(profile, notice)) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS brief(id INTEGER PRIMARY KEY, body TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS fit(profile TEXT NOT NULL, notice INTEGER NOT NULL, rev INTEGER NOT NULL, a REAL NOT NULL, b REAL, at INTEGER NOT NULL, PRIMARY KEY(profile, notice)) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS vote(profile TEXT NOT NULL, notice INTEGER NOT NULL, title TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(profile, notice)) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS found(profile TEXT NOT NULL, notice INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(profile, notice)) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS change(profile TEXT NOT NULL, notice INTEGER NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(profile, notice, at)) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS run(profile TEXT NOT NULL, notice INTEGER NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(profile, notice)) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS bid(id TEXT PRIMARY KEY, profile TEXT NOT NULL, notice INTEGER NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS pack(bid TEXT NOT NULL, doc TEXT NOT NULL, body TEXT NOT NULL, vec BLOB, PRIMARY KEY(bid, doc))",
  "CREATE TABLE IF NOT EXISTS proof(id INTEGER PRIMARY KEY, profile TEXT NOT NULL, title TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, vec BLOB)",
  "CREATE INDEX IF NOT EXISTS proof_profile ON proof(profile)"
];

export const SEG_LIVE = 0;
export const SEG_AWARD = 1;
const SEG_SPAN = 100000;

export class Store {
  rows = 0;

  constructor(private sql: SqlStorage) {}

  migrate() {
    for (const q of SCHEMA) this.sql.exec(q);
  }

  run<T = Record<string, SqlStorageValue>>(query: string, ...args: unknown[]): T[] {
    const cursor = this.sql.exec(query, ...args);
    const out = cursor.toArray() as T[];
    this.rows += cursor.rowsWritten;
    return out;
  }

  segments(kind: number): ArrayBuffer[] {
    return this.run<{ data: ArrayBuffer }>(
      "SELECT data FROM seg WHERE id >= ? AND id < ? ORDER BY id",
      kind * SEG_SPAN,
      (kind + 1) * SEG_SPAN
    ).map((r) => r.data);
  }

  putSegment(kind: number, seg: number, n: number, data: Uint8Array) {
    this.run("INSERT OR REPLACE INTO seg(id, n, data) VALUES(?, ?, ?)", kind * SEG_SPAN + seg, n, data);
  }

  dropSegmentsFrom(kind: number, seg: number) {
    this.run("DELETE FROM seg WHERE id >= ? AND id < ?", kind * SEG_SPAN + seg, (kind + 1) * SEG_SPAN);
  }

  putNotice(id: number, notice: Notice) {
    this.run("INSERT OR REPLACE INTO notice(id, body) VALUES(?, ?)", id, JSON.stringify(notice));
  }

  dropNotice(id: number) {
    this.run("DELETE FROM notice WHERE id = ?", id);
  }

  notices(ids: number[]): Map<number, Notice> {
    const out = new Map<number, Notice>();
    for (let i = 0; i < ids.length; i += 90) {
      const part = ids.slice(i, i + 90);
      const rows = this.run<{ id: number; body: string }>(
        `SELECT id, body FROM notice WHERE id IN (${part.map(() => "?").join(",")})`,
        ...part
      );
      for (const r of rows) out.set(r.id, JSON.parse(r.body) as Notice);
    }
    return out;
  }

  get<T>(key: string): T | undefined {
    const row = this.run<{ v: string }>("SELECT v FROM kv WHERE k = ?", key)[0];
    return row ? (JSON.parse(row.v) as T) : undefined;
  }

  set(key: string, value: unknown) {
    this.run("INSERT OR REPLACE INTO kv(k, v) VALUES(?, ?)", key, JSON.stringify(value));
  }
}
