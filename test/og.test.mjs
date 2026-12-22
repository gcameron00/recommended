import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeEnv, call } from "./helpers.mjs";
import { wrap, itemCardSvg, siteCardSvg, textWidth } from "../src/og/card.js";
import { BOLD } from "../src/og/metrics.js";
import { renderNode } from "./og-node.mjs";

// Asks for a card as a site would: following the redirect to its current
// address.
async function getCard(env, id) {
  const first = await call(env, `/og/items/${id}.png`);
  assert.equal(first.status, 302);
  return call(env, first.headers.get("Location"));
}

const meta = (html, property) => html.match(new RegExp(`<meta property="${property}" content="([^"]*)">`))?.[1] ?? null;

test("every page has sharing tags; the site card by default", async () => {
  const env = makeEnv();
  const html = await (await call(env, "/categories")).text();
  assert.equal(meta(html, "og:title"), "Browse");
  assert.equal(meta(html, "og:image"), "https://goodshout.example/assets/og-card.png");
  assert.equal(meta(html, "og:url"), "https://goodshout.example/categories");
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
  assert.match(html, /<link rel="apple-touch-icon" href="\/apple-touch-icon.png">/);
  assert.match(html, /<link rel="manifest" href="\/manifest.webmanifest">/);
});

test("an item page points at its own card, with a version", async () => {
  const env = makeEnv();
  const html = await (await call(env, "/items/seed-item-trattoria")).text();
  assert.equal(meta(html, "og:title"), "Trattoria Esempio (sample)");
  assert.equal(meta(html, "og:type"), "article");
  assert.match(meta(html, "og:image"), /^https:\/\/goodshout\.example\/og\/items\/seed-item-trattoria\.png\?v=[0-9a-f]{12}$/);
  assert.match(meta(html, "og:description"), /Recommended by 3 members\.$/);
  // A new recommendation changes the card, so its address changes.
  const before = meta(html, "og:image");
  await env.DB.prepare("DELETE FROM recommendations WHERE item_id = 'seed-item-trattoria' AND member_id = 'seed-moderator'").run();
  const after = meta(await (await call(env, "/items/seed-item-trattoria")).text(), "og:image");
  assert.notEqual(before, after);
});

test("the card: a PNG, cacheable, with the item's details", async () => {
  const env = makeEnv();
  const res = await getCard(env, "seed-item-stuebli");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "image/png");
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=86400");
  assert.equal(res.headers.get("Set-Cookie"), null);
  const svg = env.OG_RENDER.svgs.at(-1);
  assert.match(svg, />Bergstübli</);
  assert.match(svg, />RESTAURANT · LAAX</);
  assert.match(svg, />Recommended by 1 member</);
  assert.doesNotMatch(svg, /<image /, "no photo: the category's illustration");
  assert.equal((await call(env, "/og/items/nope.png")).status, 404);
  assert.equal((await call(env, "/og/items/seed-item-stuebli.jpg")).status, 404);
});

test("made-up versions redirect to the current card and never draw one", async () => {
  const env = makeEnv();
  const image = meta(await (await call(env, "/items/seed-item-stuebli")).text(), "og:image");
  for (const query of ["", "?v=", "?v=anything", "?v=000000000000", "?x=1"]) {
    const res = await call(env, `/og/items/seed-item-stuebli.png${query}`);
    assert.equal(res.status, 302, query);
    assert.equal(new URL(res.headers.get("Location"), image).href, image, "the address the item page gives");
    assert.equal(res.headers.get("Cache-Control"), "no-store");
  }
  assert.equal(env.OG_RENDER.svgs.length, 0);
});

test("a card is drawn once, whatever else is in its address", async () => {
  const env = makeEnv();
  const address = (await call(env, "/og/items/seed-item-stuebli.png")).headers.get("Location");
  const stored = new Map();
  globalThis.caches = { default: { match: async (k) => stored.get(k.url)?.clone(), put: async (k, r) => void stored.set(k.url, new Response(await r.arrayBuffer())) } };
  try {
    for (const extra of ["", "&x=1", "&x=2", "&utm_source=y"]) {
      const res = await call(env, address + extra);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("Content-Type"), "image/png");
      assert.equal((await res.arrayBuffer()).byteLength, 4);
    }
  } finally {
    delete globalThis.caches;
  }
  assert.equal(env.OG_RENDER.svgs.length, 1);
});

test("the card uses an approved JPEG or PNG photo, not a pending one or WebP", async () => {
  const env = makeEnv();
  const png = readFileSync(new URL("../public/apple-touch-icon.png", import.meta.url));
  await env.IMAGES.put("images/og1.png", png, { httpMetadata: { contentType: "image/png" } });
  await env.DB.prepare("INSERT INTO images (id, r2_key, content_type, bytes, uploaded_by, status) VALUES ('og1', 'images/og1.png', 'image/png', ?, 'seed-admin', 'approved')").bind(png.length).run();
  await env.DB.prepare("UPDATE items SET image_id = 'og1' WHERE id = 'seed-item-stuebli'").run();
  await getCard(env, "seed-item-stuebli");
  assert.match(env.OG_RENDER.svgs.at(-1), /<image href="data:image\/png;base64,iVBOR/);
  for (const [status, type] of [["pending", "image/png"], ["approved", "image/webp"]]) {
    await env.DB.prepare("UPDATE images SET status = ?, content_type = ? WHERE id = 'og1'").bind(status, type).run();
    await getCard(env, "seed-item-stuebli");
    assert.doesNotMatch(env.OG_RENDER.svgs.at(-1), /<image /, `${status} ${type}`);
  }
});

test("names are escaped and wrapped to fit", () => {
  const svg = itemCardSvg({ siteName: "Good Shout", name: "Fish & <Chips>", kicker: "x", count: 0 });
  assert.match(svg, /Fish &amp;/);
  assert.match(svg, /&lt;Chips&gt;/);
  assert.doesNotMatch(svg, /<Chips>/);
  assert.doesNotMatch(svg, /Recommended by/, "no count line without recommendations");
  const lines = wrap("Slow Horses Ein Fall für Jackson Lamb and a very long title that keeps going on and on", { size: 58, maxWidth: 532, maxLines: 4, metrics: BOLD });
  assert.equal(lines.length, 4);
  assert.ok(lines.at(-1).endsWith("…"));
  assert.ok(lines.every((l) => textWidth(l, 58, BOLD) <= 532), lines.join(" | "));
  assert.deepEqual(wrap("Short", { size: 58, maxWidth: 532, maxLines: 4, metrics: BOLD }), ["Short"]);
});

test("cards render to PNG with resvg", async () => {
  const signature = [0x89, 0x50, 0x4e, 0x47];
  const item = await renderNode(itemCardSvg({ siteName: "Good Shout", name: "Trattoria", kicker: "Restaurant · Basel", count: 2, iconName: "fork" }));
  assert.deepEqual([...item.slice(0, 4)], signature);
  assert.equal(new DataView(item.buffer, item.byteOffset).getUint32(16), 1200, "width");
  const site = await renderNode(siteCardSvg({ siteName: "Good Shout", tagline: "t", note: "n" }));
  assert.deepEqual([...site.slice(0, 4)], signature);
});

test("the home-screen icons and manifest are in place", () => {
  const manifest = JSON.parse(readFileSync(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.name, "Good Shout");
  for (const icon of manifest.icons) {
    const file = readFileSync(new URL(`../public${icon.src}`, import.meta.url));
    const size = new DataView(file.buffer, file.byteOffset).getUint32(16);
    assert.equal(`${size}x${size}`, icon.sizes, icon.src);
  }
  const holding = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(holding, /og:image" content="https:\/\/goodshout\.club\/assets\/og-card\.png"/);
  assert.match(holding, /apple-touch-icon/);
});
