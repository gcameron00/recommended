// Each item's sharing card, /og/items/<id>.png?v=<version>: drawn on request
// and kept in Cloudflare's cache for a day. The version changes when what's
// on the card does. Only the current version is ever drawn: any other address
// (an old link, or a made-up one) redirects to it, so nobody can make the
// site draw the same card over and over.

import { notFound } from "../app.js";
import * as catalog from "../catalog.js";
import * as images from "../images.js";
import * as og from "../og.js";
import { itemCardSvg } from "../og/card.js";
import { SITE_NAME } from "../email.js";

export const ogRoutes = [["GET", "/og/items/:file", itemCard, { noSession: true }]];

const DAY = 24 * 60 * 60;

async function itemCard(ctx) {
  const { env } = ctx;
  const match = ctx.params.file.match(/^(.+)\.png$/);
  if (!match) return notFound(ctx, "card");
  const item = await catalog.loadItem(env.DB, match[1]);
  if (!item) return notFound(ctx, "card");
  const [category, image, count] = await Promise.all([
    catalog.loadCategory(env.DB, item.category_id),
    images.loadImage(env, item.image_id),
    env.DB.prepare("SELECT count(*) AS n FROM recommendations WHERE item_id = ?").bind(item.id).first("n"),
  ]);
  const card = await og.cardFor({ item, category, count, image });
  const path = og.cardPath(item, card);
  if (ctx.url.searchParams.get("v") !== card.version) {
    return new Response(null, { status: 302, headers: { Location: path, "Cache-Control": "no-store" } });
  }

  const headers = {
    "Content-Type": "image/png",
    "Cache-Control": `public, max-age=${DAY}`,
    "X-Content-Type-Options": "nosniff",
  };
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const cacheKey = new Request(ctx.url.origin + path);
  try {
    const hit = cache && (await cache.match(cacheKey));
    if (hit) return new Response(hit.body, { headers });
  } catch {}

  let photo = null;
  if (card.photo) {
    const object = await env.IMAGES.get(card.photo.r2_key);
    if (object) photo = `data:${card.photo.content_type};base64,${base64(new Uint8Array(await object.arrayBuffer()))}`;
  }
  const svg = itemCardSvg({ siteName: SITE_NAME, name: card.name, kicker: card.kicker, count, image: photo, hueIndex: card.hueIndex, iconName: card.iconName });
  const render = env.OG_RENDER ?? (await import("../og/render.js")).render;
  const png = await render(svg);
  const response = new Response(png, { headers });
  if (cache) {
    try {
      await cache.put(cacheKey, response.clone());
    } catch {}
  }
  return response;
}

function base64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
