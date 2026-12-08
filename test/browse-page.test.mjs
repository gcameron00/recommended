import { test } from "node:test";
import assert from "node:assert/strict";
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
  assert.match(chips, new RegExp(`href="${amp("/categories/restaurant?sort=name&f%3Arestaurant.cuisine=cuisine-italian&f%3Arestaurant.cuisine=cuisine-swiss")}">Swiss</a>`));
  assert.match(chips, new RegExp(`href="${amp("/categories/restaurant?sort=name&f%3Arestaurant.cuisine=cuisine-italian&following=1")}">People I follow</a>`));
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
  assert.match(html, new RegExp(`href="${amp("/categories/tv-series?q=sample&following=1")}" aria-pressed="true">.*?Year from 2000`, "s"));
  assert.match(html, new RegExp(`href="${amp("/categories/tv-series?q=sample&f%3Ascreen.year%3Amin=2000")}" aria-pressed="true">.*?People I follow`, "s"));
  assert.match(html, /Filters <span class="count">3<\/span>/);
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
