import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, call, login } from "./helpers.mjs";

const openFlags = (env) => env.DB.prepare("SELECT * FROM flags WHERE status = 'open' ORDER BY created_at").all().then((r) => r.results);
const logRows = (env) => env.DB.prepare("SELECT * FROM moderation_log ORDER BY created_at").all().then((r) => r.results);
const clearSeedFlags = (env) => env.DB.prepare("DELETE FROM flags").run();

// ---- Reporting ------------------------------------------------------------------

test("members report items, recommendations and comments with a reason", async () => {
  const env = makeEnv();
  await clearSeedFlags(env);
  const robin = await login(env, "member2@example.com");

  // Links on the item page, but not on Robin's own comment.
  const item = await (await call(env, "/items/seed-item-trattoria", { cookie: robin })).text();
  assert.match(item, /href="\/items\/seed-item-trattoria\/report"/);
  assert.match(item, /href="\/items\/seed-item-trattoria\/recommendations\/seed-admin\/report"/);
  assert.match(item, /href="\/comments\/seed-comment-2\/report"/);
  assert.doesNotMatch(item, /\/comments\/seed-comment-1\/report/, "not on your own comment");

  const form = await (await call(env, "/items/seed-item-trattoria/report", { cookie: robin })).text();
  assert.match(form, /value="expired"/);
  const commentForm = await (await call(env, "/comments/seed-comment-2/report", { cookie: robin })).text();
  assert.doesNotMatch(commentForm, /value="expired"/, "expired is only for items");
  assert.match(commentForm, /Heaters and blankets/);

  let res = await call(env, "/items/seed-item-trattoria/report", { method: "POST", form: { reason: "expired", note: "Closed for good." }, cookie: robin });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Thanks for reporting it/);
  res = await call(env, "/items/seed-item-trattoria/recommendations/seed-admin/report", { method: "POST", form: { reason: "spam" }, cookie: robin });
  assert.equal(res.status, 200);
  res = await call(env, "/comments/seed-comment-2/report", { method: "POST", form: { reason: "offensive" }, cookie: robin });
  assert.equal(res.status, 200);

  const flags = await openFlags(env);
  assert.equal(flags.length, 3);
  const byType = Object.fromEntries(flags.map((f) => [f.target_type, f]));
  assert.equal(byType.item.author_id, "seed-member-1");
  assert.equal(byType.item.note, "Closed for good.");
  assert.equal(byType.recommendation.target_id, "seed-admin");
  assert.equal(byType.recommendation.item_id, "seed-item-trattoria");
  assert.equal(byType.comment.author_id, "seed-member-1");

  // Twice is fine, but makes one flag.
  res = await call(env, "/comments/seed-comment-2/report", { method: "POST", form: { reason: "spam" }, cookie: robin });
  assert.match(await res.text(), /already reported/);
  assert.equal((await openFlags(env)).length, 3);
});

test("reports need a valid reason, aren't about your own content, and need a login", async () => {
  const env = makeEnv();
  await clearSeedFlags(env);
  const robin = await login(env, "member2@example.com");
  let res = await call(env, "/comments/seed-comment-2/report", { method: "POST", form: { reason: "expired" }, cookie: robin });
  assert.equal(res.status, 400);
  res = await call(env, "/comments/seed-comment-2/report", { method: "POST", form: { reason: "spam", note: "x".repeat(501) }, cookie: robin });
  assert.equal(res.status, 400);
  res = await call(env, "/comments/seed-comment-1/report", { method: "POST", form: { reason: "spam" }, cookie: robin });
  assert.equal(res.status, 400, "own comment");
  assert.equal((await call(env, "/comments/nope/report", { method: "POST", form: { reason: "spam" }, cookie: robin })).status, 404);
  assert.equal((await openFlags(env)).length, 0);

  assert.equal((await call(env, "/comments/seed-comment-2/report")).headers.get("Location"), "/login");
  assert.equal((await call(env, "/comments/seed-comment-2/report", { method: "POST", form: { reason: "spam" } })).headers.get("Location"), "/login");
  assert.doesNotMatch(await (await call(env, "/items/seed-item-trattoria")).text(), /\/report"/, "no links for visitors");
});

test("a member can only make so many reports a day", async () => {
  const env = makeEnv();
  await clearSeedFlags(env);
  const now = new Date().toISOString();
  for (let i = 0; i < 20; i++) {
    await env.DB.prepare(
      "INSERT INTO flags (id, target_type, target_id, item_id, author_id, reason, flagged_by, created_at, status) VALUES (?, 'item', ?, ?, 'seed-admin', 'spam', 'seed-member-2', ?, 'dismissed')",
    )
      .bind(`f${i}`, `x${i}`, `x${i}`, now)
      .run();
  }
  const robin = await login(env, "member2@example.com");
  const res = await call(env, "/comments/seed-comment-2/report", { method: "POST", form: { reason: "spam" }, cookie: robin });
  assert.equal(res.status, 400);
  assert.match(await res.text(), /a lot today/);
});

// ---- The queue -------------------------------------------------------------------

test("staff see reports, grouped by content, but never about their own content", async () => {
  const env = makeEnv();
  // Seed: flag-1 on Ada's item, flag-2 on Mo's comment, flag-3 on Ada's recommendation.
  const robin = await login(env, "member2@example.com");
  assert.equal((await call(env, "/review/flags", { cookie: robin })).status, 403);

  // A second report on Mo's comment joins the first.
  await call(env, "/comments/seed-comment-3/report", { method: "POST", form: { reason: "offensive", note: "Rude." }, cookie: robin });

  const mo = await login(env, "moderator@example.com");
  const moPage = await (await call(env, "/review/flags", { cookie: mo })).text();
  assert.match(moPage, /Bergstübli/);
  assert.match(moPage, /I think it closed in November/);
  assert.match(moPage, /Book ahead on Fridays/);
  assert.doesNotMatch(moPage, /Season 3/, "not Mo's own comment");
  assert.match(moPage, /Reports \(2\)/);

  const ada = await login(env, "admin@example.com");
  const adaPage = await (await call(env, "/review/flags", { cookie: ada })).text();
  assert.match(adaPage, /Season 3/);
  assert.match(adaPage, /2 reports/);
  assert.match(adaPage, /Rude\./);
  assert.doesNotMatch(adaPage, /Bergstübli/, "not Ada's own item");

  // The images tab shows the count of reports too.
  assert.match(await (await call(env, "/review/images", { cookie: mo })).text(), /Reports \(2\)/);
  assert.equal((await call(env, "/review", { cookie: mo })).headers.get("Location"), "/review/flags");
});

test("dismissing needs a justification, closes every report on that content, and is logged", async () => {
  const env = makeEnv();
  const robin = await login(env, "member2@example.com");
  await call(env, "/comments/seed-comment-3/report", { method: "POST", form: { reason: "offensive" }, cookie: robin });
  const ada = await login(env, "admin@example.com");

  let res = await call(env, "/review/flags/seed-flag-2/dismiss", { method: "POST", form: { note: "  " }, cookie: ada });
  assert.equal(res.status, 400);
  assert.match(await res.text(), /Say why you(&#39;|')re dismissing it/);

  res = await call(env, "/review/flags/seed-flag-2/dismiss", { method: "POST", form: { note: "It was announced on 28 November." }, cookie: ada });
  assert.equal(res.headers.get("Location"), "/review/flags?done=dismissed");
  const closed = (await env.DB.prepare("SELECT * FROM flags WHERE target_id = 'seed-comment-3'").all()).results;
  assert.equal(closed.length, 2);
  assert.ok(closed.every((f) => f.status === "dismissed" && f.closed_by === "seed-admin" && f.closing_note === "It was announced on 28 November."));

  const [entry] = await logRows(env);
  assert.equal(entry.action, "flag_dismissed");
  assert.equal(entry.actor_id, "seed-admin");
  assert.equal(entry.member_id, "seed-moderator");
  assert.equal(entry.target_type, "comment");
  assert.equal(entry.note, "It was announced on 28 November.");
  assert.deepEqual(JSON.parse(entry.details), { flags: 2, reasons: ["wrong", "offensive"] });

  // Already dealt with.
  res = await call(env, "/review/flags/seed-flag-2/resolve", { method: "POST", form: {}, cookie: ada });
  assert.equal(res.status, 400);
  assert.equal((await call(env, "/review/flags/nope/resolve", { method: "POST", form: {}, cookie: ada })).status, 404);
});

test("resolving takes an optional note; no one closes a report on their own content", async () => {
  const env = makeEnv();
  const mo = await login(env, "moderator@example.com");
  let res = await call(env, "/review/flags/seed-flag-2/resolve", { method: "POST", form: {}, cookie: mo });
  assert.equal(res.status, 400, "Mo's own comment");
  assert.match(await res.text(), /someone else must deal with it/);

  res = await call(env, "/review/flags/seed-flag-1/resolve", { method: "POST", form: {}, cookie: mo });
  assert.equal(res.headers.get("Location"), "/review/flags?done=resolved");
  const f = await env.DB.prepare("SELECT * FROM flags WHERE id = 'seed-flag-1'").first();
  assert.equal(f.status, "resolved");
  assert.equal(f.closing_note, null);
  const [entry] = await logRows(env);
  assert.equal(entry.action, "flag_resolved");

  const robin = await login(env, "member2@example.com");
  assert.equal((await call(env, "/review/flags/seed-flag-3/resolve", { method: "POST", form: {}, cookie: robin })).status, 403);
});

test("reports on content that has since gone say so and can still be closed", async () => {
  const env = makeEnv();
  await env.DB.prepare("DELETE FROM recommendations WHERE item_id = 'seed-item-trattoria' AND member_id = 'seed-admin'").run();
  const mo = await login(env, "moderator@example.com");
  const page = await (await call(env, "/review/flags", { cookie: mo })).text();
  assert.match(page, /No longer there/);
  const res = await call(env, "/review/flags/seed-flag-3/resolve", { method: "POST", form: { note: "Withdrawn." }, cookie: mo });
  assert.equal(res.status, 303);
});

// ---- Audit log -----------------------------------------------------------------------

test("image reviews and role changes are logged; only administrators see the log", async () => {
  const env = makeEnv();
  await env.DB.prepare(
    "INSERT INTO images (id, r2_key, content_type, bytes, status, reason, uploaded_by) VALUES ('img-1', 'k1', 'image/jpeg', 10, 'pending', 'new_member', 'seed-member-2')",
  ).run();
  const ada = await login(env, "admin@example.com");
  await call(env, "/review/images/img-1/approve", { method: "POST", cookie: ada });
  await call(env, "/admin/members/seed-member-1/role", { method: "POST", form: { role: "moderator" }, cookie: ada });
  await call(env, "/admin/members/seed-member-1/role", { method: "POST", form: { role: "moderator" }, cookie: ada }); // no change, no entry

  const rows = await logRows(env);
  assert.deepEqual(rows.map((r) => r.action), ["image_approved", "role_changed"]);
  assert.equal(rows[0].member_id, "seed-member-2");
  assert.deepEqual(JSON.parse(rows[1].details), { from: "member", to: "moderator" });

  const log = await (await call(env, "/admin/log", { cookie: ada })).text();
  assert.match(log, /Approved an image/);
  assert.match(log, /Changed a member(&#39;|')s role/);
  assert.match(log, /member → moderator/);

  const mo = await login(env, "moderator@example.com");
  assert.equal((await call(env, "/admin/log", { cookie: mo })).status, 403);
});

test("the audit log pages through older entries", async () => {
  const env = makeEnv();
  for (let i = 0; i < 105; i++) {
    const at = new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString();
    await env.DB.prepare("INSERT INTO moderation_log (id, actor_id, action, created_at) VALUES (?, 'seed-admin', 'flag_resolved', ?)").bind(`l${i}`, at).run();
  }
  const ada = await login(env, "admin@example.com");
  const first = await (await call(env, "/admin/log", { cookie: ada })).text();
  assert.equal((first.match(/<tr><td/g) ?? []).length, 100);
  const older = first.match(/href="(\/admin\/log\?before=[^"]+)"/)[1].replace(/&amp;/g, "&");
  const second = await (await call(env, older, { cookie: ada })).text();
  assert.equal((second.match(/<tr><td/g) ?? []).length, 5);
  assert.doesNotMatch(second, /before=/);
});
