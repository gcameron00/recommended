import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, call, login } from "./helpers.mjs";

const recRow = (env, item, member) =>
  env.DB.prepare("SELECT * FROM recommendations WHERE item_id = ? AND member_id = ?").bind(item, member).first();
const count = (env, item) => env.DB.prepare("SELECT count(*) AS n FROM recommendations WHERE item_id = ?").bind(item).first("n");

async function setJoined(env, memberId, daysAgo) {
  await env.DB.prepare("UPDATE members SET created_at = ? WHERE id = ?").bind(new Date(Date.now() - daysAgo * 86400000).toISOString(), memberId).run();
}

test("the sample items come with recommendations and notes", async () => {
  const env = makeEnv();
  assert.equal(await count(env, "seed-item-trattoria"), 3);
  assert.equal((await recRow(env, "seed-item-trattoria", "seed-member-1")).note, "Proper wood-fired pizza and a friendly owner.");
  const page = await (await call(env, "/items/seed-item-trattoria")).text();
  assert.match(page, /★ Recommended by 3 members/);
  assert.match(page, /Book ahead on Fridays\./);
  assert.match(page, /<a href="\/members\/seed-admin"><strong>Ada \(admin\)<\/strong><\/a>/);
  assert.match(page, /<a href="\/login">Log in<\/a> to recommend it/);
  const list = await (await call(env, "/categories/restaurant")).text();
  const card = list.slice(list.indexOf('href="/items/seed-item-trattoria"'));
  assert.match(card.slice(0, card.indexOf("</a>")), /Trattoria Esempio \(sample\)<\/strong>[\s\S]*<span class="who-text">[^<]+ \+2<\/span>/, "three recommenders");
});

test("adding an item recommends it, with the note", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const res = await call(env, "/items/new/tv-series", { method: "POST", form: [["name", "New show"], ["note", "  Great cast.\nWatch it.  "]], cookie });
  const id = res.headers.get("Location").split("/").pop();
  const rec = await recRow(env, id, "seed-member-1");
  assert.equal(rec.note, "Great cast.\nWatch it.");
  assert.match(await (await call(env, `/items/${id}`)).text(), /★ Recommended by 1 member</);
});

test("members recommend, edit their note and withdraw; one each", async () => {
  const env = makeEnv();
  const robin = await login(env, "member2@example.com");
  await call(env, "/items/seed-item-stuebli/recommend", { method: "POST", form: { note: "Lovely view" }, cookie: robin });
  assert.equal(await count(env, "seed-item-stuebli"), 2);
  const first = await recRow(env, "seed-item-stuebli", "seed-member-2");

  const page = await (await call(env, "/items/seed-item-stuebli", { cookie: robin })).text();
  assert.match(page, />Lovely view<\/textarea>/);
  assert.match(page, /Save note/);
  assert.match(page, /Withdraw your recommendation/);

  await call(env, "/items/seed-item-stuebli/recommend", { method: "POST", form: { note: "" }, cookie: robin });
  assert.equal(await count(env, "seed-item-stuebli"), 2, "still one each");
  const edited = await recRow(env, "seed-item-stuebli", "seed-member-2");
  assert.equal(edited.note, null);
  assert.equal(edited.created_at, first.created_at, "editing keeps the date");

  const res = await call(env, "/items/seed-item-stuebli/withdraw", { method: "POST", cookie: robin });
  assert.equal(res.headers.get("Location"), "/items/seed-item-stuebli#recommendations");
  assert.equal(await recRow(env, "seed-item-stuebli", "seed-member-2"), null);
});

test("notes are limited and escaped", async () => {
  const env = makeEnv();
  const robin = await login(env, "member2@example.com");
  const long = await call(env, "/items/seed-item-stuebli/recommend", { method: "POST", form: { note: "x".repeat(501) }, cookie: robin });
  assert.equal(long.status, 400);
  assert.match(await long.text(), /under 500 characters/);
  await call(env, "/items/seed-item-stuebli/recommend", { method: "POST", form: { note: "<script>alert(1)</script>" }, cookie: robin });
  const page = await (await call(env, "/items/seed-item-stuebli")).text();
  assert.doesNotMatch(page, /<script>alert/);
  assert.match(page, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test("visitors can't recommend", async () => {
  const env = makeEnv();
  const res = await call(env, "/items/seed-item-stuebli/recommend", { method: "POST", form: { note: "x" } });
  assert.equal(res.headers.get("Location"), "/login");
  assert.equal((await call(env, "/items/nope/recommend", { method: "POST", form: {}, cookie: await login(env, "member1@example.com") })).status, 404);
});

test("new members can recommend only so many things a day; established ones and staff aren't limited", async () => {
  const env = makeEnv();
  await env.DB.prepare("UPDATE settings SET value = '2' WHERE key = 'new_member_daily_posts'").run();
  await setJoined(env, "seed-member-2", 3);
  const robin = await login(env, "member2@example.com");
  // Robin already recommended the detective series (seed, weeks ago: doesn't count).
  await call(env, "/items/seed-item-stuebli/recommend", { method: "POST", form: { note: "one" }, cookie: robin });
  await call(env, "/items/new/tv-series", { method: "POST", form: [["name", "Second"]], cookie: robin });
  const third = await call(env, "/items/seed-item-trattoria/recommend", { method: "POST", form: { note: "three" }, cookie: robin });
  assert.equal(third.status, 400);
  assert.match(await third.text(), /post 2 times a day \(recommendations and comments\) for their first 14 days/);
  const blockedAdd = await call(env, "/items/new/tv-series", { method: "POST", form: [["name", "Third"]], cookie: robin });
  assert.equal(blockedAdd.status, 400);
  assert.match(await blockedAdd.text(), /post 2 times a day/);
  assert.equal(await env.DB.prepare("SELECT count(*) AS n FROM items WHERE name = 'Third'").first("n"), 0);

  // Editing an existing note isn't a new post.
  const edit = await call(env, "/items/seed-item-stuebli/recommend", { method: "POST", form: { note: "edited" }, cookie: robin });
  assert.equal(edit.status, 303);

  // Once the period is over, no limit.
  await setJoined(env, "seed-member-2", 30);
  assert.equal((await call(env, "/items/seed-item-trattoria/recommend", { method: "POST", form: {}, cookie: robin })).status, 303);

  // Moderators are never limited.
  await setJoined(env, "seed-moderator", 1);
  const mo = await login(env, "moderator@example.com");
  for (const name of ["M1", "M2", "M3"]) {
    assert.equal((await call(env, "/items/new/tv-series", { method: "POST", form: [["name", name]], cookie: mo })).status, 303);
  }
});

test("member pages show name, photo, bio and recommendations, never the email", async () => {
  const env = makeEnv();
  const page = await (await call(env, "/members/seed-member-1")).text();
  assert.match(page, /<h1>Sam<\/h1>/);
  assert.match(page, /Mostly TV\./);
  assert.match(page, /Recommends 2 things/);
  assert.match(page, /The Sample Detective \(sample\)/);
  assert.match(page, /Proper wood-fired pizza/);
  assert.doesNotMatch(page, /member1@example\.com/);
  assert.doesNotMatch(page, /Edit your profile/);

  const sam = await login(env, "member1@example.com");
  assert.match(await (await call(env, "/members/seed-member-1", { cookie: sam })).text(), /This is how other people see you/);
  assert.match(await (await call(env, "/me", { cookie: sam })).text(), /href="\/members\/seed-member-1"/);

  assert.equal((await call(env, "/members/nope")).status, 404);
  await env.DB.prepare("UPDATE members SET status = 'suspended' WHERE id = 'seed-member-2'").run();
  assert.equal((await call(env, "/members/seed-member-2")).status, 404, "suspended members' pages are hidden");
});
