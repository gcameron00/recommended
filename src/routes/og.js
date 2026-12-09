// Each item's sharing card, /og/items/<id>.png: drawn on request and kept in
// Cloudflare's cache for a day. The page links it with ?v=<version>, which
// changes when what's on the card does, so a new version is drawn then.

import { notFound } from "../app.js";
import * as catalog from "../catalog.js";
import * as images from "../images.js";
import * as og from "../og.js";
import { itemCardSvg } from "../og/card.js";
import { SITE_NAME } from "../email.js";

export const ogRoutes = [["GET", "/og/items/:file", itemCard, { noSession: true }]];

const DAY = 24 * 60 * 60;

async function itemCard(ctx) {
  const { env, request } = ctx;
  const match = ctx.params.file.match(/^(.+)\.png$/);
  if (!match) return notFound(ctx, "card");
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const cacheKey = new Request(request.url);
  try {
    const hit = cache && (await cache.match(cacheKey));
    if (hit) return hit;
  } catch {}

  const item = await catalog.loadItem(env.DB, match[1]);
  if (!item) return notFound(ctx, "card");
  const [category, image, count] = await Promise.all([
    catalog.loadCategory(env.DB, item.category_id),
    images.loadImage(env, item.image_id),
    env.DB.prepare("SELECT count(*) AS n FROM recommendations WHERE item_id = ?").bind(item.id).first("n"),
  ]);
  const card = await og.cardFor({ item, category, count, image });
  let photo = null;
  if (card.photo) {
    const object = await env.IMAGES.get(card.photo.r2_key);
    if (object) photo = `data:${card.photo.content_type};base64,${base64(new Uint8Array(await object.arrayBuffer()))}`;
  }
  const svg = itemCardSvg({ siteName: SITE_NAME, name: card.name, kicker: card.kicker, count, image: photo, hueIndex: card.hueIndex, iconName: card.iconName });
  const render = env.OG_RENDER ?? (await import("../og/render.js")).render;
  const png = await render(svg);
  const response = new Response(png, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": `public, max-age=${DAY}`,
      "X-Content-Type-Options": "nosniff",
    },
  });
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
