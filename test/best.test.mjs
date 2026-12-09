import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, call, login } from "./helpers.mjs";
import { validYear, matchCategory, sectionFor, SECTIONS } from "../src/best.js";

const YEAR = new Date().getUTCFullYear();
const MEMBERS = ["seed-admin", "seed-moderator", "seed-member-1", "seed-member-2", "seed-reviewer"];
const now = () => new Date().toISOString();

async function run(env, sql, ...binds) {
  await env.DB.prepare(sql).bind(...binds).run();
}

async function addItem(env, id, category, name) {
  await run(env, "INSERT INTO items (id, category_id, name, created_by, created_at) VALUES (?, ?, ?, 'seed-admin', '2025-06-01T00:00:00.000Z')", id, category, name);
}

// `picks` members pick it this year; `recs` members recommend it this year.
async function item(env, id, category, name, { picks = 0, recs = 0 } = {}) {
  await addItem(env, id, category, name);
  for (const m of MEMBERS.slice(0, picks)) await run(env, "INSERT INTO best_picks (member_id, item_id, year) VALUES (?, ?, ?)", m, id, YEAR);
  for (const m of MEMBERS.slice(0, recs)) await run(env, "INSERT INTO recommendations (item_id, member_id, created_at, updated_at) VALUES (?, ?, ?, ?)", id, m, now(), now());
}

const section = (html, title) => {
  const start = html.indexOf(`<h2>${title}</h2>`);
  return start < 0 ? "" : html.slice(start, html.indexOf("</section>", start));
};
const names = (html) => [...html.matchAll(/<li><a href="\/items\/[^"]+">([^<]+)</g)].map((m) => m[1]);

test("finds categories by id or name, ignoring case, spaces and plurals", () => {
  const [tv, books, films] = SECTIONS;
  assert.equal(matchCategory(tv, [{ id: "tv-series", name: "TV Series" }])?.id, "tv-series");
  assert.equal(matchCategory(books, [{ id: "reading", name: "Books" }])?.id, "reading");
  assert.equal(matchCategory(films, [{ id: "movie", name: "Movie" }])?.id, "movie");
  assert.equal(matchCategory(films, [{ id: "restaurant", name: "Restaurant" }]), null);
  assert.equal(sectionFor({ id: "restaurant", name: "Restaurant" }), null);
  assert.equal(sectionFor({ id: "album", name: "Album" })?.title, "Albums");
});

test("the page exists from 2026 to this year", () => {
  const at = new Date("2027-03-01T00:00:00Z");
  assert.equal(validYear("2026", at), 2026);
  assert.equal(validYear("2027", at), 2027);
  assert.equal(validYear("2028", at), null);
  assert.equal(validYear("2025", at), null);
  assert.equal(validYear("abcd", at), null);
});

test("ranks by members' picks, then that year's recommendations; top 5 only", async () => {
  const env = makeEnv();
  await run(env, "INSERT INTO categories (id, name, position) VALUES ('film', 'Film', 3), ('album', 'Album', 4)");
  await item(env, "f1", "film", "Most Picked", { picks: 3 });
  await item(env, "f2", "film", "Picked Twice", { picks: 2, recs: 1 });
  await item(env, "f3", "film", "Picked Once", { picks: 1 });
  await item(env, "f4", "film", "Much Recommended", { recs: 4 });
  await item(env, "f5", "film", "Recommended Twice", { recs: 2 });
  await item(env, "f6", "film", "Recommended Once", { recs: 1 });
  await addItem(env, "f7", "film", "Neither");

  const html = await (await call(env, `/best/${YEAR}`)).text();
  const films = section(html, "Films");
  assert.deepEqual(names(films), ["Most Picked", "Picked Twice", "Picked Once", "Much Recommended", "Recommended Twice"]);
  assert.match(films, /Picked by Ada \(admin\), Mo \(moderator\), Sam/);
  assert.match(films, /Picked by [^<]+ · 1 recommendation in /);
  assert.match(section(html, "Books"), /no Book category yet/);
  assert.match(section(html, "Albums"), /Nobody has picked or recommended any albums/);
});

test("2026 from the seed: the sample series is picked by Sam and Robin", async () => {
  const env = makeEnv();
  const html = await (await call(env, "/best/2026")).text();
  assert.match(section(html, "TV shows"), /The Sample Detective \(sample\)<\/a>\s*<span class="muted small">Picked by Sam, Robin/);
});

test("members pick from an item page, up to 5 per category", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member2@example.com"); // Robin
  for (let n = 1; n <= 6; n++) await addItem(env, `tv${n}`, "tv-series", `Show ${n}`);

  // Visitors see no pick button; members do, on TV but not on restaurants.
  assert.doesNotMatch(await (await call(env, "/items/tv1")).text(), /Pick for Best of/);
  assert.match(await (await call(env, "/items/tv1", { cookie })).text(), new RegExp(`☆ Pick for Best of ${YEAR}`));
  assert.doesNotMatch(await (await call(env, "/items/seed-item-trattoria", { cookie })).text(), /Pick for Best of/);
  assert.equal((await call(env, "/items/seed-item-trattoria/pick", { method: "POST", cookie })).status, 400);

  // Robin's seeded 2026 pick counts towards the limit only in 2026.
  const already = YEAR === 2026 ? 1 : 0;
  for (let n = 1; n <= 5 - already; n++) {
    assert.equal((await call(env, `/items/tv${n}/pick`, { method: "POST", cookie })).status, 303);
  }
  const full = await call(env, "/items/tv6/pick", { method: "POST", cookie });
  assert.equal(full.status, 400);
  assert.match(await full.text(), /already picked 5 tv shows/);
  assert.match(await (await call(env, "/items/tv1", { cookie })).text(), new RegExp(`In your <a href="/best/${YEAR}">Best of ${YEAR}</a>`));

  // The Best of page shows a summary with a link to edit.
  const best = await (await call(env, `/best/${YEAR}`, { cookie })).text();
  assert.match(best, /<h2>Your top 5<\/h2>/);
  assert.match(best, /href="\/my-top-5">Edit your top 5/);
});

test("'My top 5': add from a list, remove, and it shows on the member's page", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member2@example.com"); // Robin
  await addItem(env, "tvA", "tv-series", "Show A");
  await addItem(env, "tvB", "tv-series", "Show B");

  assert.equal((await call(env, "/my-top-5")).headers.get("Location"), "/login", "members only");
  const mine = await (await call(env, "/my-top-5", { cookie })).text();
  assert.match(mine, new RegExp(`<h1>My top 5 of ${YEAR}</h1>`));
  assert.match(mine, /<option value="tvA">Show A<\/option>/);
  assert.doesNotMatch(mine, /<option value="seed-item-trattoria">/, "only Best of categories");

  const added = await call(env, "/my-top-5", { method: "POST", form: { item: "tvA" }, cookie });
  assert.equal(added.headers.get("Location"), "/my-top-5");
  const after = await (await call(env, "/my-top-5", { cookie })).text();
  assert.match(after, /action="\/items\/tvA\/unpick"/);
  assert.doesNotMatch(after, /<option value="tvA">/, "not offered twice");
  assert.equal((await call(env, "/my-top-5", { method: "POST", form: { item: "seed-item-trattoria" }, cookie })).status, 400);
  assert.equal((await call(env, "/my-top-5", { method: "POST", form: { item: "nope" }, cookie })).status, 400);

  const page = await (await call(env, "/members/seed-member-2")).text();
  assert.match(page, new RegExp(`<h2>Top 5 of ${YEAR}</h2>`));
  assert.match(page, /Show A/);

  const removed = await call(env, "/items/tvA/unpick", { method: "POST", form: { back: "mine" }, cookie });
  assert.equal(removed.headers.get("Location"), "/my-top-5");
  assert.doesNotMatch(await (await call(env, "/members/seed-member-2")).text(), /Show A/);
});

test("visitors see the ranking but no 'Your picks'", async () => {
  const env = makeEnv();
  const html = await (await call(env, `/best/${YEAR}`)).text();
  assert.match(html, new RegExp(`<h1>Best of ${YEAR}</h1>`));
  assert.doesNotMatch(html, /Your top 5/);
});

test("other years: 404 before 2026 and after this year; /best goes to this year", async () => {
  const env = makeEnv();
  assert.equal((await call(env, "/best/2025")).status, 404);
  assert.equal((await call(env, `/best/${YEAR + 1}`)).status, 404);
  assert.equal((await call(env, "/best")).headers.get("Location"), `/best/${YEAR}`);
});

test("Browse links to the page", async () => {
  const env = makeEnv();
  assert.match(await (await call(env, "/categories")).text(), new RegExp(`class="promo" href="/best/${YEAR}">[\\s\\S]*?<strong>Best of ${YEAR}</strong>`));
});

test("'My top 5': members put their picks in order", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member2@example.com"); // Robin
  // Start from no TV picks (Robin's seeded 2026 pick is TV).
  await run(env, "DELETE FROM best_picks WHERE member_id = 'seed-member-2'");
  for (const n of ["A", "B", "C"]) {
    await addItem(env, `tv${n}`, "tv-series", `Show ${n}`);
    assert.equal((await call(env, "/my-top-5", { method: "POST", form: { item: `tv${n}` }, cookie })).status, 303);
  }
  const shows = async (path = "/my-top-5") => [...(await (await call(env, path, { cookie })).text()).matchAll(/<a href="\/items\/tv\w">(Show \w)</g)].map((m) => m[1]);
  assert.deepEqual(await shows(), ["Show A", "Show B", "Show C"], "in the order picked");

  const page = await (await call(env, "/my-top-5", { cookie })).text();
  assert.match(page, /<ol class="list picks" data-reorder="tv-series"/);
  assert.match(page, /aria-label="Move Show A up" title="Move up" disabled/, "the first can't go up");
  assert.match(page, /aria-label="Move Show C down" title="Move down" disabled/, "the last can't go down");
  assert.match(page, /src="\/assets\/js\/reorder.js"/);

  // Drag and drop sends the whole order (the script asks for JSON).
  const json = { Accept: "application/json" };
  const saved = await call(env, "/my-top-5/order", { method: "POST", form: { category: "tv-series", order: "tvC,tvA,tvB" }, cookie, headers: json });
  assert.equal(saved.status, 204);
  assert.deepEqual(await shows(), ["Show C", "Show A", "Show B"]);
  assert.deepEqual(await shows("/members/seed-member-2"), ["Show C", "Show A", "Show B"], "the public page follows it");

  // A stale or foreign order changes nothing.
  for (const order of ["tvC,tvA", "tvC,tvA,tvB,seed-item-detective", "tvC,tvC,tvA"]) {
    const res = await call(env, "/my-top-5/order", { method: "POST", form: { category: "tv-series", order }, cookie, headers: json });
    assert.equal(res.status, 409, order);
  }
  assert.deepEqual(await shows(), ["Show C", "Show A", "Show B"]);

  // Without the script: the ↑ and ↓ forms.
  const up = await call(env, "/my-top-5/move", { method: "POST", form: { item: "tvB", direction: "up" }, cookie });
  assert.equal(up.headers.get("Location"), "/my-top-5");
  assert.deepEqual(await shows(), ["Show C", "Show B", "Show A"]);
  await call(env, "/my-top-5/move", { method: "POST", form: { item: "tvC", direction: "up" }, cookie });
  assert.deepEqual(await shows(), ["Show C", "Show B", "Show A"], "the first stays first");
  assert.equal((await call(env, "/my-top-5/move", { method: "POST", form: { item: "seed-item-detective", direction: "up" }, cookie })).status, 400);

  // A new pick goes to the end; removing one keeps the rest in order.
  await addItem(env, "tvD", "tv-series", "Show D");
  await call(env, "/my-top-5", { method: "POST", form: { item: "tvD" }, cookie });
  await call(env, "/items/tvB/unpick", { method: "POST", form: { back: "mine" }, cookie });
  assert.deepEqual(await shows(), ["Show C", "Show A", "Show D"]);

  assert.equal((await call(env, "/my-top-5/order", { method: "POST", form: { category: "tv-series", order: "tvA" } })).headers.get("Location"), "/login", "members only");
});
