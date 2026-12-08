import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, call, login } from "./helpers.mjs";

const page = async (env, path, cookie) => (await call(env, path, { cookie })).text();
const panel = (html) => html.slice(html.indexOf('<div class="item-panel">'), html.indexOf('<div class="item-cols">'));

test("the item page: picture or illustration, category and town, who recommends it", async () => {
  const env = makeEnv();
  const html = await page(env, "/items/seed-item-stuebli", await login(env, "member1@example.com"));
  assert.match(html, /<div class="item-media"><span class="item-art art hue-\d" aria-hidden="true">/);
  const top = panel(html);
  assert.match(top, /<p class="crumbs"><a href="\/categories\/restaurant">.*Restaurant<\/a> · Laax<\/p>/s);
  assert.match(top, /1 member recommends this<\/strong><\/a><br><span class="muted small">including Ada \(admin\)<\/span>/);
  assert.match(top, /<dt>Town<\/dt><dd>Laax<\/dd>/);
});

test("Recommend is one tap from the top; once recommended it says so", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const before = panel(await page(env, "/items/seed-item-stuebli", cookie));
  assert.match(before, /<form method="post" action="\/items\/seed-item-stuebli\/recommend" class="inline"><button class="accent">/);
  const res = await call(env, "/items/seed-item-stuebli/recommend", { method: "POST", form: {}, cookie });
  assert.equal(res.status, 303);
  const after = await page(env, "/items/seed-item-stuebli", cookie);
  assert.match(panel(after), /class="button secondary recommended" href="#rec-note">/);
  assert.match(after, /<li class="note-card no-note" id="rec-seed-member-1">/, "a recommendation without a note");
  // Visitors are sent to log in.
  assert.match(panel(await page(env, "/items/seed-item-stuebli")), /<a class="button accent" href="\/login">.*Log in to recommend<\/a>/s);
});

test("notes are cards, people you follow first; nobody you follow is said so", async () => {
  const env = makeEnv();
  const html = await page(env, "/items/seed-item-trattoria", await login(env, "member1@example.com"));
  const notes = html.slice(html.indexOf('<ul class="note-grid">'));
  assert.ok(notes.indexOf("Book ahead on Fridays") < notes.indexOf("rec-seed-moderator"), "Ada (followed) before Mo");
  assert.match(notes, /<li class="note-card" id="rec-seed-admin">\s*<blockquote class="note">Book ahead on Fridays\.<\/blockquote>/);
  const mo = await page(env, "/items/seed-item-detective", await login(env, "moderator@example.com"));
  assert.match(panel(mo), /Nobody you follow yet/);
});

test("places get a map card with directions", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const made = await call(env, "/items/new/restaurant", {
    method: "POST",
    form: [["name", "Laax Grill"], ["a:place.location", "Via Principala 1, 7032 Laax"], ["confirm_new", "1"]],
    cookie,
  });
  const html = await page(env, made.headers.get("Location"), cookie);
  const side = html.slice(html.indexOf('<aside class="item-side">'), html.indexOf("</aside>", html.indexOf('<aside class="item-side">')));
  assert.match(side, /<div class="map" data-map data-lat="[\d.]+" data-lon="[\d.]+"/);
  assert.match(side, /href="https:\/\/www.google.com\/maps\/dir\/\?api=1&amp;destination=[\d.]+,[\d.]+" rel="noopener">.*Directions<\/a>/s);
  assert.match(side, /<p><strong>Via Principala 1, 7032 Laax<\/strong><\/p>/);
  assert.match(side, /Added by <a href="\/members\/seed-member-1">Sam<\/a>/);
});

test("more from the same category, without the item itself", async () => {
  const env = makeEnv();
  const html = await page(env, "/items/seed-item-trattoria");
  const more = html.slice(html.indexOf("<h2>More in Restaurant</h2>"));
  assert.match(more, /href="\/categories\/restaurant">See all/);
  assert.match(more, /<a class="card" href="\/items\/seed-item-stuebli">/);
  assert.doesNotMatch(more, /href="\/items\/seed-item-trattoria"/);
  assert.doesNotMatch(await page(env, "/items/seed-item-detective"), /<h2>More in TV Series/, "nothing else in the category");
});
