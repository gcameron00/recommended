// A small stand-in for a Cloudflare D1 binding, backed by Node's built-in
// in-memory SQLite (D1 is SQLite). It covers the parts of the D1 API the
// Worker uses: prepare().bind().first() / .all() / .run(), batch() and exec().
//
// createTestDb() applies every file in migrations/ in order, exactly as
// `wrangler d1 migrations apply` would, and optionally the preview seed.

import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
export const migrationsDir = join(root, "migrations");
export const seedFile = join(root, "seeds", "preview.sql");

export function migrationFiles() {
  return readdirSync(migrationsDir)
    .filter((f) => /^\d{4}_.+\.sql$/.test(f))
    .sort();
}

export function createTestDb({ seed = false } = {}) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;"); // D1 enforces foreign keys
  for (const file of migrationFiles()) {
    sqlite.exec(readFileSync(join(migrationsDir, file), "utf8"));
  }
  if (seed) sqlite.exec(readFileSync(seedFile, "utf8"));
  return new TestD1(sqlite);
}

class TestD1 {
  constructor(sqlite) {
    this.sqlite = sqlite;
  }
  prepare(sql) {
    return new TestStatement(this.sqlite, sql);
  }
  async batch(statements) {
    return statements.map((s) => s.runSync());
  }
  async exec(sql) {
    this.sqlite.exec(sql);
    return { count: 1 };
  }
}

class TestStatement {
  constructor(sqlite, sql, params = []) {
    this.sqlite = sqlite;
    this.sql = sql;
    this.params = params;
  }
  bind(...params) {
    return new TestStatement(this.sqlite, this.sql, params);
  }
  async first(column) {
    const row = this.sqlite.prepare(this.sql).get(...this.params) ?? null;
    return column && row ? row[column] : row;
  }
  async all() {
    return { success: true, results: this.sqlite.prepare(this.sql).all(...this.params) };
  }
  async run() {
    return this.runSync();
  }
  runSync() {
    const r = this.sqlite.prepare(this.sql).run(...this.params);
    return { success: true, meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } };
  }
}
