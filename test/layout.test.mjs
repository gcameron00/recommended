import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, call, login } from "./helpers.mjs";

const page = async (env, path, cookie) => (await call(env, path, { cookie })).text();
const tabbar = (html) => html.match(/<nav class="tabbar[^"]*"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "";
const sidebar = (html) => html.match(/<aside class="side"[\s\S]*?<\/aside>/)?.[0] ?? "";

test("members get the sidebar, the tab bar and a Recommend button", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const html = await page(env, "/", cookie);
  const tabs = tabbar(html);
  for (const label of ["Home", "Browse", "Recommend", "Saved", "Me"]) assert.match(tabs, new RegExp(`<span>${label}</span>`), label);
  assert.match(tabs, /<a class="tab-add" href="\/items\/new">/);
  assert.match(sidebar(html), /class="button accent side-add" href="\/items\/new"/);
  assert.match(await page(env, "/saved", cookie), /<form class="top-search" method="get" action="\/search"/);
  assert.match(html, /<a class="skip" href="#main">/);
});

test("the current section is marked in the navigation", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  assert.match(tabbar(await page(env, "/", cookie)), /href="\/" aria-current="page"/);
  assert.match(tabbar(await page(env, "/saved", cookie)), /href="\/saved" aria-current="page"/);
  assert.match(tabbar(await page(env, "/categories", cookie)), /href="\/categories" aria-current="page"/);
  assert.match(tabbar(await page(env, "/following", cookie)), /href="\/members\/seed-member-1" aria-current="page"/);
  assert.match(tabbar(await page(env, "/members/seed-member-1", cookie)), /href="\/members\/seed-member-1" aria-current="page"/, "Me is your own page");
  assert.match(tabbar(await page(env, "/me", cookie)), /href="\/members\/seed-member-1" aria-current="page"/);
  assert.match(tabbar(await page(env, "/items/new", cookie)), /class="tab-add" href="\/items\/new" aria-current="page"/);
  assert.doesNotMatch(tabbar(await page(env, "/members/seed-admin", cookie)), /aria-current/, "someone else's page is no section");
});

test("Review and Admin appear only for those roles", async () => {
  const env = makeEnv();
  const member = await page(env, "/", await login(env, "member1@example.com"));
  assert.doesNotMatch(member, /href="\/review\/flags"/);
  assert.doesNotMatch(member, /href="\/admin"/);

  const moderator = await page(env, "/", await login(env, "moderator@example.com"));
  assert.match(sidebar(moderator), /href="\/review\/flags"/);
  assert.doesNotMatch(moderator, /href="\/admin"/);
  assert.match(moderator, /class="top-icon top-role" href="\/review\/flags" aria-label="Review"/, "reachable on a phone too");

  const admin = await page(env, "/admin/invites", await login(env, "admin@example.com"));
  assert.match(sidebar(admin), /href="\/review\/flags"/);
  assert.match(sidebar(admin), /href="\/admin" aria-current="page"/);
});

test("visitors get Browse, Best of and Log in", async () => {
  const env = makeEnv();
  const html = await page(env, "/categories");
  const tabs = tabbar(html);
  assert.match(tabs, /href="\/login"/);
  assert.doesNotMatch(tabs, /\/items\/new/);
  assert.doesNotMatch(html, /side-add/);
  assert.match(html, /class="button top-login" href="\/login"/);
});

test("Log out is on the profile page", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  assert.doesNotMatch(await page(env, "/", cookie), /action="\/logout"/);
  const profile = await page(env, "/me", cookie);
  assert.match(profile, /<form method="post" action="\/logout"><button class="secondary">Log out<\/button><\/form>/);
  assert.match(profile, /action="\/logout\/all"/);
});

test("the home and search pages don't repeat the search box in the top bar", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  assert.doesNotMatch(await page(env, "/search?q=pizza", cookie), /class="top-search"/);
  assert.doesNotMatch(await page(env, "/", cookie), /class="top-search"/);
});

test("the sidebar can collapse to icons: a button, and the script that remembers it", async () => {
  const env = makeEnv();
  const html = await page(env, "/", await login(env, "member1@example.com"));
  assert.match(html, /<script src="\/assets\/js\/side.js"><\/script>/, "in the head, not deferred, so there's no flash");
  assert.ok(html.indexOf("side.js") < html.indexOf("</head>"));
  assert.match(sidebar(html), /<button type="button" class="side-toggle" aria-controls="side" aria-expanded="true" data-side-toggle hidden>/, "hidden until the script runs");
  assert.match(html, /<aside class="side" id="side" aria-label="Main">/);
  assert.match(sidebar(await page(env, "/categories")), /class="side-toggle alone"/, "visitors too");
});
