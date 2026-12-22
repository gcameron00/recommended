// A small stand-in for a Cloudflare D1 binding, backed by Node's built-in
// in-memory SQLite (D1 is SQLite). It covers the parts of the D1 API the
// Worker uses: prepare().bind().first() / .all() / .run(), batch() and exec().
//
// It also enforces D1's own limits, which are far below SQLite's usual ones
// (https://developers.cloudflare.com/d1/platform/limits/): 100 values bound
// per query, and LIKE patterns of 50 bytes.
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

export const MAX_BOUND = 100;
export const MAX_LIKE_BYTES = 50;

// SQLite's LIKE (ignoring the case of a-z), replaced so that long patterns
// fail as they do on D1.
function like(pattern, text, escape = null) {
  if (pattern === null || text === null) return null;
  if (Buffer.byteLength(String(pattern)) > MAX_LIKE_BYTES) throw new Error("D1_ERROR: LIKE or GLOB pattern too complex: SQLITE_ERROR");
  let re = "";
  const chars = [...String(pattern)];
  for (let i = 0; i < chars.length; i++) {
    const literal = chars[i] === escape;
    const c = literal ? (chars[++i] ?? "") : chars[i];
    if (!literal && c === "%") re += ".*";
    else if (!literal && c === "_") re += ".";
    else if (/[a-z]/i.test(c)) re += `[${c.toLowerCase()}${c.toUpperCase()}]`;
    else re += c.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "su").test(String(text)) ? 1 : 0;
}

export function createTestDb({ seed = false } = {}) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;"); // D1 enforces foreign keys
  sqlite.function("like", { deterministic: true }, (pattern, text) => like(pattern, text));
  sqlite.function("like", { deterministic: true }, (pattern, text, escape) => like(pattern, text, escape));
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
    if (params.length > MAX_BOUND) throw new Error(`D1_ERROR: too many SQL variables (${params.length}): SQLITE_ERROR`);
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
  // Like D1, gives the rows too (a batch of SELECTs relies on it).
  runSync() {
    const statement = this.sqlite.prepare(this.sql);
    if (statement.columns().length) {
      const before = this.sqlite.prepare("SELECT total_changes() AS n").get().n;
      const results = statement.all(...this.params);
      const changes = this.sqlite.prepare("SELECT total_changes() AS n").get().n - before;
      return { success: true, results, meta: { changes } };
    }
    const r = statement.run(...this.params);
    return { success: true, results: [], meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } };
  }
}
