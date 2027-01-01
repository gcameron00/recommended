import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeEnv, call, login } from "./helpers.mjs";

const page = async (env, path, cookie) => (await call(env, path, { cookie })).text();
// A link as it appears in the page, ready to go in a regular expression.
const amp = (s) => s.replaceAll("&", "&amp;").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

test("a category page: switcher, Filters drawer, sort and a grid of cards", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const html = await page(env, "/categories/restaurant", cookie);
  assert.match(html, /<nav class="cat-switch" aria-label="Categories"><a href="\/categories\/restaurant" aria-current="page">/);
  assert.match(html, /<a href="\/categories\/tv-series">/);
  assert.match(html, /<button type="button" class="secondary filters-btn" popovertarget="filters">/);
  assert.match(html, /<div id="filters" popover class="drawer">/);
  assert.match(html, /<form id="filter-form" method="get" action="\/categories\/restaurant" class="filter-form">/);
  assert.match(html, /<select name="sort" form="filter-form" data-autosubmit aria-label="Sort by">/);
  assert.match(html, /<script defer src="\/assets\/js\/browse.js"><\/script>/);
  assert.match(html, /<div class="grid"><a class="card" href="\/items\/seed-item-trattoria">/);
  assert.match(html, /class="button accent" href="\/items\/new\/restaurant"/);
  assert.doesNotMatch(html, /Clear all<\/a>\s*<label class="sort"/, "nothing to clear");
});

test("quick filter chips add and remove one value, keeping the rest", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const html = await page(env, "/categories/restaurant?sort=name&f:restaurant.cuisine=cuisine-italian", cookie);
  const chips = html.slice(html.indexOf('<nav class="chips quick"'), html.indexOf("</nav>", html.indexOf('<nav class="chips quick"')));
  // Chosen: pressed, first, and its link removes only that value.
  assert.match(chips, new RegExp(`^<nav class="chips quick" aria-label="Quick filters"><a class="chip on" href="${amp("/categories/restaurant?sort=name")}" aria-pressed="true">`));
  // Not chosen: adds to what's there.
  assert.match(chips, new RegExp(`href="${amp("/categories/restaurant?f%3Arestaurant.cuisine=cuisine-italian&f%3Arestaurant.cuisine=cuisine-swiss&sort=name")}">Swiss</a>`));
  assert.match(chips, new RegExp(`href="${amp("/categories/restaurant?f%3Arestaurant.cuisine=cuisine-italian&following=1&sort=name")}">People I follow</a>`));
  assert.match(chips, />Booking advised</, "yes/no filters offer the yes");
  assert.ok((chips.match(/class="chip[ "]/g) ?? []).length <= 8, "at most eight");
  assert.match(html, /Filters <span class="count">1<\/span>/);
  assert.match(html, /<a class="small" href="\/categories\/restaurant">Clear all<\/a>/);
  assert.match(html, /<label class="opt"><input type="checkbox" name="f:restaurant.cuisine" value="cuisine-italian" checked><span>Italian<\/span><\/label>/);
});

test("searches, ranges and following show as chips to remove", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const html = await page(env, "/categories/tv-series?q=sample&f:screen.year:min=2000&following=1", cookie);
  assert.match(html, /aria-pressed="true">.*“sample”/s);
  assert.match(html, new RegExp(`href="${amp("/categories/tv-series?following=1&q=sample")}" aria-pressed="true">.*?Year from 2000`, "s"));
  assert.match(html, new RegExp(`href="${amp("/categories/tv-series?f%3Ascreen.year%3Amin=2000&q=sample")}" aria-pressed="true">.*?People I follow`, "s"));
  assert.match(html, /Filters <span class="count">3<\/span>/);
});

test("the same filters give the same links, in whatever order they were chosen", async () => {
  const env = makeEnv();
  const links = async (query) => [...(await page(env, `/categories/restaurant?${query}`)).matchAll(/<a class="chip[^>]*href="([^"]+)"/g)].map((m) => m[1]);
  const [italian, swiss] = ["f:restaurant.cuisine=cuisine-italian", "f:restaurant.cuisine=cuisine-swiss"];
  const expected = await links(`${italian}&${swiss}&q=a`);
  assert.ok(expected.length > 3);
  assert.deepEqual(await links(`q=a&${swiss}&${italian}`), expected);
  // As the Filters drawer sends it: the default sort and empty boxes too.
  assert.deepEqual(await links(`sort=recommended&q=a&${swiss}&${italian}&f:restaurant.cuisine=`), expected);
  assert.deepEqual(await links(`${italian}&${swiss}&${italian}&q=a`), expected, "repeated values");
});

test("robots.txt: filtered pages and searches closed, AI training refused, the rest open", () => {
  const txt = readFileSync(new URL("../public/robots.txt", import.meta.url), "utf8");
  // Groups of rules: a run of User-agent lines, then their rules.
  const groups = txt
    .split(/\n(?:#.*)?\n/)
    .map((g) => g.split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split(/:\s*(.*)/)))
    .filter((g) => g.length)
    .map((g) => ({ agents: g.filter(([k]) => k === "User-agent").map(([, v]) => v), disallow: g.filter(([k]) => k === "Disallow").map(([, v]) => v) }));
  const everyone = groups.find((g) => g.agents.includes("*"));
  assert.deepEqual(everyone.disallow, ["/categories/*?", "/search?"]);
  const closed = (path) => everyone.disallow.some((rule) => new RegExp(`^${rule.split("*").map((s) => s.replace(/[?.]/g, "\\$&")).join(".*")}`).test(path));
  assert.ok(closed("/categories/wine?f%3Awine.type=wine-type-red"));
  assert.ok(closed("/search?q=pizza"));
  for (const path of ["/", "/categories", "/categories/wine", "/items/seed-item-trattoria", "/best/2026", "/og/items/x.png?v=1"]) assert.ok(!closed(path), path);
  const training = groups.find((g) => g.agents.includes("GPTBot"));
  assert.ok(training.agents.includes("ClaudeBot") && training.agents.includes("CCBot"));
  assert.deepEqual(training.disallow, ["/"]);
  assert.match(txt, /^Content-Signal: search=yes, ai-input=yes, ai-train=no$/m);
});

test("unknown parameters aren't carried into links", async () => {
  const env = makeEnv();
  const html = await page(env, "/categories/restaurant?utm_source=x&sort=name");
  assert.doesNotMatch(html, /utm_source/);
  assert.doesNotMatch(html, /People I follow/, "visitors have no following chip");
});

test("Browse: search, a tile per category, Best of; no second search box", async () => {
  const env = makeEnv();
  const html = await page(env, "/categories", await login(env, "member1@example.com"));
  assert.match(html, /<form method="get" action="\/search" class="home-search" role="search">/);
  assert.doesNotMatch(html, /class="top-search"/);
  assert.match(html, /<nav class="tiles big" aria-label="Categories"><a class="tile hue-\d" href="\/categories\/restaurant">/);
  assert.match(html, /class="button accent" href="\/items\/new">Add something/);
});
