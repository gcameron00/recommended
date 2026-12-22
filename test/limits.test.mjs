// D1's limits and broken requests: pages must cope with both.

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, call, login } from "./helpers.mjs";
import { createTestDb } from "./d1.mjs";
import { search } from "../src/browse.js";

const names = async (env, options) => (await search(env, options)).map((i) => i.name).sort();

async function quietly(fn) {
  const { error } = console;
  const logs = [];
  console.error = (...a) => logs.push(a.join(" "));
  try {
    return { result: await fn(), logs };
  } finally {
    console.error = error;
  }
}

test("the test database enforces D1's limits", async () => {
  const db = createTestDb();
  const marks = (n) => Array(n).fill("?").join(", ");
  await db.prepare(`SELECT ${marks(100)}`).bind(...Array(100).fill(1)).first();
  assert.throws(() => db.prepare(`SELECT ${marks(101)}`).bind(...Array(101).fill(1)), /too many SQL variables/);

  const like = (pattern, text) => db.prepare("SELECT ? LIKE ? ESCAPE '\\' AS r").bind(text, pattern).first("r");
  assert.equal(await like("%RATT%", "Trattoria"), 1);
  assert.equal(await like("tr_ttoria", "Trattoria"), 1);
  assert.equal(await like("50\\%", "500"), 0);
  assert.equal(await like("50\\%", "50%"), 1);
  assert.equal(await like("a.c", "abc"), 0);
  await like("a".repeat(50), "x");
  await assert.rejects(like("a".repeat(51), "x"), /pattern too complex/);
  await assert.rejects(db.prepare("SELECT 'x' LIKE ? AS r").bind("a".repeat(51)).first(), /pattern too complex/);
});

test("lists work with more than 100 recommenders with photos", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  for (let i = 0; i < 130; i++) {
    await env.DB.prepare("INSERT INTO members (id, email, display_name) VALUES (?, ?, ?)").bind(`m${i}`, `m${i}@example.com`, `M${i}`).run();
    await env.DB.prepare("INSERT INTO images (id, r2_key, content_type, bytes, uploaded_by, status) VALUES (?, ?, 'image/png', 1, ?, 'approved')").bind(`p${i}`, `images/p${i}.png`, `m${i}`).run();
    await env.DB.prepare("UPDATE members SET photo_id = ? WHERE id = ?").bind(`p${i}`, `m${i}`).run();
    await env.DB.prepare("INSERT INTO recommendations (item_id, member_id) VALUES ('seed-item-trattoria', ?)").bind(`m${i}`).run();
    await env.DB.prepare("INSERT INTO follows (follower_id, followed_id) VALUES ('seed-member-1', ?)").bind(`m${i}`).run();
  }
  for (const path of ["/", "/search?q=trattoria", "/categories/restaurant", "/items/seed-item-trattoria", "/following"]) {
    const res = await call(env, path, { cookie });
    assert.equal(res.status, 200, path);
    assert.match(await res.text(), /src="\/images\/small\/p\d+\.webp"/, `${path} shows photos`);
  }
});

test("search copes with long words and treats % and _ as themselves", async () => {
  const env = makeEnv();
  const long = "Rindfleischetikettierungsueberwachungsaufgabenuebertragungsgesetz";
  const add = (id, name) => env.DB.prepare("INSERT INTO items (id, category_id, name, created_by) VALUES (?, 'book', ?, 'seed-admin')").bind(id, name).run();
  await add("long", long);
  await add("percent", "100% Wolf");
  await add("under", "snake_case");
  await add("slash", "Back\\slash");
  assert.deepEqual(await names(env, { q: long.toLowerCase() }), [long]);
  assert.deepEqual(await names(env, { q: "wolf 100%" }), ["100% Wolf"], "every word, in any order and case");
  assert.deepEqual(await names(env, { q: "%" }), ["100% Wolf"]);
  assert.deepEqual(await names(env, { q: "e_c" }), ["snake_case"]);
  assert.deepEqual(await names(env, { q: "\\" }), ["Back\\slash"]);
  const link = `https://example.com/${"a".repeat(75)}`;
  assert.equal((await call(env, `/search?q=${encodeURIComponent(link)}`)).status, 200);
  assert.equal((await call(env, `/categories/book?q=${encodeURIComponent(link)}`)).status, 200);
});

test("choosing a filter value many times over still works", async () => {
  const env = makeEnv();
  const html = await (await call(env, "/categories/restaurant")).text();
  const [, name, value] = html.match(/name="(f:[^":]+)" value="([^"]+)"/);
  const query = Array(150).fill(`${encodeURIComponent(name)}=${encodeURIComponent(value)}`).join("&");
  assert.equal((await call(env, `/categories/restaurant?${query}`)).status, 200);
});

test("a broken address gives Not found", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  for (const path of ["/items/%E0%A4%A", "/members/%", "/images/%ff.jpg", "/admin/categories/%C3"]) {
    const res = await call(env, path, { cookie });
    assert.equal(res.status, 404, path);
    assert.match(await res.text(), /Not found/);
  }
  assert.equal((await call(env, "/items/%E0%A4%A")).status, 404, "visitors too");
  assert.equal((await call(env, "/items/%/save", { method: "POST", cookie, origin: "https://evil.example" })).status, 403);
});

test("the database failing while looking up the member gives the error page", async () => {
  const env = makeEnv();
  env.DB = { prepare: () => { throw new Error("D1 is down"); } };
  const { result: res, logs } = await quietly(() => call(env, "/categories", { cookie: "__Host-session=x" }));
  assert.equal(res.status, 500);
  assert.match(await res.text(), /Something went wrong/);
  assert.match(logs.join("\n"), /unhandled_error.*D1 is down/);
});
