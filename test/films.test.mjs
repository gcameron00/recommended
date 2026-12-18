// The Film category (issue #42): the migration, film pages (schema.org
// Movie, Open Graph video.movie), Letterboxd (structured data in a CDATA
// comment; the address when the page refuses), Wikipedia titles, and IMDb
// film links. No network: pages are faked.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeEnv, call, login, fakeAI } from "./helpers.mjs";
import { parseHtml, facts, cleanTitle } from "../src/scan.js";
import { letterboxdSlug, fromSlug } from "../src/scan-rules.js";
import { needsAi } from "../src/ai-fill.js";
import { filmFacts, pickFilm } from "../src/wikipedia.js";

const JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x09, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01,
  0xff, 0xda, 0x00, 0x04, 0x01, 0x02, 0x49, 0x4d, 0x47, 0xff, 0xd9,
]);
const html = (head, body = "") => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;
const LONG_TEXT = "A team of explorers travel through a wormhole in space in an attempt to ensure humanity's survival. ".repeat(3);

// Shaped like JustWatch in German: a Movie with director and German genres.
const GUIDE = "https://www.justwatch.example.com/ch/Film/interstellar";
// Shaped like Letterboxd: JSON-LD in a CDATA comment, og:type video.movie,
// the year in og:title, the director in the Twitter card.
const BOXD = "https://letterboxd.com/film/the-remains-of-the-day/";

const PAGES = {
  [GUIDE]: {
    body: html(
      `<title>Interstellar - Film: Jetzt online Stream finden und anschauen</title>
       <meta property="og:type" content="video.movie">
       <meta property="og:image" content="https://images.example.net/poster/interstellar.jpg">
       ${ld({
         "@type": "Movie",
         name: "Interstellar",
         dateCreated: "2014-11-06",
         director: [{ "@type": "Person", name: "Christopher Nolan" }],
         genre: ["Action & Abenteuer", "Drama", "Science-Fiction", "Kinder & Familie"],
         sameAs: "https://www.imdb.com/title/tt0816692/",
       })}`,
    ),
  },
  "https://images.example.net/poster/interstellar.jpg": { type: "image/jpeg", bytes: JPEG },
  [BOXD]: {
    body: html(
      `<title>&lrm;The Remains of the Day (1993) directed by James Ivory • Reviews, film + cast &bull; Letterboxd</title>
       <meta property="og:title" content="The Remains of the Day (1993)">
       <meta property="og:type" content="video.movie">
       <meta name="twitter:label1" content="Directed by">
       <meta name="twitter:data1" content="James Ivory">
       <script type="application/ld+json">
/* <![CDATA[ */
${JSON.stringify({ "@type": "Movie", name: "The Remains of the Day", director: [{ "@type": "Person", name: "James Ivory" }], genre: ["Romance", "Drama"], image: "https://posters.example.net/remains.jpg", releasedEvent: [{ startDate: "1993" }] })}
/* ]]> */
</script>`,
    ),
  },
  "https://posters.example.net/remains.jpg": { type: "image/jpeg", bytes: JPEG },
  // Letterboxd sometimes answers with a Cloudflare challenge.
  "https://letterboxd.com/film/dune-2021/": { status: 403, body: "Just a moment..." },
  // Wikipedia knows Dune (2021) and its poster.
  "https://en.wikipedia.org/w/rest.php/v1/search/page?q=Dune%202021%20film&limit=8": {
    type: "application/json",
    body: JSON.stringify({ pages: [
      { key: "Dune_(1984_film)", title: "Dune (1984 film)", description: "1984 film by David Lynch" },
      { key: "Dune_(2021_film)", title: "Dune (2021 film)", description: "Film by Denis Villeneuve" },
    ] }),
  },
  "https://en.wikipedia.org/api/rest_v1/page/summary/Dune_(2021_film)": {
    type: "application/json",
    body: JSON.stringify({
      type: "standard", title: "Dune (2021 film)", description: "Film by Denis Villeneuve",
      thumbnail: { source: "https://upload.example.net/thumb/dune.jpg", width: 220, height: 326 },
      originalimage: { source: "https://upload.example.net/dune.jpg", width: 400, height: 593 },
    }),
  },
  "https://upload.example.net/dune.jpg": { type: "image/jpeg", bytes: JPEG },
  "https://letterboxd.com/film/no-such-film-2020/": { status: 403, body: "Just a moment..." },
  // IMDb refuses; TVmaze doesn't know a film.
  "https://api.tvmaze.com/lookup/shows?imdb=tt0816692": { status: 404, body: "" },
  "https://en.wikipedia.example.org/wiki/Interstellar_(film)": {
    body: html(`<title>Interstellar (film) - Wikipedia</title>`, `<p>${LONG_TEXT}</p><p>Directed by Christopher Nolan. Release date November 2014.</p>`),
  },
};

function fakeWeb(pages = PAGES) {
  const calls = [];
  const web = async (url) => {
    calls.push(url);
    const p = pages[url];
    if (!p) return new Response("not found", { status: 404, headers: { "Content-Type": "text/html" } });
    const headers = { "Content-Type": p.type ?? "text/html; charset=utf-8" };
    if (p.location) headers.Location = p.location;
    return new Response(p.bytes ?? p.body ?? null, { status: p.status ?? 200, headers });
  };
  web.calls = calls;
  return web;
}

function filmEnv(extract = {}) {
  const env = makeEnv({ ai: fakeAI({ extract }) });
  env.SCAN_FETCH = fakeWeb();
  return env;
}

const scan = (env, cookie, form) => call(env, "/items/scan", { method: "POST", form, cookie });
const value = (page, name) => new RegExp(`name="${name}" value="([^"]*)"`).exec(page)?.[1];

// ---- The category --------------------------------------------------------------

test("the Film category: the Screen group plus a director; three more screen genres", async () => {
  const env = makeEnv();
  const db = env.DB;
  assert.equal(await db.prepare("SELECT name FROM categories WHERE id = 'film'").first("name"), "Film");
  assert.equal(await db.prepare("SELECT group_id FROM category_groups WHERE category_id = 'film'").first("group_id"), "screen");
  const { results } = await db
    .prepare("SELECT attribute_id, required, searchable FROM category_attribute_settings WHERE category_id = 'film' ORDER BY attribute_id")
    .all();
  assert.deepEqual(results.map((r) => [r.attribute_id, r.required, r.searchable]), [
    ["film.director", 0, 1],
    ["screen.genres", 0, 1],
    ["screen.year", 0, 1],
  ]);
  const { results: genres } = await db.prepare("SELECT label FROM choice_values WHERE attribute_id = 'screen.genres' ORDER BY position").all();
  assert.deepEqual(genres.slice(-3).map((g) => g.label), ["Horror", "Family", "War"]);

  // Running it again (or after Film was made in Admin) is harmless.
  db.sqlite.exec(readFileSync(new URL("../migrations/0015_film_category.sql", import.meta.url), "utf8"));
  assert.equal(await db.prepare("SELECT count(*) AS n FROM choice_values WHERE attribute_id = 'screen.genres'").first("n"), 15);
});

test("Film is on the categories page, its form has year, genres and director, and films show in Best of", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  assert.match(await (await call(env, "/categories", { cookie })).text(), /href="\/categories\/film"/);
  const form = await (await call(env, "/items/new/film", { cookie })).text();
  assert.match(form, /<h1>Add a film<\/h1>/);
  assert.match(form, /name="a:screen\.year"/);
  assert.match(form, /value="genres-horror"/);
  assert.match(form, /name="a:film\.director"/);

  const best = await (await call(env, "/best/2026")).text();
  const films = best.slice(best.indexOf("<h2>Films</h2>"), best.indexOf("</section>", best.indexOf("<h2>Films</h2>")));
  assert.match(films, /A Sample Film \(sample\)/);
});

// ---- Reading film pages --------------------------------------------------------------

test("Wikipedia's disambiguation is dropped from titles", () => {
  assert.equal(cleanTitle("Interstellar (film) - Wikipedia", "", "https://en.wikipedia.org/wiki/Interstellar_(film)"), "Interstellar");
  assert.equal(cleanTitle("Dune (2021 film) - Wikipedia", "", "https://en.wikipedia.org/wiki/x"), "Dune");
  assert.equal(cleanTitle("Wolf Hall (novel) - Wikipedia", "", "https://en.wikipedia.org/wiki/x"), "Wolf Hall");
  assert.equal(cleanTitle("Up (2009 American film) - Wikipedia", "", "https://en.wikipedia.org/wiki/x"), "Up");
  assert.equal(cleanTitle("The Thing (from Another World)", "", "https://x.example.com/a"), "The Thing (from Another World)");
});

test("Letterboxd: JSON-LD inside a CDATA comment, and the director from its card", () => {
  const f = facts(parseHtml(PAGES[BOXD].body), { url: BOXD });
  assert.deepEqual(f.types, ["Movie"]);
  assert.equal(f.name, "The Remains of the Day");
  assert.equal(f.director, "James Ivory");
  assert.equal(f.image, "https://posters.example.net/remains.jpg");

  const card = facts(parseHtml(html(`<meta property="og:type" content="video.movie"><meta name="twitter:label1" content="Directed by"><meta name="twitter:data1" content="Céline Sciamma">`)), { url: "https://x.example.com/" });
  assert.equal(card.director, "Céline Sciamma");
  const other = facts(parseHtml(html(`<meta name="twitter:label1" content="Written by"><meta name="twitter:data1" content="Someone">`)), { url: "https://x.example.com/" });
  assert.equal(other.director, "");
});

test("a streaming guide's film page fills in the Film form, German genres included", async () => {
  const env = filmEnv();
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: GUIDE })).text();
  assert.match(page, /<h1>Add a film<\/h1>/, "Film, not TV Series");
  assert.equal(value(page, "name"), "Interstellar");
  assert.equal(value(page, "a:screen.year"), "2014");
  assert.equal(value(page, "a:film.director"), "Christopher Nolan");
  for (const g of ["action", "drama", "science-fiction", "family"]) assert.match(page, new RegExp(`value="genres-${g}" checked`));
  assert.ok(value(page, "uploaded_image"), "the poster");
  assert.ok(!env.SCAN_FETCH.calls.some((u) => u.includes("tvmaze")), "a film page isn't looked up on TVmaze");
  assert.ok(!env.AI.calls.some((c) => c.input.messages), "the page said everything: no AI");
});

test("a Letterboxd page fills in the Film form", async () => {
  const env = filmEnv();
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: BOXD })).text();
  assert.match(page, /<h1>Add a film<\/h1>/);
  assert.equal(value(page, "name"), "The Remains of the Day");
  assert.equal(value(page, "a:film.director"), "James Ivory");
  assert.match(page, /value="genres-romance" checked/);
  assert.ok(value(page, "uploaded_image"));
});

test("a Letterboxd page that refuses: the name and year come from its address", async () => {
  assert.equal(letterboxdSlug("https://letterboxd.com/film/dune-2021/"), "dune-2021");
  assert.equal(letterboxdSlug("https://letterboxd.com/someone/list/films/"), null);
  assert.equal(letterboxdSlug("https://example.com/film/dune/"), null);
  assert.deepEqual(fromSlug("the-remains-of-the-day"), { name: "The Remains of the Day", year: "" });
  assert.deepEqual(fromSlug("dune-2021"), { name: "Dune", year: "2021" });
  assert.deepEqual(fromSlug("1917"), { name: "1917", year: "" }, "a film named after a year keeps its name");

  const env = filmEnv();
  const cookie = await login(env, "member1@example.com");
  // Wikipedia knows it: the 2021 film, not David Lynch's.
  let page = await (await scan(env, cookie, { url: "https://letterboxd.com/film/dune-2021/" })).text();
  assert.match(page, /<h1>Add a film<\/h1>/);
  assert.equal(value(page, "name"), "Dune");
  assert.equal(value(page, "a:screen.year"), "2021");
  assert.equal(value(page, "a:film.director"), "Denis Villeneuve");
  assert.ok(value(page, "uploaded_image"), "the poster from Wikipedia");
  assert.match(page, /with details from <a href="https:\/\/en\.wikipedia\.org\/"/);
  assert.doesNotMatch(page, /didn&#39;t let the site read/);

  // Wikipedia doesn't know it: the name and year from the link.
  page = await (await scan(env, cookie, { url: "https://letterboxd.com/film/no-such-film-2020/" })).text();
  assert.equal(value(page, "name"), "No Such Film");
  assert.equal(value(page, "a:screen.year"), "2020");
  assert.match(page, /Letterboxd didn&#39;t let the site read its page, and Wikipedia doesn&#39;t know this film, so only the name \(from the link\) is filled in\./);
});

test("Wikipedia: a film's search result and summary", () => {
  const pages = [
    { key: "Dune_(novel)", title: "Dune (novel)", description: "1965 novel by Frank Herbert" },
    { key: "Dune_(1984_film)", title: "Dune (1984 film)", description: "1984 film by David Lynch" },
    { key: "Dune_(2021_film)", title: "Dune (2021 film)", description: "Film by Denis Villeneuve" },
  ];
  assert.equal(pickFilm(pages, "Dune", "2021"), "Dune_(2021_film)", "the year rules out the 1984 film");
  assert.equal(pickFilm(pages, "Dune", ""), "Dune_(1984_film)");
  assert.equal(pickFilm([{ key: "Amélie", title: "Amélie", description: "2001 film by Jean-Pierre Jeunet" }], "Amelie"), "Amélie");
  assert.equal(pickFilm([{ key: "Dune_(franchise)", title: "Dune (franchise)", description: "Film series" }], "Dune"), null);

  assert.deepEqual(
    filmFacts({ type: "standard", title: "The Remains of the Day (film)", description: "1993 drama film directed by James Ivory", originalimage: { source: "https://u/p.jpg", width: 260, height: 400 }, thumbnail: { source: "https://u/t.jpg" } }),
    { name: "The Remains of the Day", year: "1993", director: "James Ivory", image: "https://u/p.jpg", imageFallback: "https://u/t.jpg", url: null },
  );
  const two = filmFacts({ type: "standard", title: "Everything Everywhere All at Once", description: "2022 film by Daniel Kwan and Daniel Scheinert" });
  assert.equal(two.director, "Daniel Kwan, Daniel Scheinert");
  // A huge original photo: the thumbnail instead.
  assert.equal(filmFacts({ type: "standard", title: "X", description: "2020 film", originalimage: { source: "https://u/big.jpg", width: 4000, height: 6000 }, thumbnail: { source: "https://u/t.jpg" } }).image, "https://u/t.jpg");
  assert.equal(filmFacts({ type: "disambiguation", title: "Dune", description: "Topics referred to by the same term" }), null);
});

test("a film's Wikipedia page: AI suggests Film and reads the year, director and genres", async () => {
  const env = filmEnv({ category: "film", year: "2014", director: "Christopher Nolan", genres: ["Science fiction", "Drama"] });
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: "https://en.wikipedia.example.org/wiki/Interstellar_(film)" })).text();
  assert.match(page, /<h1>Add a film<\/h1>/);
  assert.equal(value(page, "name"), "Interstellar");
  assert.equal(value(page, "a:film.director"), "Christopher Nolan");
  assert.equal(value(page, "a:screen.year"), "2014");
  assert.match(page, /check them especially: Year, Genres, Director\./);
  const asked = env.AI.calls.find((c) => c.input.messages);
  assert.match(asked.input.messages[0].content, /- director: for a film/);
  assert.ok(asked.input.response_format.json_schema.properties.director);
});

test("a film page needs AI only when the year, genres or director are missing", () => {
  const film = { id: "film", attributes: [] };
  const found = { nameFromData: true, year: "2014", genres: ["Drama"], director: "C" };
  assert.equal(needsAi(found, film), false);
  assert.equal(needsAi({ ...found, director: "" }, film), true);
});

test("an IMDb link TVmaze doesn't know opens the Film form, and says why it's blank", async () => {
  const env = filmEnv();
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: "https://www.imdb.com/title/tt0816692/" })).text();
  assert.match(page, /<h1>Add a film<\/h1>/, "no category given: Film is the likely one");
  assert.match(page, /TVmaze \(which knows only TV series\) doesn&#39;t know this one, so it&#39;s probably a film\./);
  assert.equal(value(page, "url"), "https://www.imdb.com/title/tt0816692/");
});
