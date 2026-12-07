import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, call } from "./helpers.mjs";
import { validYear, matchCategory, SECTIONS } from "../src/best.js";

const MEMBERS = ["seed-admin", "seed-moderator", "seed-member-1", "seed-member-2", "seed-reviewer"];

async function run(env, sql, ...binds) {
  await env.DB.prepare(sql).bind(...binds).run();
}

// An item with `inYear` recommendations dated in 2026 and `before` dated in
// 2025, from different members.
async function item(env, id, category, name, inYear, before = 0) {
  await run(env, "INSERT INTO items (id, category_id, name, created_by, created_at) VALUES (?, ?, ?, 'seed-admin', '2025-06-01T00:00:00.000Z')", id, category, name);
  const dates = [...Array(inYear).fill("2026-03-01T00:00:00.000Z"), ...Array(before).fill("2025-12-31T23:59:59.000Z")];
  for (const [n, date] of dates.entries()) {
    await run(env, "INSERT INTO recommendations (item_id, member_id, created_at, updated_at) VALUES (?, ?, ?, ?)", id, MEMBERS[n], date, date);
  }
}

test("finds categories by id or name, ignoring case, spaces and plurals", () => {
  const [tv, books, films] = SECTIONS;
  assert.equal(matchCategory(tv, [{ id: "tv-series", name: "TV Series" }])?.id, "tv-series");
  assert.equal(matchCategory(books, [{ id: "reading", name: "Books" }])?.id, "reading");
  assert.equal(matchCategory(films, [{ id: "movie", name: "Movie" }])?.id, "movie");
  assert.equal(matchCategory(films, [{ id: "restaurant", name: "Restaurant" }]), null);
});

test("the page exists from 2026 to this year", () => {
  const now = new Date("2027-03-01T00:00:00Z");
  assert.equal(validYear("2026", now), 2026);
  assert.equal(validYear("2027", now), 2027);
  assert.equal(validYear("2028", now), null);
  assert.equal(validYear("2025", now), null);
  assert.equal(validYear("abcd", now), null);
});

test("best of 2026: top 5 per category by that year's recommendations", async () => {
  const env = makeEnv();
  await run(env, "INSERT INTO categories (id, name, position) VALUES ('film', 'Film', 3), ('album', 'Album', 4)");
  // Films: six, so one drops off. "Old Favourite" has the most overall, but
  // most of them came before 2026.
  await item(env, "f1", "film", "Film One", 5);
  await item(env, "f2", "film", "Film Two", 4);
  await item(env, "f3", "film", "Film Three", 3);
  await item(env, "f4", "film", "Film Four", 2);
  await item(env, "f5", "film", "Film Five", 1, 1);
  await item(env, "f6", "film", "Old Favourite", 1, 4);
  await item(env, "f7", "film", "Only Last Year", 0, 5);

  const res = await call(env, "/best/2026");
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<h1>Best of 2026<\/h1>/);
  const section = (title) => html.slice(html.indexOf(`<h2>${title}</h2>`), html.indexOf("</section>", html.indexOf(`<h2>${title}</h2>`)));

  const films = section("Films");
  const names = [...films.matchAll(/href="\/items\/[^"]+">([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(names, ["Film One", "Film Two", "Film Three", "Film Four", "Old Favourite"], "ties go to most recommended overall; only 5");
  assert.match(films, /5 recommendations in 2026/);
  assert.match(films, /1 recommendation in 2026/);

  assert.doesNotMatch(html, /<h2>TV shows<\/h2>/, "2026's TV ranking is replaced by Kris's picks");
  assert.match(section("Books"), /no Book category yet/);
  assert.match(section("Albums"), /Nothing recommended in 2026 yet/);
});

test("other years: 404 before 2026 and after this year; /best goes to this year", async () => {
  const env = makeEnv();
  assert.equal((await call(env, "/best/2025")).status, 404);
  assert.equal((await call(env, `/best/${new Date().getUTCFullYear() + 1}`)).status, 404);
  const res = await call(env, "/best");
  assert.equal(res.headers.get("Location"), `/best/${new Date().getUTCFullYear()}`);
});

test("Browse links to the page", async () => {
  const env = makeEnv();
  const year = new Date().getUTCFullYear();
  assert.match(await (await call(env, "/categories")).text(), new RegExp(`href="/best/${year}">Best of ${year}`));
});

test("2026 starts with Kris's TV picks instead of the TV ranking, linking to Apple TV", async () => {
  const env = makeEnv();
  const html = await (await call(env, "/best/2026")).text();
  const picks = html.indexOf("Kris&#39;s picks");
  const books = html.indexOf("<h2>Books</h2>");
  assert.ok(picks > -1 && picks < books, "first, before Books");
  assert.doesNotMatch(html, /The Sample Detective/);
  const list = html.slice(picks, books);
  const names = [...list.matchAll(/rel="noopener noreferrer">([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(names, ["For All Mankind", "Paradise", "Chad Powers", "Arcane", "The Pitt"]);
  assert.equal([...list.matchAll(/href="https:\/\/tv\.apple\.com\/ch\/show\//g)].length, 4);
  assert.match(list, /href="https:\/\/www\.netflix\.com\/title\/81435684"/, "Arcane links to Netflix");
  assert.match(list, /On Netflix/);

  const bookPicks = html.slice(html.indexOf("Kris&#39;s picks: books"), html.indexOf("<h2>Films</h2>"));
  assert.match(bookPicks, /The Will of the Many/);
  assert.match(bookPicks, /Dungeon Crawler Carl/);
  assert.match(bookPicks, /href="https:\/\/www\.amazon\.co\.uk\/dp\//);
});
