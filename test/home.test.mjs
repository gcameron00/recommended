import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, call, login } from "./helpers.mjs";
import { ago, shortDate, when } from "../src/lib/dates.js";

const page = async (env, path, cookie) => (await call(env, path, { cookie })).text();
// From the first `from` to the next `to` after it (or the end).
function section(html, from, to) {
  const start = html.indexOf(from);
  if (start < 0) return "";
  const end = to ? html.indexOf(to, start + from.length) : -1;
  return html.slice(start, end < 0 ? undefined : end);
}
const daysAgo = (d) => new Date(Date.now() - d * 86400000).toISOString();

test("dates read as people say them", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  assert.equal(ago("2026-12-07T11:30:00Z", now), "just now");
  assert.equal(ago("2026-12-07T09:00:00Z", now), "3 hours ago");
  assert.equal(ago("2026-12-06T09:00:00Z", now), "yesterday");
  assert.equal(ago("2026-12-03T12:00:00Z", now), "4 days ago");
  assert.equal(ago("2026-11-23T12:00:00Z", now), "2 weeks ago");
  assert.equal(ago("2026-09-04T12:00:00Z", now), "4 Sep 2026");
  assert.equal(shortDate("2026-11-04T09:00:00.000Z"), "4 Nov 2026");
  assert.match(when("2026-12-03T12:00:00.000Z", now), /^<time datetime="2026-12-03T12:00:00.000Z" title="3 Dec 2026">4 days ago<\/time>$/);
  assert.equal(ago("not a date", now), "");
});

test("the home page leads with the top trending thing, then shelves of cards", async () => {
  const env = makeEnv();
  await env.DB.prepare("UPDATE recommendations SET created_at = ? WHERE item_id = 'seed-item-detective'").bind(daysAgo(1)).run();
  const html = await page(env, "/", await login(env, "member1@example.com"));
  const feature = section(html, 'class="feature"', "</a>");
  assert.match(feature, /Trending/);
  assert.match(feature, /The Sample Detective/);
  assert.match(feature, /Slow start, brilliant second season\./, "with its latest note");
  for (const title of ["From people you follow", "Trending", "Most recommended", "Recently added", "Browse by category"]) {
    assert.match(html, new RegExp(`<h2>${title}</h2>`), title);
  }
  const most = section(html, "<h2>Most recommended", "<h2>Recently added");
  assert.match(most, /<a class="card" href="\/items\/seed-item-trattoria">/);
  assert.match(html, /<nav class="scope" aria-label="Whose recommendations">\s*<a href="\/" aria-current="page">Everyone<\/a>/);
});

test("cards show recommenders' faces, people you follow first", async () => {
  const env = makeEnv();
  // Sam follows Ada, so Ada leads the trattoria's faces though Mo recommended it later.
  const html = await page(env, "/", await login(env, "member1@example.com"));
  const card = section(section(html, "<h2>Most recommended"), 'href="/items/seed-item-trattoria"', "</a>");
  assert.match(card, /<span class="who-text">Ada \(admin\) \+2<\/span>/);
  assert.equal((card.match(/class="avatar avatar-xs/g) ?? []).length, 3);
});

test("things without a picture get an illustration; approved pictures show", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const before = await page(env, "/categories/restaurant", cookie);
  assert.match(before, /<span class="card-pic art hue-\d" aria-hidden="true"><svg class="art-icon"/);

  await env.DB.prepare(
    "INSERT INTO images (id, r2_key, content_type, bytes, uploaded_by, status) VALUES ('img-1', 'images/img-1.jpg', 'image/jpeg', 100, 'seed-member-1', 'approved'), ('img-2', 'images/img-2.jpg', 'image/jpeg', 100, 'seed-member-1', 'pending')",
  ).run();
  await env.DB.prepare("UPDATE items SET image_id = 'img-1' WHERE id = 'seed-item-trattoria'").run();
  await env.DB.prepare("UPDATE items SET image_id = 'img-2' WHERE id = 'seed-item-stuebli'").run();
  const after = await page(env, "/categories/restaurant", cookie);
  assert.match(after, /<span class="card-pic"><img src="\/images\/small\/img-1\.webp"/);
  assert.doesNotMatch(after, /img-2/, "pending pictures stay out of lists");
});

test("an 'Around …' shelf for the town a member recommends most in", async () => {
  const env = makeEnv();
  // Ada recommends the Bergstübli, which is in Laax (from the seed).
  const ada = await page(env, "/", await login(env, "admin@example.com"));
  const around = section(ada, "<h2>Around Laax", "<h2>Most recommended");
  assert.match(around, /Because you recommend things there/);
  assert.match(around, /Bergstübli Muster/);
  assert.match(around, /Rösti after a day on the slopes\./);
  // Robin recommends nothing with a town: no shelf.
  assert.doesNotMatch(await page(env, "/", await login(env, "member2@example.com")), /Around /);
});

test("the sidebar lists categories with how many things each has", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const side = section(await page(env, "/saved", cookie), '<aside class="side"', "</aside>");
  assert.match(side, /<a href="\/categories\/restaurant"><svg[^>]*>.*?<\/svg><span>Restaurant<\/span><em>2<\/em><\/a>/s);
  assert.match(side, /<span>TV Series<\/span><em>1<\/em>/);
  const inCategory = section(await page(env, "/categories/tv-series", cookie), '<aside class="side"', "</aside>");
  assert.match(inCategory, /href="\/categories\/tv-series" aria-current="page"/);
  assert.doesNotMatch(inCategory, /href="\/categories" aria-current/, "the category is marked, not Browse");
  // Visitors see them too.
  assert.match(await page(env, "/categories"), /<nav class="side-nav side-cats" aria-label="Categories">/);
});

test("the following feed and comments use relative dates", async () => {
  const env = makeEnv();
  await env.DB.prepare("UPDATE recommendations SET created_at = ? WHERE item_id = 'seed-item-trattoria' AND member_id = 'seed-admin'").bind(daysAgo(3)).run();
  const html = await page(env, "/", await login(env, "member1@example.com"));
  assert.match(section(html, "<h2>From people you follow", "<h2>Trending"), /<time datetime="[^"]+" title="[^"]+">3 days ago<\/time>/);
  const item = await page(env, "/items/seed-item-trattoria");
  assert.match(item, /<time datetime="2026-11-26T18:00:00.000Z" title="26 Nov 2026">/);
});
