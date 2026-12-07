import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, call, login } from "./helpers.mjs";

const daysAgo = (d) => new Date(Date.now() - d * 86400000).toISOString();

// Sets every recommendation's date relative to now, so trending doesn't
// depend on when the tests run.
async function datedRecommendations(env, dates) {
  for (const [item, member, days] of dates) {
    await env.DB.prepare("UPDATE recommendations SET created_at = ? WHERE item_id = ? AND member_id = ?").bind(daysAgo(days), item, member).run();
  }
}

const order = (html, names) => names.map((n) => html.indexOf(n));

test("visitors get the holding page at /; members get the home page", async () => {
  const env = makeEnv();
  assert.equal(await (await call(env, "/")).text(), "asset");
  const cookie = await login(env, "member1@example.com");
  const home = await (await call(env, "/", { cookie })).text();
  assert.match(home, /Hello, Sam/);
  assert.match(home, /<h2>Trending<\/h2>/);
  assert.match(home, /<h2>Most recommended<\/h2>/);
  assert.match(home, /<h2>Recently added<\/h2>/);
  assert.match(home, /href="\/categories\/restaurant"/);
});

test("trending favours recent recommendations; most recommended counts them all", async () => {
  const env = makeEnv();
  await datedRecommendations(env, [
    // Trattoria: 3 recommendations, but old (two outside the 28 days).
    ["seed-item-trattoria", "seed-member-1", 60],
    ["seed-item-trattoria", "seed-admin", 40],
    ["seed-item-trattoria", "seed-moderator", 25],
    // Detective: 2, both this week.
    ["seed-item-detective", "seed-member-2", 3],
    ["seed-item-detective", "seed-member-1", 1],
    // Stübli: 1, older than 28 days.
    ["seed-item-stuebli", "seed-admin", 30],
  ]);
  const cookie = await login(env, "member1@example.com");
  const home = await (await call(env, "/", { cookie })).text();
  const feature = home.slice(home.indexOf('class="feature"'), home.indexOf("<h2>From people you follow"));
  const trending = home.slice(home.indexOf("<h2>Trending"), home.indexOf("<h2>Most recommended"));
  const most = home.slice(home.indexOf("<h2>Most recommended"), home.indexOf("<h2>Recently added"));

  assert.match(feature, /The Sample Detective/, "this week's top thing is the feature");
  assert.match(trending, /Trattoria Esempio/, "older ones follow");
  assert.doesNotMatch(trending, /The Sample Detective/, "not repeated");
  assert.doesNotMatch(feature + trending, /Bergstübli/, "nothing in the last 28 days");

  const [t, d, s] = order(most, ["Trattoria Esempio", "The Sample Detective", "Bergstübli Muster"]);
  assert.ok(t < d && d < s, "by count");
});

test("search finds names across categories, and treats % and _ literally", async () => {
  const env = makeEnv();
  const res = await (await call(env, "/search?q=sample")).text();
  assert.match(res, /Trattoria Esempio/);
  assert.match(res, /The Sample Detective/);
  assert.match(res, /Restaurant/);
  const two = await (await call(env, "/search?q=sample%20detective")).text();
  assert.doesNotMatch(two, /Trattoria Esempio \(sample\)<\/a>/, "all words must match");
  assert.match(await (await call(env, "/search?q=%25")).text(), /Nothing called “%” yet/);
});

test("category pages filter by searchable attributes and sort", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  // A third restaurant, with a town from the lookup.
  await call(env, "/items/new/restaurant", {
    method: "POST",
    form: [["name", "Laax Grill"], ["a:place.location", "Via Principala 1, 7032 Laax"], ["a:restaurant.cuisine", "cuisine-swiss"], ["a:restaurant.booking", "1"], ["confirm_new", "1"]],
    cookie,
  });
  const page = async (qs) => (await call(env, `/categories/restaurant${qs}`)).text();

  const all = await page("");
  assert.match(all, /3 results/);
  assert.match(all, /name="f:restaurant.cuisine" value="cuisine-italian"/, "pick-list filter");
  assert.match(all, /name="f:place.town" value="Laax"/, "town filter from items' values");
  assert.doesNotMatch(all, /name="f:business.website"/, "not searchable");

  assert.match(await page("?f:restaurant.cuisine=cuisine-italian"), /1 result</);
  const either = await page("?f:restaurant.cuisine=cuisine-italian&f:restaurant.cuisine=cuisine-swiss");
  assert.match(either, /3 results/, "any of the chosen values");
  const both = await page("?f:restaurant.cuisine=cuisine-swiss&f:restaurant.booking=1");
  assert.match(both, /1 result</, "all attributes must match");
  assert.match(both, /Laax Grill/);
  assert.match(await page("?f:place.town=Laax"), /Laax Grill/);
  assert.match(await page("?f:restaurant.cuisine=not-a-value"), /3 results/, "unknown values ignored");
  assert.match(await page("?q=grill"), /1 result</);

  const byName = await page("?sort=name");
  const [b, l, t] = order(byName, ["Bergstübli", "Laax Grill", "Trattoria"]);
  assert.ok(b < l && l < t);
  assert.match(await page("?sort=bogus"), /value="recommended" selected/);
});

test("number filters use from/to", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  await call(env, "/items/new/tv-series", { method: "POST", form: [["name", "Old Show"], ["a:screen.year", "1999"]], cookie });
  const tv = async (qs) => (await call(env, `/categories/tv-series${qs}`)).text();
  assert.match(await tv("?f:screen.year:min=2000"), /The Sample Detective/);
  assert.doesNotMatch(await tv("?f:screen.year:min=2000"), /Old Show/);
  assert.match(await tv("?f:screen.year:max=2000"), /Old Show/);
  assert.match(await tv("?f:screen.year:min=abc"), /2 results/, "invalid numbers ignored");
});

test("members suggest pick-list values; existing ones are just picked", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const form = await (await call(env, "/items/new/restaurant", { cookie })).text();
  assert.match(form, /name="suggest:restaurant.cuisine"/);

  const res = await call(env, "/items/new/restaurant", {
    method: "POST",
    form: [["name", "Andes Kitchen"], ["a:place.location", "Somewhere 1"], ["suggest:restaurant.cuisine", "  Peruvian "], ["suggest:restaurant.dietary", "vegan"], ["confirm_new", "1"]],
    cookie,
  });
  assert.match(res.headers.get("Location"), /\?suggested=1$/);
  const id = res.headers.get("Location").split("/").pop().split("?")[0];
  assert.equal(
    await env.DB.prepare("SELECT value FROM item_values WHERE item_id = ? AND attribute_id = 'restaurant.dietary'").bind(id).first("value"),
    '["dietary-vegan"]',
    "an existing value is picked straight away",
  );
  const s = await env.DB.prepare("SELECT * FROM choice_values WHERE label = 'Peruvian'").first();
  assert.equal(s.status, "suggested");
  assert.equal(s.suggested_by, "seed-member-1");
  assert.equal(s.suggested_item_id, id);
  assert.doesNotMatch(await (await call(env, "/items/new/restaurant", { cookie })).text(), />\s*Peruvian</, "not offered until approved");
  assert.match(await (await call(env, `/items/${id}?suggested=1`)).text(), /gone to an administrator/);

  const admin = await login(env, "admin@example.com");
  const queue = await (await call(env, "/admin/suggestions", { cookie: admin })).text();
  assert.match(queue, /Peruvian/);
  assert.match(queue, /Andes Kitchen/);
  await call(env, `/admin/suggestions/${s.id}/approve`, { method: "POST", cookie: admin });
  assert.equal(
    await env.DB.prepare("SELECT value FROM item_values WHERE item_id = ? AND attribute_id = 'restaurant.cuisine'").bind(id).first("value"),
    JSON.stringify([s.id]),
    "approving adds it to the item",
  );
  assert.match(await (await call(env, "/items/new/restaurant", { cookie })).text(), />\s*Peruvian</);
  assert.match(await (await call(env, `/items/${id}`)).text(), /<dd>Peruvian<\/dd>/);
});

test("rejected suggestions go nowhere; only admins decide; one suggestion per value", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  for (const name of ["First Place", "Second Place"]) {
    await call(env, "/items/new/tv-series", { method: "POST", form: [["name", name], ["suggest:screen.genres", "Noir"], ["confirm_new", "1"]], cookie });
  }
  assert.equal(await env.DB.prepare("SELECT count(*) AS n FROM choice_values WHERE label = 'Noir'").first("n"), 1);
  const s = await env.DB.prepare("SELECT id FROM choice_values WHERE label = 'Noir'").first();

  const mo = await login(env, "moderator@example.com");
  assert.equal((await call(env, "/admin/suggestions", { cookie: mo })).status, 403);
  assert.equal((await call(env, `/admin/suggestions/${s.id}/approve`, { method: "POST", cookie: mo })).status, 403);

  const admin = await login(env, "admin@example.com");
  await call(env, `/admin/suggestions/${s.id}/reject`, { method: "POST", cookie: admin });
  assert.equal(await env.DB.prepare("SELECT status FROM choice_values WHERE id = ?").bind(s.id).first("status"), "rejected");
  assert.equal((await call(env, `/admin/suggestions/${s.id}/approve`, { method: "POST", cookie: admin })).status, 404, "already decided");
});

test("the header offers Search", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  assert.match(await (await call(env, "/me", { cookie })).text(), /href="\/search"/);
});
