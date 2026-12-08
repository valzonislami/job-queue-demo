import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { summarize, type Sale } from "./report.js";
export class KeyConflict extends Error {}

export class Queue {
  private readonly db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA busy_timeout = 3000; PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY, request_key TEXT NOT NULL UNIQUE, payload TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','done','failed')),
        result TEXT, attempts INTEGER NOT NULL DEFAULT 0
      ) STRICT;`);
  }
  close() {
    this.db.close();
  }
  private transaction<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  enqueue(key: string, sales: Sale[]) {
    const payload = JSON.stringify(sales);
    return this.transaction(() => {
      const old = this.db
        .prepare("SELECT id, payload FROM jobs WHERE request_key=?")
        .get(key);
      if (old) {
        if (old.payload !== payload) throw new KeyConflict();
        return { id: String(old.id), replay: true };
      }
      const id = randomUUID();
      this.db
        .prepare("INSERT INTO jobs(id, request_key, payload) VALUES (?,?,?)")
        .run(id, key, payload);
      return { id, replay: false };
    });
  }
  get(id: string) {
    const row = this.db
      .prepare("SELECT id,status,result,attempts FROM jobs WHERE id=?")
      .get(id);
    return row
      ? {
          id: String(row.id),
          status: String(row.status),
          attempts: Number(row.attempts),
          result: row.result === null ? null : JSON.parse(String(row.result)),
        }
      : undefined;
  }
  // The reducer is bounded, synchronous and free of external side effects.
  // Keeping selection and completion in one transaction also handles worker crashes.
  runOne(reduce: typeof summarize = summarize): boolean {
    return this.transaction(() => {
      const row = this.db
        .prepare(
          "SELECT id,payload,attempts FROM jobs WHERE status='queued' ORDER BY rowid LIMIT 1",
        )
        .get();
      if (!row) return false;
      const attempts = Number(row.attempts) + 1;
      let output: ReturnType<typeof summarize>;
      try {
        output = reduce(JSON.parse(String(row.payload)));
      } catch {
        this.db
          .prepare("UPDATE jobs SET attempts=?,status=? WHERE id=?")
          .run(attempts, attempts >= 3 ? "failed" : "queued", row.id);
        return true;
      }
      this.db
        .prepare(
          "UPDATE jobs SET result=?, attempts=?, status='done' WHERE id=?",
        )
        .run(JSON.stringify(output), attempts, row.id);
      return true;
    });
  }
}
