// How many times each main page waits for the database. Queries sent together
// (Promise.all or batch) count as one wait: far from the database, each wait
// adds noticeable time.

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, call, login } from "./helpers.mjs";

// Wraps env.DB: every trip takes a moment, and trips that overlap count as
// one wait. Returns { waits, queries } for one page.
async function trips(env, path, cookie) {
  const db = env.DB;
  const seen = { waits: 0, queries: [] };
  let open = 0;
  const trip = async (sql, run) => {
    if (open++ === 0) seen.waits++;
    seen.queries.push(sql);
    await new Promise((done) => setTimeout(done, 5));
    try {
      return await run();
    } finally {
      open--;
    }
  };
  const wrap = (statement, sql) => ({
    statement,
    bind: (...values) => wrap(statement.bind(...values), sql),
    first: (column) => trip(sql, () => statement.first(column)),
    all: () => trip(sql, () => statement.all()),
    run: () => trip(sql, () => statement.run()),
  });
  env.DB = {
    prepare: (sql) => wrap(db.prepare(sql), sql),
    batch: (list) => trip("batch", () => db.batch(list.map((s) => s.statement))),
  };
  try {
    const res = await call(env, path, { cookie });
    assert.equal(res.status, 200, path);
    await res.text();
  } finally {
    env.DB = db;
  }
  return seen;
}

// As a member (one wait is for the login) and as a visitor.
const LIMITS = {
  "/": [4, 0],
  "/categories": [2, 1],
  "/categories/restaurant": [4, 3],
  "/categories/restaurant?f:g-price.price=x": [5, 4],
  "/items/seed-item-trattoria": [4, 3],
  "/items/seed-item-trattoria/edit": [3],
  "/items/new/restaurant": [2],
  "/search?q=trattoria": [3, 2],
  "/members/seed-admin": [3, 2],
  "/following": [3],
  "/saved": [3],
  "/my-top-5": [3],
};

test("main pages wait for the database only a few times", async () => {
  const env = makeEnv();
  const member = await login(env, "admin@example.com");
  for (const [path, limits] of Object.entries(LIMITS)) {
    for (const [i, cookie] of [member, undefined].entries()) {
      if (limits[i] === undefined) continue;
      const { waits, queries } = await trips(env, path, cookie);
      const who = `${path} as a ${cookie ? "member" : "visitor"}`;
      assert.ok(waits <= limits[i], `${who}: ${waits} waits, limit ${limits[i]}`);
      const lists = queries.filter((q) => /FROM categories c\s+WHERE c\.archived_at IS NULL\s+ORDER BY/.test(q)).length;
      assert.ok(lists <= 1, `${who}: loaded the category list ${lists} times`);
    }
  }
});

test("if the category list can't be loaded, pages that don't need it still show", async () => {
  const env = makeEnv();
  const db = env.DB;
  env.DB = {
    prepare: (sql) => {
      if (/FROM categories c\s+WHERE c\.archived_at/.test(sql)) throw new Error("no categories");
      return db.prepare(sql);
    },
    batch: (list) => db.batch(list),
  };
  const res = await call(env, "/items/seed-item-trattoria");
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Trattoria Esempio/);
});
