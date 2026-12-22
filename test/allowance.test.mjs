// Daily limits on scanning links and uploading images (src/allowance.js).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeEnv, call, login, lastCode } from "./helpers.mjs";
import { DAILY, use } from "../src/allowance.js";

const png = readFileSync(new URL("../public/apple-touch-icon.png", import.meta.url));
const file = () => new File([png], "a.png", { type: "image/png" });
const sam = { id: "seed-member-1" };
const count = (env, kind) => env.DB.prepare("SELECT count(*) AS n FROM daily_actions WHERE member_id = 'seed-member-1' AND kind = ?").bind(kind).first("n");
const fill = async (env, kind, n = DAILY[kind]) => {
  for (let i = 0; i < n; i++) assert.equal(await use(env, sam, kind), true);
};
const page = `<html><head><title>Trattoria Uno</title><meta property="og:image" content="https://uno.example.ch/a.png"></head><body>Food</body></html>`;

// A site with one page and its picture; counts what is fetched.
function site(env) {
  const fetched = [];
  env.SCAN_FETCH = async (url) => {
    fetched.push(url);
    return url.endsWith(".png")
      ? new Response(png, { headers: { "Content-Type": "image/png" } })
      : new Response(page, { headers: { "Content-Type": "text/html" } });
  };
  return fetched;
}

async function silently(fn) {
  const { log } = console;
  console.log = () => {};
  try {
    return await fn();
  } finally {
    console.log = log;
  }
}

test("the limit is per member and kind, holds for simultaneous requests, and lasts a day", async () => {
  const env = makeEnv();
  const all = await Promise.all(Array.from({ length: DAILY.scan + 10 }, () => use(env, sam, "scan")));
  assert.equal(all.filter(Boolean).length, DAILY.scan);
  assert.equal(await use(env, sam, "upload"), true);
  assert.equal(await use(env, { id: "seed-member-2" }, "scan"), true);
  await env.DB.prepare("UPDATE daily_actions SET used_at = ? WHERE member_id = 'seed-member-1'").bind(new Date(Date.now() - 86400001).toISOString()).run();
  assert.equal(await use(env, sam, "scan"), true);
  assert.equal(await count(env, "scan"), 1, "older rows are gone");
});

test("scans: counted, then refused without fetching the page or calling AI", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const fetched = site(env);
  const scan = (form) => silently(() => call(env, "/items/scan", { method: "POST", cookie, form }));

  assert.equal((await scan({ url: "not a link" })).status, 400);
  assert.equal(await count(env, "scan"), 0, "a link that can't be read doesn't count");
  const ok = await scan({ url: "https://uno.example.ch/", category: "restaurant" });
  assert.equal(ok.status, 200);
  assert.match(await ok.text(), /name="uploaded_image" value="[^"]+"/, "with the page's image");
  assert.equal(await count(env, "scan"), 1);
  assert.equal(await count(env, "upload"), 0, "its image isn't an upload");

  await fill(env, "scan", DAILY.scan - 1);
  const [pages, ai] = [fetched.length, env.AI.calls.length];
  const chooser = await scan({ url: "https://uno.example.ch/" });
  assert.equal(chooser.status, 429);
  assert.match(await chooser.text(), /50 links a day/);
  const form = await scan({ url: "https://uno.example.ch/", category: "restaurant" });
  assert.equal(form.status, 400);
  const html = await form.text();
  assert.match(html, /50 links a day/);
  assert.match(html, /name="name"/, "the form is there to fill in by hand");
  assert.equal(fetched.length, pages);
  assert.equal(env.AI.calls.length, ai);
});

test("uploads: counted, then refused without calling AI or storing anything", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const upload = (f) => call(env, "/me/photo", { method: "POST", cookie, multipart: [["photo", f]] });
  assert.equal((await upload(new File(["x"], "a.png"))).status, 400);
  assert.equal(await count(env, "upload"), 0, "a file that isn't an image doesn't count");
  assert.equal((await upload(file())).status, 303);
  assert.equal(await count(env, "upload"), 1);

  await fill(env, "upload", DAILY.upload - 1);
  const [stored, ai] = [env.IMAGES.objects.size, env.AI.calls.length];
  const refused = await upload(file());
  assert.equal(refused.status, 400);
  assert.match(await refused.text(), /50 images a day/);
  assert.equal(env.IMAGES.objects.size, stored, "the current photo stays");
  assert.equal(env.AI.calls.length, ai);
});

test("the times are in the member's download and go with the account", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  await fill(env, "scan", 1);
  const data = await (await call(env, "/me/export", { cookie })).json();
  assert.deepEqual(data.links_read_and_images_uploaded_in_last_day.map((r) => r.kind), ["scan"]);
  assert.match(await (await call(env, "/privacy")).text(), /filled in the form from a link or uploaded an image/);
  await call(env, "/me/delete", { method: "POST", cookie });
  await call(env, "/me/delete/confirm", { method: "POST", cookie, form: { code: lastCode(env) } });
  assert.equal(await count(env, "scan"), 0);
});
