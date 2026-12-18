// Sharing previews (Open Graph): the tags every page carries, and each
// item's generated card at /og/items/<id>.png (docs/plan.md, Phase 7,
// "Sharing previews").

import { escape as e } from "./lib/http.js";
import { sha256 } from "./lib/crypto.js";
import { SITE_NAME } from "./email.js";
import { categoryIcon } from "./icons.js";
import { hueIndex } from "./views-cards.js";

export const TAGLINE = "Recommendations from people you trust.";
export const SITE_CARD = "/assets/og-card.png";

// What goes on an item's card, and a short version of it for the card's
// address, so a changed card gets a new address (and isn't served stale
// from a cache).
export async function cardFor({ item, category, count, image }) {
  const values = item.values ?? {};
  const find = (suffix) => Object.entries(values).find(([k]) => k.endsWith(suffix))?.[1] ?? null;
  const kicker = [category?.name, find(".town") ?? find(".author") ?? find(".artist") ?? find(".year")].filter(Boolean).join(" · ");
  // Photos resvg can draw: JPEG and PNG (not WebP), and only approved ones.
  const photo = image && image.status === "approved" && image.r2_key && /^image\/(jpeg|png)$/.test(image.content_type) ? image : null;
  const card = {
    name: item.name,
    kicker,
    count,
    photo,
    hueIndex: hueIndex(item.id),
    iconName: categoryIcon({ id: item.category_id }),
  };
  card.version = (await sha256(JSON.stringify([card.name, kicker, count, photo?.id ?? null, card.iconName]))).slice(0, 12);
  return card;
}

export const cardPath = (item, card) => `/og/items/${encodeURIComponent(item.id)}.png?v=${card.version}`;

export function itemDescription(card, firstNote) {
  const recs = card.count === 1 ? "Recommended by 1 member" : `Recommended by ${card.count} members`;
  const parts = [card.kicker, card.count ? recs : null].filter(Boolean).join(". ");
  return firstNote ? `“${firstNote.length > 140 ? `${firstNote.slice(0, 139)}…` : firstNote}” ${parts}.` : `${parts}.`;
}

// The <meta> tags for a page. `og` may set title, description, image (a
// path), imageAlt and type; the rest comes from the page.
export function metaTags({ title, origin, path, og = {} }) {
  if (!origin) return "";
  const t = og.title ?? title;
  const description = og.description ?? TAGLINE;
  const image = `${origin}${og.image ?? SITE_CARD}`;
  const tag = (property, content) => `<meta property="${property}" content="${e(content)}">`;
  return [
    `<meta name="description" content="${e(description)}">`,
    tag("og:site_name", SITE_NAME),
    tag("og:type", og.type ?? "website"),
    tag("og:title", t),
    tag("og:description", description),
    tag("og:url", `${origin}${path}`),
    tag("og:image", image),
    tag("og:image:width", "1200"),
    tag("og:image:height", "630"),
    tag("og:image:alt", og.imageAlt ?? `${SITE_NAME}: ${TAGLINE}`),
    `<meta name="twitter:card" content="summary_large_image">`,
  ].join("\n");
}
