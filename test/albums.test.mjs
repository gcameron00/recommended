// The Album category (issue #43): the migration, album pages (Apple Music's
// schema.org MusicAlbum, Spotify's Open Graph music.album), edition words
// in names, EPs, the AI step and the duplicate check by artist. No network:
// pages are faked, shaped like the live pages (checked 18 Dec 2026).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeEnv, call, login, fakeAI } from "./helpers.mjs";
import { parseHtml, facts, albumName, releaseKind } from "../src/scan.js";
import { findSimilar } from "../src/duplicates.js";

const JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x09, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01,
  0xff, 0xda, 0x00, 0x04, 0x01, 0x02, 0x49, 0x4d, 0x47, 0xff, 0xd9,
]);
const html = (head, body = "") => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;

// Apple Music (Swiss, in German): MusicAlbum with byArtist and genres.
const APPLE = "https://music.apple.example.com/ch/album/rumours/594061854";
const appleHead = (name, ogDescription, genre) => `<title>&lrm;${name} – Album von Fleetwood Mac – Apple Music</title>
  <meta property="og:title" content="„${name}“ von Fleetwood Mac bei Apple Music">
  <meta property="og:description" content="${ogDescription}">
  <meta property="og:type" content="music.album">
  <meta property="og:image" content="https://is1.example.net/rumours/1200x630wp-60.jpg">
  <meta property="music:release_date" content="1977-02-04T00:00:00.000Z">
  ${ld({ "@type": "MusicAlbum", name, byArtist: [{ "@type": "MusicGroup", name: "Fleetwood Mac" }], datePublished: "1977-02-04", genre })}`;

// Spotify: MusicAlbum without the artist; the artist is in og:description.
const SPOTIFY = "https://open.spotify.example.com/album/0ETFjACtuP2ADo6LFhL6HN";
const spotifyHead = (name, kind = "Album", artist = "The Beatles") => `<title>Listen to ${name} - ${kind} by ${artist} | Spotify</title>
  <meta property="og:title" content="Listen to ${name} - ${kind} by ${artist} | Spotify">
  <meta property="og:description" content="${artist} · ${kind} · 1969 · 17 songs">
  <meta property="og:type" content="music.album">
  <meta property="og:image" content="https://i.scdn.example.net/abbey.jpg">
  <meta property="music:release_date" content="1969-09-26">
  ${ld({ "@type": "MusicAlbum", name, datePublished: "1969-09-26", description: `Listen to ${name} on Spotify. ${artist} · ${kind} · 1969 · 17 songs.` })}`;

const SPOTIFY_EP = "https://open.spotify.example.com/album/ep";
const APPLE_EP = "https://music.apple.example.com/gb/album/ep/1";

const PAGES = {
  [APPLE]: { body: html(appleHead("Rumours", "Album · 1977 · 11 Titel", ["Rock", "Musik", "Arena-Rock", "Pop", "Pop/Rock", "Soft Rock"])) },
  "https://is1.example.net/rumours/1200x630wp-60.jpg": { type: "image/jpeg", bytes: JPEG },
  [SPOTIFY]: { body: html(spotifyHead("Abbey Road (Remastered 2009)"), `<p>${"Come Together Something Maxwell's Silver Hammer Oh! Darling ".repeat(3)}</p>`) },
  "https://i.scdn.example.net/abbey.jpg": { type: "image/jpeg", bytes: JPEG },
  [SPOTIFY_EP]: { body: html(spotifyHead("Blue Weekend Sessions", "EP", "Wolf Alice"), `<p>${"Live session recordings from the studio. ".repeat(4)}</p>`) },
  [APPLE_EP]: {
    body: html(`<title>Hounds of Love - EP - EP by Someone - Apple Music</title>
      <meta property="og:type" content="music.album"><meta property="og:description" content="EP · 2019 · 4 Songs">
      ${ld({ "@type": "MusicAlbum", name: "Hounds of Love - EP", byArtist: { "@type": "MusicGroup", name: "Someone" }, datePublished: "2019-05-01" })}`),
  },
};

function fakeWeb(pages = PAGES) {
  const calls = [];
  const web = async (url) => {
    calls.push(url);
    const p = pages[url];
    if (!p) return new Response("not found", { status: 404, headers: { "Content-Type": "text/html" } });
    return new Response(p.bytes ?? p.body ?? null, { status: p.status ?? 200, headers: { "Content-Type": p.type ?? "text/html; charset=utf-8" } });
  };
  web.calls = calls;
  return web;
}

function albumEnv(extract = {}) {
  const env = makeEnv({ ai: fakeAI({ extract }) });
  env.SCAN_FETCH = fakeWeb();
  return env;
}

const scan = (env, cookie, form) => call(env, "/items/scan", { method: "POST", form, cookie });
const value = (page, name) => new RegExp(`name="${name}" value="([^"]*)"`).exec(page)?.[1];

// ---- The category --------------------------------------------------------------

test("the Album category: artist (required), year and 16 genres", async () => {
  const env = makeEnv();
  const db = env.DB;
  assert.equal(await db.prepare("SELECT name FROM categories WHERE id = 'album'").first("name"), "Album");
  const { results } = await db
    .prepare("SELECT attribute_id, required, searchable FROM category_attribute_settings WHERE category_id = 'album' ORDER BY attribute_id")
    .all();
  assert.deepEqual(results.map((r) => [r.attribute_id, r.required, r.searchable]), [
    ["album.artist", 1, 1],
    ["album.genres", 0, 1],
    ["album.year", 0, 1],
  ]);
  const { results: genres } = await db.prepare("SELECT label FROM choice_values WHERE attribute_id = 'album.genres' ORDER BY position").all();
  assert.equal(genres.length, 16);
  assert.deepEqual([genres[0].label, genres[7].label, genres[15].label], ["Rock", "Soul and R&B", "Soundtrack"]);

  // Running it again (or after Album was made in Admin) is harmless.
  db.sqlite.exec(readFileSync(new URL("../migrations/0016_album_category.sql", import.meta.url), "utf8"));
  assert.equal(await db.prepare("SELECT count(*) AS n FROM choice_values WHERE attribute_id = 'album.genres'").first("n"), 16);
});

test("Album is on the categories page, its form asks for the artist, and albums show in Best of", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  assert.match(await (await call(env, "/categories", { cookie })).text(), /href="\/categories\/album"/);
  const form = await (await call(env, "/items/new/album", { cookie })).text();
  assert.match(form, /<h1>Add an album<\/h1>/);
  assert.match(form, /name="a:album\.artist"[^>]*data-similar-author/);
  assert.match(form, /value="album-genres-soul-rnb"/);

  const best = await (await call(env, "/best/2026")).text();
  const start = best.indexOf("<h2>Albums</h2>");
  assert.match(best.slice(start, best.indexOf("</section>", start)), /A Sample Album \(sample\)/);
});

// ---- Reading album pages ---------------------------------------------------------

test("edition words are dropped from album names; live albums and versions stay", () => {
  assert.equal(albumName("Abbey Road (Remastered 2009)"), "Abbey Road");
  assert.equal(albumName("Abbey Road (Remastered)"), "Abbey Road");
  assert.equal(albumName("Rumours (Super Deluxe)"), "Rumours");
  assert.equal(albumName("Blue (2011 Remaster)"), "Blue");
  assert.equal(albumName("Pet Sounds [50th Anniversary Edition]"), "Pet Sounds");
  assert.equal(albumName("Revolver (Special Edition) (Remastered)"), "Revolver");
  assert.equal(albumName("Let It Be - Remastered 2021"), "Let It Be");
  assert.equal(albumName("Hounds of Love - EP"), "Hounds of Love");
  assert.equal(albumName("Abbey Road (2019 Mix)"), "Abbey Road");
  assert.equal(albumName("Live at Leeds (Live)"), "Live at Leeds (Live)");
  assert.equal(albumName("Red (Taylor's Version)"), "Red (Taylor's Version)");
  assert.equal(albumName("Sign o' the Times"), "Sign o' the Times");
});

test("EPs and singles are told apart from albums", () => {
  const meta = (d) => ({ "og:description": d });
  assert.equal(releaseKind({}, meta("Album · 1977 · 11 Songs"), "", "Rumours"), "");
  assert.equal(releaseKind({}, meta("EP · 2019 · 4 Songs"), "", "Hounds"), "EP");
  assert.equal(releaseKind({}, meta("Wolf Alice · EP · 2021 · 5 songs"), "", "Blue"), "EP");
  assert.equal(releaseKind({}, {}, "", "Hounds of Love - EP"), "EP");
  assert.equal(releaseKind({}, {}, "", "Song - Single"), "single");
  assert.equal(releaseKind({}, {}, "Listen to Song - Single by X | Spotify", "Song"), "single");
  assert.equal(releaseKind({ albumReleaseType: "https://schema.org/EPRelease" }, {}, "", "X"), "EP");
  assert.equal(releaseKind({}, meta("The EP Collective · Album · 2020 · 9 songs"), "", "X"), "", "a band named EP");
});

test("Apple Music: artist, year, genres (German sub-genres matched) and cover", async () => {
  const f = facts(parseHtml(PAGES[APPLE].body), { url: APPLE });
  assert.deepEqual(f.types, ["MusicAlbum"]);
  assert.equal(f.artist, "Fleetwood Mac");
  assert.equal(f.year, "1977");

  const env = albumEnv();
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: APPLE })).text();
  assert.match(page, /<h1>Add an album<\/h1>/);
  assert.equal(value(page, "name"), "Rumours");
  assert.equal(value(page, "a:album.artist"), "Fleetwood Mac");
  assert.equal(value(page, "a:album.year"), "1977");
  assert.match(page, /value="album-genres-rock" checked/);
  assert.match(page, /value="album-genres-pop" checked/);
  assert.doesNotMatch(page, /name="suggest:album\.genres" value="[^"]+"/, "no 'Musik' or 'Arena-Rock' suggestions");
  assert.ok(value(page, "uploaded_image"));
  assert.ok(!env.AI.calls.some((c) => c.input.messages), "the page said everything: no AI");
});

test("Spotify: the artist from its description, the remaster's name cleaned, genres from AI", async () => {
  const env = albumEnv({ category: "album", genres: ["Rock", "Pop"], year: "1969" });
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: SPOTIFY })).text();
  assert.match(page, /<h1>Add an album<\/h1>/);
  assert.equal(value(page, "name"), "Abbey Road");
  assert.equal(value(page, "a:album.artist"), "The Beatles");
  assert.equal(value(page, "a:album.year"), "1969");
  assert.match(page, /value="album-genres-rock" checked/);
  assert.match(page, /check them especially: Genres\./);
  const asked = env.AI.calls.find((c) => c.input.messages);
  assert.match(asked.input.messages[0].content, /- artist: for a music album/);
  assert.match(asked.input.messages[0].content, /mentions the original release year, give that/);
});

test("an EP isn't suggested as an album, and the form says why", async () => {
  const env = albumEnv({ category: "album" });
  const cookie = await login(env, "member1@example.com");
  let page = await (await scan(env, cookie, { url: SPOTIFY_EP })).text();
  assert.match(page, /<h1>Add something<\/h1>/, "the member chooses");
  assert.match(page, /It&#39;s an EP, not an album, so Album isn&#39;t suggested: only albums can be recommended\./);

  page = await (await scan(env, cookie, { url: APPLE_EP })).text();
  assert.match(page, /<h1>Add something<\/h1>/);
  assert.match(page, /Found <strong>Hounds of Love<\/strong>/);

  // The member can still choose Album: the form fills in and repeats why.
  page = await (await scan(env, cookie, { url: APPLE_EP, category: "album" })).text();
  assert.match(page, /<h1>Add an album<\/h1>/);
  assert.equal(value(page, "a:album.artist"), "Someone");
  assert.match(page, /It&#39;s an EP, not an album/);
});

// ---- Duplicates by artist ---------------------------------------------------------

test("the duplicate check compares the artist: the same album from two services, not another's Greatest Hits", async () => {
  const env = makeEnv();
  const add = async (id, name, artist, url) => {
    await env.DB.prepare("INSERT INTO items (id, category_id, name, url, created_by, created_at) VALUES (?, 'album', ?, ?, 'seed-admin', ?)")
      .bind(id, name, url, new Date().toISOString()).run();
    await env.DB.prepare("INSERT INTO item_values (item_id, attribute_id, value) VALUES (?, 'album.artist', ?)").bind(id, artist).run();
  };
  await add("a1", "Rumours", "Fleetwood Mac", "https://music.apple.com/ch/album/rumours/594061854");
  await add("a2", "Greatest Hits", "Queen", null);

  const same = await findSimilar(env, "album", { name: "Rumours", url: "https://open.spotify.com/album/1bt6q2SruMsBtcerNVtpZB", author: "Fleetwood Mac" });
  assert.deepEqual(same.map((s) => [s.id, s.reasons]), [["a1", ["same name", "same artist"]]]);
  assert.deepEqual(await findSimilar(env, "album", { name: "Greatest Hits", author: "ABBA" }), []);
  assert.equal((await findSimilar(env, "album", { name: "Greatest Hits", author: "" })).length, 1, "no artist given: the member is asked");

  // On the form: "Same artist".
  const cookie = await login(env, "member1@example.com");
  const res = await call(env, "/items/new/album", { method: "POST", cookie, form: { name: "Rumours", url: "", "a:album.artist": "Fleetwood Mac" } });
  assert.match(await res.text(), /Same name · Same artist/);
});
