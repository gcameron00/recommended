// The daily clean-up (src/cleanup.js).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeEnv, call, login } from "./helpers.mjs";
import worker from "../src/index.js";
import { cleanUp } from "../src/cleanup.js";
import { smallKey } from "../src/images.js";

const HOUR = 3600000;
const DAY = 24 * HOUR;
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const run = (env, sql, ...values) => env.DB.prepare(sql).bind(...values).run();
const column = async (env, sql) => (await env.DB.prepare(sql).all()).results.map((r) => Object.values(r)[0]);

const addCode = (env, id, expired, purpose = "login") =>
  run(env, "INSERT INTO login_codes (id, email, code_hash, purpose, display_name, expires_at) VALUES (?, ?, 'h', ?, 'Kim', ?)", id, `${id}@example.com`, purpose, ago(expired));

async function addImage(env, id, age, status = "approved") {
  await run(env, "INSERT INTO images (id, r2_key, content_type, bytes, uploaded_by, status, created_at) VALUES (?, ?, 'image/png', 1, 'seed-member-1', ?, ?)", id, `images/${id}.png`, status, ago(age));
  await env.IMAGES.put(`images/${id}.png`, new Uint8Array([1]));
  await env.IMAGES.put(smallKey(id), new Uint8Array([1]));
}
const files = (env) => [...env.IMAGES.objects.keys()].sort();

test("login codes go a day after they expire, expired logins at once", async () => {
  const env = makeEnv();
  await addCode(env, "old", DAY + 1000);
  await addCode(env, "unfinished-join", 5 * DAY, "join");
  await addCode(env, "recent", DAY - HOUR);
  await addCode(env, "current", -HOUR / 10);
  for (const [hash, expired] of [["ended", 1000], ["active", -DAY]]) {
    await run(env, "INSERT INTO sessions (token_hash, member_id, expires_at) VALUES (?, 'seed-member-1', ?)", hash, ago(expired));
  }
  const members = await column(env, "SELECT count(*) FROM members");
  const done = await cleanUp(env);
  assert.deepEqual(done, { codes: 2, sessions: 1, times: 0, images: 0 });
  assert.deepEqual(await column(env, "SELECT id FROM login_codes ORDER BY id"), ["current", "recent"]);
  assert.deepEqual(await column(env, "SELECT token_hash FROM sessions"), ["active"]);
  assert.deepEqual(await column(env, "SELECT count(*) FROM members"), members);
  assert.deepEqual(await cleanUp(env), { codes: 0, sessions: 0, times: 0, images: 0 }, "nothing left to do");
});

test("the times kept for daily limits go after a day", async () => {
  const env = makeEnv();
  for (const age of [DAY + 1000, HOUR]) {
    await run(env, "INSERT INTO feedback_sent (member_id, sent_at) VALUES ('seed-member-1', ?)", ago(age));
    await run(env, "INSERT INTO daily_actions (member_id, kind, used_at) VALUES ('seed-member-1', 'scan', ?)", ago(age));
  }
  assert.equal((await cleanUp(env)).times, 2);
  assert.deepEqual(await column(env, "SELECT count(*) FROM feedback_sent UNION ALL SELECT count(*) FROM daily_actions"), [1, 1]);
});

test("images on no item or profile go after 3 days, with their small copies; others stay", async () => {
  const env = makeEnv();
  await addImage(env, "left-over", 4 * DAY);
  await addImage(env, "left-over-pending", 4 * DAY, "pending");
  await addImage(env, "in-a-form", 2 * DAY);
  await addImage(env, "on-item", 40 * DAY);
  await addImage(env, "on-profile", 40 * DAY, "pending");
  await run(env, "UPDATE items SET image_id = 'on-item' WHERE id = 'seed-item-trattoria'");
  await run(env, "UPDATE members SET photo_id = 'on-profile' WHERE id = 'seed-member-2'");
  assert.equal((await cleanUp(env)).images, 2);
  assert.deepEqual(files(env), ["in-a-form", "on-item", "on-profile"].flatMap((id) => [`images/${id}.png`, smallKey(id)]).sort());
  assert.deepEqual(await column(env, "SELECT id FROM images WHERE status = 'removed' AND r2_key IS NULL ORDER BY id"), ["left-over", "left-over-pending"]);
});

test("if the store fails, the image is no longer served and the next run tries again", async () => {
  const env = makeEnv();
  await addImage(env, "left-over", 4 * DAY);
  await addCode(env, "old", 2 * DAY);
  const { delete: remove } = env.IMAGES;
  env.IMAGES.delete = async () => { throw new Error("R2 is down"); };
  await assert.rejects(worker.scheduled({}, env), /R2 is down/, "Cloudflare shows the run as failed");
  assert.deepEqual(await column(env, "SELECT id FROM login_codes"), [], "the rest was done");
  assert.equal((await call(env, "/images/left-over.png")).status, 404);
  env.IMAGES.delete = remove;
  assert.equal((await cleanUp(env)).images, 1);
  assert.deepEqual(files(env), []);
});

test("it runs on a schedule in production, and logs only counts", async () => {
  const env = makeEnv();
  await addCode(env, "old", 2 * DAY);
  const { log } = console;
  const lines = [];
  console.log = (line) => lines.push(line);
  try {
    await worker.scheduled({ cron: "17 3 * * *" }, env);
  } finally {
    console.log = log;
  }
  assert.deepEqual(lines.map((l) => JSON.parse(l)), [{ event: "clean_up", codes: 1, sessions: 0, times: 0, images: 0 }]);
  const config = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  assert.match(config, /^\[triggers\]\ncrons = \["17 3 \* \* \*"\]$/m);
});

test("administrators run it from the settings page; nobody else can", async () => {
  const env = makeEnv();
  const admin = await login(env, "admin@example.com");
  await addCode(env, "old", 2 * DAY);
  for (const cookie of [undefined, await login(env, "member1@example.com"), await login(env, "moderator@example.com")]) {
    const res = await call(env, "/admin/clean-up", { method: "POST", cookie });
    assert.equal(res.status, cookie ? 403 : 303);
  }
  assert.ok((await column(env, "SELECT id FROM login_codes")).includes("old"));
  assert.match(await (await call(env, "/admin/settings", { cookie: admin })).text(), /action="\/admin\/clean-up"/);
  const html = await (await call(env, "/admin/clean-up", { method: "POST", cookie: admin })).text();
  assert.match(html, /Clean-up done\. Deleted: 1 login code, 0 expired logins, 0 unused images and 0 daily-limit records/);
  assert.equal((await call(env, "/me", { cookie: admin })).status, 200, "still logged in");
});
