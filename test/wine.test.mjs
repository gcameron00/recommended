// The Wine category (issue #44): the migration, shop pages (a schema.org
// Product that says it's wine through a property, a breadcrumb filter or
// the shop's category), German and French names, name tidying, the AI step,
// and Winery pages. No network: pages are faked, shaped like the live
// Mövenpick, Flaschenpost and Denner pages (checked 18 Dec 2026).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeEnv, call, login, fakeAI } from "./helpers.mjs";
import { parseHtml, facts } from "../src/scan.js";
import { wineName } from "../src/wine-name.js";
import { categoryIcon } from "../src/icons.js";

const JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x09, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01,
  0xff, 0xda, 0x00, 0x04, 0x01, 0x02, 0x49, 0x4d, 0x47, 0xff, 0xd9,
]);
const html = (head, body = "") => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;
const MENU = `<nav>Weine Rotweine Weissweine Roséweine Schaumweine Süssweine Länder Schweiz Italien Frankreich Spanien</nav>`;
const TEXT = `<p>${"Ein eleganter Wein mit Noten von Kirschen und Pflaumen, weichen Tanninen und langem Abgang. ".repeat(3)}</p>`;

// Mövenpick: the shop's Organization first, then the Product; the brand is
// the producer; the shop's category ("Rotweine") says it's red. No country.
const MOEVENPICK = "https://www.moevenpick-wein.example.com/de/2022-iconti-merlot-ticino-doc-riserva-tamborini.html";
// Flaschenpost: the type and country are in its breadcrumb links.
const FLASCHENPOST = "https://www.flaschenpost.example.ch/janu-montepulciano-dabruzzo-doc?_size=750&_vintage=2022";
// Denner (in French): properties give the type and country; the brand is
// Denner itself, so the producer comes from AI.
const DENNER = "https://www.denner.example.ch/fr/weinshop/braida-barbera-d-asti-bricco-uccellone-docg~p1107996";
// A shop page that says nothing about wine in its details.
const PLAIN = "https://shop.example.ch/barolo";
// A winery's own site.
const WINERY = "https://weingut.example.ch/";

const PAGES = {
  [MOEVENPICK]: {
    body: html(
      `<title>2022 Iconti Merlot Ticino DOC Riserva Tamborini | Mövenpick Wein Shop</title>
       <meta property="og:type" content="product"><meta property="og:site_name" content="Mövenpick Wein">
       <meta property="product:category" content="Rotweine"><meta property="product:brand" content="Tamborini">
       <meta property="og:image" content="https://img.example.net/iconti.jpg">
       ${ld({ "@type": "Organization", name: "Mövenpick Wein Schweiz AG" })}
       ${ld({ "@type": "Product", name: "2022 Iconti Merlot Ticino DOC Riserva Tamborini", brand: { "@type": "Brand", name: "Tamborini" } })}`,
      MENU + TEXT,
    ),
  },
  "https://img.example.net/iconti.jpg": { type: "image/jpeg", bytes: JPEG },
  [FLASCHENPOST]: {
    body: html(
      `<title>Janu' Montepulciano D'Abruzzo DOC | Flaschenpost</title><meta property="og:type" content="website">
       ${ld({ "@type": "Organization", name: "Flaschenpost" })}
       ${ld({ "@type": "Product", name: "Janu' Montepulciano D'Abruzzo DOC", brand: { "@type": "Brand", name: "Jasci & Marchesani" }, additionalProperty: [{ "@type": "PropertyValue", name: "Luca Maroni", value: "99" }] })}
       ${ld({
         "@type": "BreadcrumbList",
         itemListElement: [
           { "@type": "ListItem", position: 1, name: "Startseite", item: "https://www.flaschenpost.example.ch/" },
           { "@type": "ListItem", position: 2, name: "Rotwein", item: "https://www.flaschenpost.example.ch/wein?winetype=Rotwein" },
           { "@type": "ListItem", position: 3, name: "Italien", item: "https://www.flaschenpost.example.ch/wein?country=Italien" },
         ],
       })}`,
      MENU + TEXT,
    ),
  },
  [DENNER]: {
    body: html(
      `<title>Braida Barbera d'Asti Bricco Uccellone DOCG | Denner</title>
       <meta property="og:description" content="Italie, Piémont, 2021, 75 cl">
       ${ld({
         "@type": "Product",
         name: "Braida Barbera d'Asti Bricco Uccellone DOCG",
         brand: { "@type": "Brand", name: "Denner" },
         additionalProperty: [
           { "@type": "PropertyValue", name: "Country", value: "Italie" },
           { "@type": "PropertyValue", name: "Vintage", value: "2021" },
           { "@type": "PropertyValue", name: "Wine type", value: "Vin rouge" },
         ],
       })}`,
      TEXT,
    ),
  },
  [PLAIN]: {
    body: html(`<title>Barolo DOCG 2019 Pio Cesare 75cl | Shop</title>${ld({ "@type": "Product", name: "Barolo DOCG 2019 Pio Cesare 75cl" })}`, TEXT),
  },
  [WINERY]: {
    body: html(
      `<title>Weingut am See</title>${ld({ "@type": "Winery", name: "Weingut am See", address: { "@type": "PostalAddress", streetAddress: "Seestrasse 1", postalCode: "8000", addressLocality: "Zürich" } })}`,
      `<p>${"Unser Weingut am Zürichsee: Degustationen jeden Samstag, Besuch nach Vereinbarung. ".repeat(3)}</p>`,
    ),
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

function wineEnv(extract = {}) {
  const env = makeEnv({ ai: fakeAI({ extract }) });
  env.SCAN_FETCH = fakeWeb();
  return env;
}

const scan = (env, cookie, form) => call(env, "/items/scan", { method: "POST", form, cookie });
const value = (page, name) => new RegExp(`name="${name}" value="([^"]*)"`).exec(page)?.[1];
const selected = (page, id) => new RegExp(`<option value="${id}" selected>`).test(page);

// ---- The category --------------------------------------------------------------

test("the Wine category: producer and type required, country; its icon; no Best of section", async () => {
  const env = makeEnv();
  const db = env.DB;
  assert.equal(await db.prepare("SELECT name FROM categories WHERE id = 'wine'").first("name"), "Wine");
  assert.equal(await db.prepare("SELECT count(*) AS n FROM category_groups WHERE category_id = 'wine'").first("n"), 0);
  const { results } = await db
    .prepare("SELECT attribute_id, required, searchable FROM category_attribute_settings WHERE category_id = 'wine' ORDER BY attribute_id")
    .all();
  assert.deepEqual(results.map((r) => [r.attribute_id, r.required, r.searchable]), [
    ["wine.country", 0, 1],
    ["wine.producer", 1, 1],
    ["wine.type", 1, 1],
  ]);
  const count = async (a) => db.prepare("SELECT count(*) AS n FROM choice_values WHERE attribute_id = ?").bind(a).first("n");
  assert.equal(await count("wine.type"), 7);
  assert.equal(await count("wine.country"), 13);
  db.sqlite.exec(readFileSync(new URL("../migrations/0017_wine_category.sql", import.meta.url), "utf8"));
  assert.equal(await count("wine.type"), 7, "running it again is harmless");

  assert.equal(categoryIcon({ id: "wine" }), "wine");
  const cookie = await login(env, "member1@example.com");
  const form = await (await call(env, "/items/new/wine", { cookie })).text();
  assert.match(form, /<h1>Add a wine<\/h1>/);
  assert.match(form, /name="a:wine\.producer"/);
  assert.match(form, /value="wine-type-rose"/);
  assert.match(await (await call(env, "/categories", { cookie })).text(), /href="\/categories\/wine"/);
  assert.doesNotMatch(await (await call(env, "/best/2026")).text(), /A Sample Wine/);
  assert.doesNotMatch(await (await call(env, "/items/seed-item-wine", { cookie })).text(), /Pick for Best of/);
});

// ---- Names ---------------------------------------------------------------------

test("a wine's name loses its vintage, bottle size and producer", () => {
  assert.equal(wineName("2022 Iconti Merlot Ticino DOC Riserva Tamborini", "Tamborini"), "Iconti Merlot Ticino DOC Riserva");
  assert.equal(wineName("Barolo DOCG 2019 Pio Cesare 75cl", "Pio Cesare"), "Barolo DOCG");
  assert.equal(wineName("Braida Barbera d'Asti Bricco Uccellone DOCG", "Braida"), "Barbera d'Asti Bricco Uccellone DOCG");
  assert.equal(wineName("Petite Arvine du Valais AOC 2022 (150 cl Magnum)", ""), "Petite Arvine du Valais AOC");
  assert.equal(wineName("Château Batailley 5ème Cru Classé Pauillac AOC 0.75 l", ""), "Château Batailley 5ème Cru Classé Pauillac AOC");
  assert.equal(wineName("Tamborini", "Tamborini"), "Tamborini", "a name that is only the producer stays");
  assert.equal(wineName("Cuvée 1531 Brut", ""), "Cuvée 1531 Brut", "numbers that aren't vintages stay");
});

// ---- Shop pages ------------------------------------------------------------------

test("Mövenpick-like: the Product, not the shop; producer from the brand, type from the shop's category", async () => {
  const f = facts(parseHtml(PAGES[MOEVENPICK].body), { url: MOEVENPICK });
  assert.equal(f.name, "2022 Iconti Merlot Ticino DOC Riserva Tamborini", "not 'Mövenpick Wein Schweiz AG'");
  assert.deepEqual([f.producer, f.wineType, f.country], ["Tamborini", "Rotweine", ""]);

  const env = wineEnv({ category: "wine", country: "Switzerland" });
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: MOEVENPICK })).text();
  assert.match(page, /<h1>Add a wine<\/h1>/);
  assert.equal(value(page, "name"), "Iconti Merlot Ticino DOC Riserva");
  assert.equal(value(page, "a:wine.producer"), "Tamborini");
  assert.ok(selected(page, "wine-type-red"));
  assert.ok(selected(page, "wine-country-switzerland"), "the country from AI");
  assert.match(page, /check them especially: Country\./);
  assert.ok(value(page, "uploaded_image"));
  const asked = env.AI.calls.find((c) => c.input.messages);
  assert.match(asked.input.messages[0].content, /- producer: for a wine/);
  assert.deepEqual(asked.input.response_format.json_schema.properties.wine_type.enum.slice(0, 3), ["red", "white", "rosé"]);
});

test("Flaschenpost-like: type and country from the breadcrumb's filters; no AI needed", async () => {
  const env = wineEnv();
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: FLASCHENPOST })).text();
  assert.match(page, /<h1>Add a wine<\/h1>/);
  assert.equal(value(page, "name"), "Janu&#39; Montepulciano D&#39;Abruzzo DOC");
  assert.equal(value(page, "a:wine.producer"), "Jasci &amp; Marchesani");
  assert.ok(selected(page, "wine-type-red"));
  assert.ok(selected(page, "wine-country-italy"));
  assert.ok(!env.AI.calls.some((c) => c.input.messages), "the page said everything");
});

test("Denner-like, in French: type and country from properties; the shop isn't the producer, AI names it", async () => {
  const env = wineEnv({ producer: "Braida" });
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: DENNER })).text();
  assert.match(page, /<h1>Add a wine<\/h1>/);
  assert.equal(value(page, "a:wine.producer"), "Braida", "not Denner");
  assert.equal(value(page, "name"), "Barbera d&#39;Asti Bricco Uccellone DOCG", "the producer is in Producer");
  assert.ok(selected(page, "wine-type-red"), "Vin rouge");
  assert.ok(selected(page, "wine-country-italy"), "Italie");
});

test("a shop page that doesn't say it's wine: AI suggests Wine and fills the type", async () => {
  const env = wineEnv({ category: "wine", producer: "Pio Cesare", wine_type: "red", country: "Italy" });
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: PLAIN })).text();
  assert.match(page, /<h1>Add a wine<\/h1>/);
  assert.equal(value(page, "name"), "Barolo DOCG");
  assert.equal(value(page, "a:wine.producer"), "Pio Cesare");
  assert.ok(selected(page, "wine-type-red"));
  assert.ok(selected(page, "wine-country-italy"));
});

test("a Winery page isn't forced into Restaurant: the page's wording (AI) or the member decides", async () => {
  let env = wineEnv();
  let cookie = await login(env, "member1@example.com");
  let page = await (await scan(env, cookie, { url: WINERY })).text();
  assert.match(page, /<h1>Add something<\/h1>/, "no AI answer: the member chooses");

  env = wineEnv({ category: "restaurant" });
  cookie = await login(env, "member1@example.com");
  page = await (await scan(env, cookie, { url: WINERY })).text();
  assert.match(page, /<h1>Add a restaurant<\/h1>/, "a place to visit, says the page");
  assert.match(page, /Seestrasse 1/);
});
