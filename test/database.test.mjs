import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createTestDb, migrationFiles, seedFile } from "./d1.mjs";

test("migration files are numbered in sequence from 0001", () => {
  const numbers = migrationFiles().map((f) => Number(f.slice(0, 4)));
  assert.ok(numbers.length > 0);
  assert.deepEqual(numbers, numbers.map((_, i) => i + 1));
});

test("migrations create members, sessions and settings", async () => {
  const db = createTestDb();
  const { results } = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all();
  const tables = results.map((r) => r.name);
  for (const t of ["members", "sessions", "settings"]) assert.ok(tables.includes(t), t);
});

test("new-member limit settings have defaults", async () => {
  const db = createTestDb();
  assert.equal(await db.prepare("SELECT value FROM settings WHERE key = ?").bind("new_member_period_days").first("value"), "14");
  assert.equal(await db.prepare("SELECT value FROM settings WHERE key = ?").bind("new_member_daily_posts").first("value"), "5");
});

test("member email is unique regardless of case", async () => {
  const db = createTestDb();
  const insert = "INSERT INTO members (id, email, display_name) VALUES (?, ?, ?)";
  await db.prepare(insert).bind("a", "Someone@Example.com", "A").run();
  await assert.rejects(db.prepare(insert).bind("b", "someone@example.com", "B").run());
});

test("member role and status are restricted", async () => {
  const db = createTestDb();
  await assert.rejects(
    db.prepare("INSERT INTO members (id, email, display_name, role) VALUES ('x', 'x@example.com', 'X', 'owner')").run(),
  );
  await assert.rejects(
    db.prepare("INSERT INTO members (id, email, display_name, status) VALUES ('y', 'y@example.com', 'Y', 'gone')").run(),
  );
});

test("sessions belong to a member and go when the member is deleted", async () => {
  const db = createTestDb({ seed: true });
  const addSession = "INSERT INTO sessions (token_hash, member_id, expires_at) VALUES (?, ?, '2099-01-01T00:00:00.000Z')";
  await assert.rejects(db.prepare(addSession).bind("h0", "no-such-member").run());
  await db.prepare("INSERT INTO members (id, email, display_name) VALUES ('tmp', 'tmp@example.com', 'Tmp')").run();
  await db.prepare(addSession).bind("h1", "tmp").run();
  await db.prepare("DELETE FROM members WHERE id = 'tmp'").run();
  assert.equal(await db.prepare("SELECT count(*) AS n FROM sessions").first("n"), 0);
});

test("preview seed applies cleanly and can be run again", async () => {
  const db = createTestDb({ seed: true });
  await db.exec(readFileSync(seedFile, "utf8"));
  assert.equal(await db.prepare("SELECT count(*) AS n FROM members").first("n"), 5);
  assert.equal(await db.prepare("SELECT invited_by FROM members WHERE id = 'seed-member-2'").first("invited_by"), "seed-member-1");
});

test("preview seed only uses example.com addresses, plus the reviewer", () => {
  const emails = readFileSync(seedFile, "utf8").match(/[\w.+-]+@[\w.-]+\.\w+/g) ?? [];
  assert.ok(emails.length > 0);
  for (const e of emails) assert.ok(/@example\.com$/.test(e) || e === "review@goodshout.club", e);
});

test("migrations add invites and login codes", async () => {
  const db = createTestDb();
  const { results } = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
  const tables = results.map((r) => r.name);
  assert.ok(tables.includes("invites") && tables.includes("login_codes"));
});
