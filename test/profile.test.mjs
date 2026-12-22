import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, call, login } from "./helpers.mjs";

const page = async (env, path, cookie) => (await call(env, path, { cookie })).text();

test("a member's page: colour band, initial, name, then a grid of what they recommend", async () => {
  const env = makeEnv();
  const html = await page(env, "/members/seed-member-1");
  assert.match(html, /<header class="profile">\s*<div class="cover hue-\d"><\/div>/);
  assert.match(html, /<span class="profile-avatar avatar-initial hue-\d" aria-hidden="true">S<\/span>/);
  assert.match(html, /<h1>Sam<\/h1>/);
  assert.match(html, /<div class="grid"><a class="card" href="\/items\//);
  assert.match(html, /<span class="card-note">“Proper wood-fired pizza and a friendly owner\.”<\/span>/);
  assert.doesNotMatch(html, /profile-links/, "visitors don't get your links");
});

test("tabs by category, with counts; a tab shows only that category", async () => {
  const env = makeEnv();
  const all = await page(env, "/members/seed-member-1");
  assert.match(all, /<nav class="ptabs" aria-label="Categories"><a href="\/members\/seed-member-1#recs" aria-current="page">All <span>2<\/span><\/a>/);
  assert.match(all, /href="\/members\/seed-member-1\?c=restaurant#recs">.*Restaurant <span>1<\/span>/s);
  const tv = await page(env, "/members/seed-member-1?c=tv-series");
  const grid = tv.slice(tv.indexOf('<div class="grid">'));
  assert.match(grid, /The Sample Detective/);
  assert.doesNotMatch(grid, /Trattoria/);
  assert.match(tv, /href="\/members\/seed-member-1\?c=tv-series#recs" aria-current="page"/);
  // An unknown tab shows everything.
  assert.match(await page(env, "/members/seed-member-1?c=nope"), /#recs" aria-current="page">All/);
  // One category: no tabs.
  assert.doesNotMatch(await page(env, "/members/seed-member-2"), /class="ptabs"/);
});

test("your own page has Edit profile and your links; others get Follow", async () => {
  const env = makeEnv();
  const sam = await login(env, "member1@example.com");
  const own = await page(env, "/members/seed-member-1", sam);
  assert.match(own, /<a class="button secondary" href="\/me">Edit profile<\/a>/);
  assert.match(own, /<nav class="profile-links" aria-label="Yours"><a href="\/saved">/);
  assert.match(await page(env, "/members/seed-moderator", sam), /action="\/members\/seed-moderator\/follow"/);
  // Log out is on your own page only.
  const logOut = /<form method="post" action="\/logout"><button class="secondary">Log out<\/button><\/form>/;
  assert.match(own, logOut);
  assert.doesNotMatch(await page(env, "/members/seed-moderator", sam), logOut);
  assert.doesNotMatch(await page(env, "/members/seed-member-1"), logOut);
  // The top bar's face goes to your page.
  assert.match(own, /<a class="top-me" href="\/members\/seed-member-1"/);
});

test("Saved is a grid of cards, each with Remove", async () => {
  const env = makeEnv();
  const html = await page(env, "/saved", await login(env, "member1@example.com"));
  assert.match(html, /<div class="grid saved-grid"><div class="saved-card"><a class="card" href="\/items\/seed-item-stuebli">/);
  assert.match(html, /<span class="who-text">Ada \(admin\)<\/span>/, "with faces");
  assert.match(html, /Saved <time/);
  assert.match(html, /action="\/items\/seed-item-stuebli\/unsave" class="inline"><input type="hidden" name="back" value="saved"><button class="link">Remove<\/button>/);
});
