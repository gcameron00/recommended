import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, call, login, fakeAI } from "./helpers.mjs";
import { fetchableUrl, parseHtml, facts, cleanTitle, fromGoogleMaps, matchChoices } from "../src/scan.js";
import { choiceRules } from "../src/scan-rules.js";

// ---- A fake web ------------------------------------------------------------------

// A small JPEG (JFIF header, image data) that passes the image checks.
const JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x09, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01,
  0xff, 0xda, 0x00, 0x04, 0x01, 0x02, 0x49, 0x4d, 0x47, 0xff, 0xd9,
]);

const html = (head, body = "") => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;

const PAGES = {
  // A restaurant's own website with schema.org details.
  "https://trattoria-uno.example.ch/": {
    body: html(
      `<title>Trattoria Uno | Italian food in Basel</title>
       <meta property="og:site_name" content="Trattoria Uno">
       <meta property="og:image" content="/img/front.jpg">
       <link rel="canonical" href="https://trattoria-uno.example.ch/">
       ${ld({
         "@context": "https://schema.org",
         "@graph": [
           { "@type": "WebSite", name: "Trattoria Uno website" },
           {
             "@type": "Restaurant",
             name: "Trattoria Uno &amp; Bar",
             url: "https://trattoria-uno.example.ch/",
             telephone: "+41 61 123 45 67",
             servesCuisine: ["Italian", "Pizza", "Sicilian"],
             acceptsReservations: "True",
             address: { "@type": "PostalAddress", streetAddress: "Teststrasse 5", postalCode: "4051", addressLocality: "Basel", addressCountry: "CH" },
             geo: { "@type": "GeoCoordinates", latitude: 47.5546, longitude: 7.5886 },
             openingHoursSpecification: [
               { dayOfWeek: ["Tuesday", "Wednesday"], opens: "11:30:00", closes: "22:00:00" },
               { dayOfWeek: "https://schema.org/Saturday", opens: "17:00", closes: "23:00" },
             ],
           },
         ],
       })}`,
    ),
  },
  "https://trattoria-uno.example.ch/img/front.jpg": { type: "image/jpeg", bytes: JPEG },
  // An IMDb-like series page.
  "https://www.imdb.example.com/title/tt123/": {
    body: html(
      `<title>Slow Shows (TV Series 2022– ) - IMDb</title>
       <meta property="og:title" content="Slow Shows (TV Series 2022– ) ⭐ 8.2 | Crime, Drama">
       <meta property="og:type" content="video.tv_show">
       <meta property="og:site_name" content="IMDb">
       ${ld({ "@type": "TVSeries", name: "Slow Shows", genre: ["Crime", "Dramas", "Espionage"], datePublished: "2022-04-01", numberOfSeasons: 4 })}`,
    ),
  },
  // Only Open Graph, no type.
  "https://blog.example.org/post": {
    body: html(`<title>Something nice - My blog</title><meta property="og:site_name" content="My blog"><meta property="og:image" content="https://cdn.example.org/huge.jpg">`),
  },
  "https://cdn.example.org/huge.jpg": { type: "image/jpeg", bytes: new Uint8Array(5 * 1024 * 1024) },
  // A Google Maps short link: redirects to the place, whose page asks for
  // consent instead of showing details.
  "https://maps.app.goo.gl/abc": { status: 302, location: "https://www.google.com/maps/place/Bergbeiz+Laax/@46.8065,9.258,17z/data=!3m1!4b1!3d46.8065!4d9.258" },
  "https://www.google.com/maps/place/Bergbeiz+Laax/@46.8065,9.258,17z/data=!3m1!4b1!3d46.8065!4d9.258": {
    status: 302,
    location: "https://consent.google.com/m?continue=x",
  },
  "https://consent.google.com/m?continue=x": { body: html("<title>Before you continue</title>") },
  // Problems.
  "https://sneaky.example.net/": { status: 302, location: "http://169.254.169.254/latest/meta-data" },
  "https://loop.example.net/": { status: 302, location: "https://loop.example.net/" },
  "https://pdf.example.net/file": { type: "application/pdf", body: "%PDF" },
  "https://down.example.net/": { status: 503, body: "busy" },
};

function fakeWeb(pages = PAGES) {
  const calls = [];
  const web = async (url, init) => {
    calls.push({ url, init });
    const p = pages[url];
    if (!p) return new Response("not found", { status: 404, headers: { "Content-Type": "text/html" } });
    const headers = { "Content-Type": p.type ?? "text/html; charset=utf-8" };
    if (p.location) headers.Location = p.location;
    return new Response(p.bytes ?? p.body ?? null, { status: p.status ?? 200, headers });
  };
  web.calls = calls;
  return web;
}

function scanEnv() {
  const env = makeEnv();
  env.SCAN_FETCH = fakeWeb();
  return env;
}

const scan = (env, cookie, form) => call(env, "/items/scan", { method: "POST", form, cookie });
const value = (page, name) => new RegExp(`name="${name}" value="([^"]*)"`).exec(page)?.[1];

// ---- Pieces ---------------------------------------------------------------------

test("only public http(s) addresses on the usual ports can be fetched", () => {
  for (const ok of ["https://example.ch/x", "http://www.imdb.com/title/tt1/", "https://8.8.8.8/"]) assert.ok(fetchableUrl(ok), ok);
  for (const bad of [
    "ftp://example.ch/", "javascript:alert(1)", "file:///etc/passwd", "https://localhost/", "http://127.0.0.1/",
    "http://10.0.0.5/", "http://192.168.1.1/", "http://169.254.169.254/", "http://172.16.0.1/", "https://intranet/",
    "https://printer.local/", "https://example.ch:8443/", "https://user:pw@example.ch/", "http://[::1]/", "http://2130706433/",
    "not a url", "",
  ]) {
    assert.equal(fetchableUrl(bad), null, bad);
  }
});

test("page titles lose the site's name and decorations", () => {
  assert.equal(cleanTitle("Trattoria Uno | Italian food in Basel", "Trattoria Uno", "https://trattoria-uno.ch/"), "Trattoria Uno");
  assert.equal(cleanTitle("Trattoria Uno | Our menu", "Trattoria Uno", "https://trattoria-uno.ch/menu"), "Our menu");
  assert.equal(cleanTitle("Slow Shows (TV Series 2022– ) - IMDb", "IMDb", "https://www.imdb.com/title/tt1/"), "Slow Shows");
  assert.equal(cleanTitle("Slow Shows (TV Series 2022– ) ⭐ 8.2 | Crime, Drama", "IMDb"), "Slow Shows");
  assert.equal(cleanTitle("Watch Dark | Netflix Official Site", "", "https://www.netflix.com/title/80100172"), "Watch Dark");
  assert.equal(cleanTitle("Café &amp; Bar"), "Café & Bar");
});

test("Google Maps links give a name, address or map point", () => {
  const g = fromGoogleMaps;
  assert.deepEqual(g("https://www.google.com/maps/place/Bergbeiz+Laax/@46.8,9.2,17z/data=!3d46.8065!4d9.258"), {
    name: "Bergbeiz Laax", address: "", point: { lat: 46.8065, lon: 9.258 },
  });
  assert.deepEqual(g("https://maps.google.ch/?q=47.5546,7.5886"), { name: null, address: "", point: { lat: 47.5546, lon: 7.5886 } });
  assert.deepEqual(g("https://www.google.com/maps/place/Bergbeiz,+Via+Principala+1,+7032+Laax/data=!4m2"), {
    name: "Bergbeiz", address: "Via Principala 1, 7032 Laax", point: null,
  });
  assert.deepEqual(g("https://www.google.com/maps/search/?api=1&query=Bergbeiz%2C%20Via%20Principala%201%2C%207032%20Laax"), {
    name: "Bergbeiz", address: "Via Principala 1, 7032 Laax", point: null,
  });
  assert.deepEqual(g("https://www.google.ch/search?q=Bergbeiz,+Via+Principala+1,+7032+Laax&kgmid=/g/11x"), {
    name: "Bergbeiz", address: "Via Principala 1, 7032 Laax", point: null,
  });
  assert.equal(g("https://www.google.com/maps/?cid=123")?.name ?? null, null);
  assert.equal(g("https://www.google.com/webhp"), null);
  assert.equal(g("https://example.com/maps/place/X/@1,2"), null);
  // Broken percent-encoding, such as a link that was cut off.
  assert.equal(g("https://www.google.com/maps/place/%8A/@46.8,9.2,17z"), null);
  assert.equal(facts(null, { url: "https://www.google.com/maps/place/Caf%C3" }).point, null);
});

test("pick-list values match ignoring case, accents and plurals", () => {
  const choices = [{ id: "g-drama", label: "Drama" }, { id: "g-crime", label: "Crime" }, { id: "c-cafe", label: "Café" }];
  assert.deepEqual(matchChoices(["crime", "Dramas", "cafe", "Espionage", "espionage"], choices), {
    ids: ["g-crime", "g-drama", "c-cafe"],
    missing: ["Espionage"],
  });
  // Other names belong to a pick-list: "History" is "Historical" for screen
  // genres, but books have a History genre of their own.
  const tv = [{ id: "sf", label: "Science fiction" }, { id: "h", label: "Historical" }];
  assert.deepEqual(matchChoices(["Science-Fiction", "History"], tv, choiceRules("screen.genres").aliases).ids, ["sf", "h"]);
  assert.deepEqual(matchChoices(["Running"], [{ id: "on", label: "Ongoing" }], choiceRules("tv-series.status").aliases).ids, ["on"]);
  assert.deepEqual(matchChoices(["History"], tv).ids, [], "no other names without the pick-list's rules");
  const books = [{ id: "hist", label: "Historical" }, { id: "history", label: "History" }, { id: "crime", label: "Crime and thriller" }];
  const bookAliases = choiceRules("book.genres").aliases;
  assert.deepEqual(matchChoices(["History"], books, bookAliases).ids, ["history"]);
  assert.deepEqual(matchChoices(["Historical Fiction", "Mystery & Thriller", "Krimi"], books, bookAliases).ids, ["hist", "crime"]);
  assert.equal(choiceRules("book.genres").suggest, false);
  assert.equal(choiceRules("screen.genres").suggest, true);
});

test("JSON-LD inside @graph is found; broken JSON-LD is ignored", () => {
  const page = parseHtml(
    html(`<script type="application/ld+json">{ broken</script>${ld({ "@graph": [{ "@type": "TVSeries", name: "X", numberOfSeasons: "3" }] })}`),
  );
  const f = facts(page, { url: "https://example.com/" });
  assert.equal(f.name, "X");
  assert.equal(f.seasons, "3");
});

// ---- Scanning -------------------------------------------------------------------

test("a restaurant's website fills in the restaurant form", async () => {
  const env = scanEnv();
  const cookie = await login(env, "member1@example.com");
  const res = await scan(env, cookie, { url: "https://trattoria-uno.example.ch/" });
  assert.equal(res.status, 200);
  const page = await res.text();
  assert.match(page, /<h1>Add a restaurant<\/h1>/, "the category comes from the page");
  assert.match(page, /Filled in from trattoria-uno\.example\.ch: Name, Location, Website, Phone, Opening hours, Cuisine, Booking advised, Image\./);
  assert.match(page, /Check everything before adding it<\/strong>, including that it's the right kind of thing/);
  assert.equal(value(page, "name"), "Trattoria Uno &amp; Bar");
  assert.equal(value(page, "url"), "https://trattoria-uno.example.ch/");
  assert.equal(value(page, "a:place.location"), "Teststrasse 5, 4051 Basel, CH");
  assert.equal(value(page, "a:place.location:lat"), "47.5546");
  assert.equal(value(page, "a:place.location:lon"), "7.5886");
  assert.equal(value(page, "a:business.phone"), "+41 61 123 45 67");
  assert.equal(value(page, "a:business.opening_hours"), "Tue, Wed 11:30–22:00; Sat 17:00–23:00");
  assert.match(page, /value="cuisine-italian" checked/);
  assert.match(page, /value="cuisine-pizza" checked/);
  assert.equal(value(page, "suggest:restaurant.cuisine"), "Sicilian", "a missing value is offered as a suggestion");
  assert.match(page, /<option value="1" selected>Yes<\/option>/);

  // The page's image was checked and stored like an upload, for this form.
  const imageId = value(page, "uploaded_image");
  const image = await env.DB.prepare("SELECT * FROM images WHERE id = ?").bind(imageId).first();
  assert.equal(image.uploaded_by, "seed-member-1");
  assert.equal(image.status, "approved");
  assert.equal(env.AI.calls.length, 1, "the automatic check ran");
  assert.match(page, /Don&#39;t use this image/);

  // Nothing is saved until the member adds it.
  assert.equal(await env.DB.prepare("SELECT count(*) AS n FROM items WHERE name LIKE 'Trattoria Uno%'").first("n"), 0);

  // Submitting the filled-in form adds it, with the image.
  const add = await call(env, "/items/new/restaurant", {
    method: "POST",
    form: [
      ["name", "Trattoria Uno & Bar"], ["url", "https://trattoria-uno.example.ch/"],
      ["a:place.location", "Teststrasse 5, 4051 Basel"], ["a:place.location:lat", "47.5546"], ["a:place.location:lon", "7.5886"],
      ["a:restaurant.cuisine", "cuisine-italian"], ["uploaded_image", imageId],
    ],
    cookie,
  });
  assert.equal(add.status, 303);
  const id = add.headers.get("Location").split("/").pop().split("?")[0];
  assert.equal(await env.DB.prepare("SELECT image_id FROM items WHERE id = ?").bind(id).first("image_id"), imageId);
});

test("declining the page's image removes it", async () => {
  const env = scanEnv();
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: "https://trattoria-uno.example.ch/" })).text();
  const imageId = value(page, "uploaded_image");
  const add = await call(env, "/items/new/restaurant", {
    method: "POST",
    form: [["name", "Trattoria Uno"], ["a:place.location", "Teststrasse 5, 4051 Basel"], ["uploaded_image", imageId], ["drop_uploaded_image", "1"]],
    cookie,
  });
  assert.equal(add.status, 303);
  const id = add.headers.get("Location").split("/").pop();
  assert.equal(await env.DB.prepare("SELECT image_id FROM items WHERE id = ?").bind(id).first("image_id"), null);
  assert.equal(await env.DB.prepare("SELECT status FROM images WHERE id = ?").bind(imageId).first("status"), "removed");
});

test("someone else's image can't be carried into a form", async () => {
  const env = scanEnv();
  const sam = await login(env, "member1@example.com");
  const imageId = value(await (await scan(env, sam, { url: "https://trattoria-uno.example.ch/" })).text(), "uploaded_image");
  const robin = await login(env, "member2@example.com");
  const add = await call(env, "/items/new/restaurant", {
    method: "POST",
    form: [["name", "Somewhere"], ["a:place.location", "Teststrasse 5, 4051 Basel"], ["uploaded_image", imageId]],
    cookie: robin,
  });
  const id = add.headers.get("Location").split("/").pop();
  assert.equal(await env.DB.prepare("SELECT image_id FROM items WHERE id = ?").bind(id).first("image_id"), null);
});

test("an IMDb-style page fills in the TV series form", async () => {
  const env = scanEnv();
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: "https://www.imdb.example.com/title/tt123/" })).text();
  assert.match(page, /<h1>Add a tv series<\/h1>/);
  assert.equal(value(page, "name"), "Slow Shows");
  assert.equal(value(page, "a:screen.year"), "2022");
  assert.equal(value(page, "a:tv-series.seasons"), "4");
  assert.match(page, /value="genres-crime" checked/);
  assert.match(page, /value="genres-drama" checked/);
  assert.equal(value(page, "suggest:screen.genres"), "Espionage");
  assert.equal(value(page, "uploaded_image"), undefined, "no image on the page");
});

test("a Google Maps link gives the name, pin and address even when the page can't be read", async () => {
  const env = scanEnv();
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: "https://maps.app.goo.gl/abc" })).text();
  assert.match(page, /<h1>Add a restaurant<\/h1>/, "the only category with a location");
  assert.equal(value(page, "name"), "Bergbeiz Laax");
  assert.equal(value(page, "url"), "https://maps.app.goo.gl/abc", "the member's link is kept");
  assert.equal(value(page, "a:place.location:lat"), "46.8065");
  assert.equal(value(page, "a:place.location"), "Via Principala 1, 7032 Laax, Switzerland", "address from the map point");
});

test("a page that doesn't say what it is asks for the category, then fills in", async () => {
  const env = scanEnv();
  const cookie = await login(env, "member1@example.com");
  const res = await scan(env, cookie, { url: "https://blog.example.org/post" });
  const page = await res.text();
  assert.match(page, /Found <strong>Something nice<\/strong>\. What kind of thing is it\?/);
  assert.match(page, /name="category" value="tv-series"/);

  const filled = await (await scan(env, cookie, { url: "https://blog.example.org/post", category: "tv-series" })).text();
  assert.match(filled, /<h1>Add a tv series<\/h1>/);
  assert.equal(value(filled, "name"), "Something nice");
  assert.doesNotMatch(filled, /including that it's the right kind/, "the member chose the category");
  assert.match(filled, /The page&#39;s image couldn&#39;t be used/, "too large");
  assert.equal(await env.DB.prepare("SELECT count(*) AS n FROM images").first("n"), 0);
});

test("pages that can't be read still give a form to fill in", async () => {
  const env = scanEnv();
  const cookie = await login(env, "member1@example.com");
  const cases = [
    ["https://sneaky.example.net/", /redirects somewhere the site can&#39;t follow/],
    ["https://loop.example.net/", /redirects too many times/],
    ["https://pdf.example.net/file", /isn&#39;t a web page/],
    ["https://down.example.net/", /answered with an error \(503\)/],
  ];
  for (const [url, message] of cases) {
    const page = await (await scan(env, cookie, { url, category: "restaurant" })).text();
    assert.match(page, message, url);
    assert.match(page, /<h1>Add a restaurant<\/h1>/);
    assert.equal(value(page, "url"), url);
  }
  assert.ok(!env.SCAN_FETCH.calls.some((c) => c.url.includes("169.254")), "the private address was never fetched");
  assert.ok(env.SCAN_FETCH.calls.every((c) => c.init.redirect === "manual"));
});

test("bad links are refused before anything is fetched", async () => {
  const env = scanEnv();
  const cookie = await login(env, "member1@example.com");
  const res = await scan(env, cookie, { url: "http://localhost:8787/admin" });
  assert.equal(res.status, 400);
  assert.match(await res.text(), /Enter a web address starting with https:\/\//);
  const onForm = await scan(env, cookie, { url: "nope", category: "tv-series" });
  assert.equal(onForm.status, 400);
  assert.match(await onForm.text(), /<h1>Add a tv series<\/h1>[\s\S]*Enter a web address/);
  assert.equal(env.SCAN_FETCH.calls.length, 0);
  assert.equal((await scan(env, cookie, { url: "https://www.imdb.example.com/title/tt123/", category: "nope" })).status, 404);
});

test("scanning is for members, and the add pages offer it", async () => {
  const env = scanEnv();
  assert.equal((await call(env, "/items/scan", { method: "POST", form: { url: "https://trattoria-uno.example.ch/" } })).headers.get("Location"), "/login");
  assert.equal(env.SCAN_FETCH.calls.length, 0);
  const cookie = await login(env, "member1@example.com");
  assert.match(await (await call(env, "/items/new", { cookie })).text(), /Paste a link/);
  const form = await (await call(env, "/items/new/restaurant", { cookie })).text();
  assert.match(form, /Have a link\? Fill this in from it/);
  assert.match(form, /name="category" value="restaurant"/);
  assert.doesNotMatch(await (await call(env, "/items/seed-item-trattoria/edit", { cookie })).text(), /Fill this in from it/);
});

// ---- TV series via TVmaze ------------------------------------------------------

const SHOW = {
  id: 42,
  name: "Slow Shows",
  premiered: "2022-04-01",
  status: "Running",
  genres: ["Drama", "Science-Fiction", "Espionage"],
  image: { medium: "https://static.tvmaze.example.com/m.jpg", original: "https://static.tvmaze.example.com/o.jpg" },
  externals: { imdb: "tt5875444" },
  _embedded: {
    seasons: [
      { number: 1, premiereDate: "2022-04-01" },
      { number: 2, premiereDate: "2022-12-02" },
      { number: 3, premiereDate: "2023-11-29" },
      { number: 9, premiereDate: "2099-01-01" },
      { number: 10, premiereDate: null },
    ],
  },
};

function tvWeb(extra = {}) {
  const json = (body) => ({ type: "application/json", body: JSON.stringify(body) });
  return fakeWeb({
    ...PAGES,
    // IMDb refuses automatic requests.
    "https://www.imdb.com/title/tt5875444/": { status: 403, body: "denied" },
    "https://www.imdb.com/title/tt0111161/": { status: 403, body: "denied" },
    "https://api.tvmaze.com/lookup/shows?imdb=tt5875444": { status: 301, location: "https://api.tvmaze.com/shows/42" },
    "https://api.tvmaze.com/lookup/shows?imdb=tt0111161": { status: 404, body: "" },
    "https://api.tvmaze.com/shows/42": json({ ...SHOW, _embedded: undefined }),
    "https://api.tvmaze.com/shows/42?embed=seasons": json(SHOW),
    "https://api.tvmaze.com/search/shows?q=Slow%20Shows": json([{ score: 1, show: { id: 7, name: "Slow Shows Revisited" } }, { score: 0.9, show: { id: 42, name: "Slow Shows", premiered: "2022-04-01" } }]),
    "https://api.tvmaze.com/search/shows?q=Nothing%20Like%20It": json([{ score: 0.5, show: { id: 9, name: "Nothing Like This" } }]),
    "https://static.tvmaze.example.com/o.jpg": { status: 404, body: "" },
    "https://static.tvmaze.example.com/m.jpg": { type: "image/jpeg", bytes: JPEG },
    // A streaming guide page: a series, with some details missing.
    "https://www.justwatch.example.com/ch/serie/slow-shows": {
      body: html(`<meta property="og:title" content="Slow Shows - watch streaming online"><meta property="og:site_name" content="JustWatch">
        ${ld({ "@type": "TVSeries", name: "Slow Shows", genre: ["Crime"] })}`, '<a href="https://www.imdb.com/title/tt5875444/">IMDb</a>'),
    },
    "https://guide.example.com/nothing": { body: html(`${ld({ "@type": "TVSeries", name: "Nothing Like It", datePublished: "2020" })}`) },
    ...extra,
  });
}

test("an IMDb link is filled in from TVmaze", async () => {
  const env = makeEnv();
  env.SCAN_FETCH = tvWeb();
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: "https://m.imdb.com/title/tt5875444/?ref_=x" })).text();
  assert.match(page, /<h1>Add a tv series<\/h1>/);
  assert.match(page, /with details from <a href="https:\/\/www.tvmaze.com\/" rel="noopener">TVmaze<\/a>/);
  assert.equal(value(page, "name"), "Slow Shows");
  assert.equal(value(page, "url"), "https://www.imdb.com/title/tt5875444/", "a tidy IMDb link");
  assert.equal(value(page, "a:screen.year"), "2022");
  assert.equal(value(page, "a:tv-series.seasons"), "3", "seasons that have started");
  assert.match(page, /value="genres-drama" checked/);
  assert.match(page, /value="genres-science-fiction" checked/);
  assert.equal(value(page, "suggest:screen.genres"), "Espionage");
  assert.match(page, /<option value="status-ongoing" selected>Ongoing<\/option>/);
  assert.ok(value(page, "uploaded_image"), "the poster (the smaller one, as the large one failed)");
  assert.ok(!env.SCAN_FETCH.calls.some((c) => c.url.includes("imdb.com")), "IMDb itself isn't asked");
});

test("an IMDb link TVmaze doesn't know explains why nothing was found", async () => {
  const env = makeEnv();
  env.SCAN_FETCH = tvWeb();
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: "https://www.imdb.com/title/tt0111161/", category: "tv-series" })).text();
  assert.match(page, /IMDb doesn&#39;t let other sites read its pages, and TVmaze \(which knows only TV series\) doesn&#39;t know this one, so it&#39;s probably a film\./);
  assert.equal(value(page, "url"), "https://www.imdb.com/title/tt0111161/");
});

test("a streaming guide's gaps are filled from TVmaze, by the IMDb link on the page", async () => {
  const env = makeEnv();
  env.SCAN_FETCH = tvWeb();
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: "https://www.justwatch.example.com/ch/serie/slow-shows" })).text();
  assert.equal(value(page, "name"), "Slow Shows");
  assert.match(page, /value="genres-crime" checked/, "the page's own genre is kept");
  assert.doesNotMatch(page, /value="genres-drama" checked/, "TVmaze only fills blanks");
  assert.equal(value(page, "a:screen.year"), "2022");
  assert.equal(value(page, "a:tv-series.seasons"), "3");
  assert.match(page, /TVmaze<\/a>/);
});

test("without an IMDb id, TVmaze is searched by exact name (and year)", async () => {
  const env = makeEnv();
  env.SCAN_FETCH = tvWeb({
    "https://www.justwatch.example.com/ch/serie/slow-shows": { body: html(ld({ "@type": "TVSeries", name: "Slow Shows" })) },
  });
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: "https://www.justwatch.example.com/ch/serie/slow-shows" })).text();
  assert.equal(value(page, "a:tv-series.seasons"), "3", "matched Slow Shows, not Slow Shows Revisited");

  const none = await (await scan(env, cookie, { url: "https://guide.example.com/nothing" })).text();
  assert.equal(value(none, "name"), "Nothing Like It");
  assert.equal(value(none, "a:tv-series.seasons"), "", "a near-miss name isn't used");
  assert.doesNotMatch(none, /TVmaze<\/a>/);
});

test("a Google Maps search link gives the name, address and pin", async () => {
  const env = makeEnv();
  env.SCAN_FETCH = fakeWeb({
    "https://share.google/xyz": { status: 302, location: "https://www.google.com/search?q=Bergbeiz,+Via+Principala+1,+7032+Laax&kgmid=/g/11x" },
    "https://www.google.com/search?q=Bergbeiz,+Via+Principala+1,+7032+Laax&kgmid=/g/11x": { status: 302, location: "https://consent.google.com/m?continue=x" },
    "https://consent.google.com/m?continue=x": { body: html("<title>Before you continue</title>") },
  });
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: "https://share.google/xyz" })).text();
  assert.match(page, /<h1>Add a restaurant<\/h1>/);
  assert.equal(value(page, "name"), "Bergbeiz");
  assert.equal(value(page, "a:place.location"), "Via Principala 1, 7032 Laax");
  assert.equal(value(page, "a:place.location:lat"), "46.8065", "pin from OpenStreetMap");
});

test("JustWatch in German: the IMDb id in its page data, the original title, German genres", async () => {
  const env = makeEnv();
  env.SCAN_FETCH = tvWeb({
    "https://www.justwatch.example.com/ch/Serie/Slow-Shows": {
      body: html(
        ld({ "@type": "TVSeries", name: "Slow Shows – Ein Fall für Jackson", alternateName: "Slow Shows", dateCreated: "2022-04-01", genre: ["Krimi", "Mystery & Thriller"] }),
        '<script>window.__DATA__={"ExternalIds":{"imdbId":"tt5875444"}}</script>',
      ),
    },
  });
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: "https://www.justwatch.example.com/ch/Serie/Slow-Shows" })).text();
  assert.equal(value(page, "name"), "Slow Shows", "the original title");
  assert.equal(value(page, "a:screen.year"), "2022");
  assert.equal(value(page, "a:tv-series.seasons"), "3");
  assert.match(page, /<option value="status-ongoing" selected>/);
  assert.match(page, /value="genres-crime" checked/, "Krimi");
  assert.match(page, /value="genres-thriller" checked/, "Mystery & Thriller split");
  assert.equal(value(page, "suggest:screen.genres"), "Mystery");
  assert.ok(env.SCAN_FETCH.calls.some((c) => c.url === "https://api.tvmaze.com/lookup/shows?imdb=tt5875444"), "by IMDb id, not by name");
});

test("a short link that leads to IMDb is looked up on TVmaze", async () => {
  const env = makeEnv();
  env.SCAN_FETCH = tvWeb({ "https://imdb.example.net/abc": { status: 301, location: "https://www.imdb.com/title/tt5875444/" } });
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: "https://imdb.example.net/abc" })).text();
  assert.match(page, /<h1>Add a tv series<\/h1>/);
  assert.equal(value(page, "name"), "Slow Shows");
  assert.equal(value(page, "url"), "https://www.imdb.com/title/tt5875444/");
  assert.equal(value(page, "a:tv-series.seasons"), "3");
});

test("the Google Maps link from the Preview: name, address and pin", () => {
  const link =
    "https://www.google.com/maps/place/Alchemist,+Schiffl%C3%A4nde+1,+4051+Basel/@47.5596323,7.5881743,17z/data=!4m6!3m5!1s0x4791b95984d10837:0x4b1cb8eb5abee92a!8m2!3d47.5596323!4d7.5881743!16s%2Fg%2F11pc5tv8wm?g_ep=Eg1tbF8yMDI2MTIwMV8wIJvbDyoASAJQAg%3D%3D";
  assert.deepEqual(fromGoogleMaps(link), { name: "Alchemist", address: "Schifflände 1, 4051 Basel", point: { lat: 47.559632, lon: 7.588174 } });
});

// ---- The AI step ---------------------------------------------------------------

// A hotel's restaurant page like Les Trois Rois: no structured data, a
// title that's only part of the name, the details only in the text.
const BRASSERIE = {
  "https://hotel.example.ch/en/restaurants/brasserie/": {
    body: html(
      `<title>Brasserie | Grand Hotel Teststrasse</title><meta property="og:site_name" content="Grand Hotel Teststrasse">`,
      `<header><img src="/media/logo.svg" alt="Logo"></header>
       <main><h1>Brasserie Teststrasse</h1>
       <img src="/media/brasserie.jpg" width="1200" height="800" alt="Dining room">
       <p>Classic Swiss and French cuisine by the Rhine, with vegetarian dishes every day.</p>
       <p>Opening hours: Monday to Sunday, 12:00–14:00 and 18:30–22:00.</p>
       <p>Reservations: T +41 61 000 00 00</p>
       <p>Teststrasse 5, 4051 Basel</p></main>`,
    ),
  },
  "https://hotel.example.ch/media/brasserie.jpg": { type: "image/jpeg", bytes: JPEG },
};

const BRASSERIE_ANSWER = {
  category: "restaurant",
  name: "Brasserie Teststrasse",
  address: "Teststrasse 5, 4051 Basel",
  phone: "+41 61 000 00 00",
  opening_hours: "Mon–Sun 12:00–14:00, 18:30–22:00",
  cuisine: ["Swiss", "French"],
  dietary: ["Vegetarian"],
  booking_advised: "unknown",
};

function aiEnv(ai) {
  const env = makeEnv({ ai: fakeAI(ai) });
  env.SCAN_FETCH = fakeWeb({ ...PAGES, ...BRASSERIE });
  return env;
}

test("a page without structured data is read by AI: category, full name, address, hours, cuisine", async () => {
  const env = aiEnv({ extract: BRASSERIE_ANSWER });
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: "https://hotel.example.ch/en/restaurants/brasserie/" })).text();
  assert.match(page, /<h1>Add a restaurant<\/h1>/, "AI suggested the category");
  assert.equal(value(page, "name"), "Brasserie Teststrasse", "the fuller name replaces the title's");
  assert.equal(value(page, "a:place.location"), "Teststrasse 5, 4051 Basel");
  assert.equal(value(page, "a:place.location:lat"), "47.5546", "the address was found on the map");
  assert.equal(value(page, "a:business.phone"), "+41 61 000 00 00");
  assert.equal(value(page, "a:business.opening_hours"), "Mon–Sun 12:00–14:00, 18:30–22:00");
  assert.match(page, /value="cuisine-swiss" checked/);
  assert.match(page, /value="cuisine-french" checked/);
  assert.match(page, /value="dietary-vegetarian" checked/);
  assert.ok(value(page, "uploaded_image"), "the image comes from the page's <img>, not its logo");
  assert.match(page, /AI read these from the page's text, so check them especially: Name, Location, Phone, Opening hours, Cuisine, Dietary options\./);

  // The model was given the page's text and the site's categories.
  const call = env.AI.calls.find((c) => c.input.messages);
  assert.match(call.input.messages[1].content, /Opening hours: Monday to Sunday/);
  assert.match(call.input.messages[0].content, /- restaurant: /);
  assert.deepEqual(call.input.response_format.json_schema.properties.category.enum.slice(-1), ["none"]);
});

test("if AI fails, the scan carries on with what the page gave", async () => {
  const env = aiEnv({ extractFail: true });
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: "https://hotel.example.ch/en/restaurants/brasserie/" })).text();
  assert.match(page, /Found <strong>Brasserie<\/strong>\. What kind of thing is it\?/);
  const filled = await (await scan(env, cookie, { url: "https://hotel.example.ch/en/restaurants/brasserie/", category: "restaurant" })).text();
  assert.equal(value(filled, "name"), "Brasserie");
  assert.doesNotMatch(filled, /AI read these/);
});

test("AI never overrides the page's own details, and only runs when there are gaps", async () => {
  const env = aiEnv({ extract: { ...BRASSERIE_ANSWER, name: "Something else", phone: "+41 00" } });
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: "https://trattoria-uno.example.ch/" })).text();
  assert.equal(value(page, "name"), "Trattoria Uno &amp; Bar");
  assert.equal(value(page, "a:business.phone"), "+41 61 123 45 67");
  assert.ok(!env.AI.calls.some((c) => c.input.messages), "the page's own data was enough");
});

test("AI's answer is checked: unknown categories, bad years and links are dropped", async () => {
  const { ask } = await import("../src/ai-fill.js");
  const env = { AI: fakeAI({ extract: { category: "spaceship", year: "1066", seasons: "-2", website: "javascript:alert(1)", genres: ["Drama"] } }) };
  const answer = await ask(env, { url: "https://x.example.ch/", title: "X", text: "Some text", categories: [] });
  assert.equal(answer.category, null);
  assert.equal(answer.year, "");
  assert.equal(answer.seasons, "");
  assert.equal(answer.website, "");
  assert.deepEqual(answer.genres, ["Drama"]);
});
