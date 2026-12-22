// The Gallery redesign's building blocks for lists of things: pictures (or
// an illustration when there isn't one), recommenders' faces, cards,
// shelves and compact rows. Every value goes through escape().

import { escape as e } from "./lib/http.js";
import { icon, categoryIcon } from "./icons.js";
import { imageUrl, smallUrl } from "./images.js";

// A stable colour for a member or an item, as one of eight classes (the
// site's Content-Security-Policy doesn't allow inline styles).
export function hueIndex(id) {
  let h = 0;
  for (const ch of String(id ?? "")) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h % 8;
}

export const hue = (id) => `hue-${hueIndex(id)}`;

export const initial = (name) => (String(name ?? "").trim()[0] ?? "?").toUpperCase();

// A member's face: their approved photo, or their initial on a colour.
// `photo` is the photo's address, if any.
export function avatar(m, size = "") {
  const cls = `avatar${size ? ` avatar-${size}` : ""}`;
  return m.photo
    ? `<img class="${cls}" src="${e(m.photo)}" alt="" loading="lazy">`
    : `<span class="${cls} avatar-initial ${hue(m.id)}" aria-hidden="true">${e(initial(m.display_name))}</span>`;
}

// Up to three faces and "Sam +2", for an item with `faces` (see
// people.addFaces) and a recommendation count.
export function faces(item, { count = item.rec_count, text = true } = {}) {
  const who = item.faces ?? [];
  if (!who.length) return "";
  const total = Math.max(count ?? 0, who.length);
  const first = who[0].display_name;
  const label = total > 1 ? `${first} +${total - 1}` : first;
  return `<span class="who"><span class="faces">${who.map((m) => avatar(m, "xs")).join("")}</span>${text ? `<span class="who-text">${e(label)}</span>` : ""}</span>`;
}

// The item's picture, or an illustration: its category's icon on a colour.
// A small copy, unless `full` (for pictures shown large).
export function picture(item, { cls = "pic", full = false } = {}) {
  if (item.image_id && item.image_type) {
    const image = { id: item.image_id, content_type: item.image_type };
    return `<span class="${cls}"><img src="${e(full ? imageUrl(image) : smallUrl(image))}" alt="" loading="lazy"></span>`;
  }
  return `<span class="${cls} art ${hue(item.id)}" aria-hidden="true">${icon(categoryIcon({ id: item.category_id }), "art-icon")}</span>`;
}

const meta = (item, showCategory = true) => [showCategory ? item.category_name : null, item.town].filter(Boolean).map(e).join(" · ");

// A card: picture, name, category and town, a note (optional), faces.
export function card(item, { note = null, showCategory = true } = {}) {
  const sub = meta(item, showCategory);
  return `<a class="card" href="/items/${e(item.id)}">
  ${picture(item, { cls: "card-pic" })}
  <span class="card-body"><strong>${e(item.name)}</strong>${sub ? `<span class="card-sub">${sub}</span>` : ""}
  ${note ? `<span class="card-note">“${e(note)}”</span>` : ""}
  ${faces(item)}</span></a>`;
}

// A titled shelf of cards: a row that scrolls sideways on phones and
// tablets and wraps into a grid on computers.
export function shelf({ title, cards, hint = "", more = null, cls = "", empty = "" }) {
  const head = `<div class="shelf-head"><h2>${e(title)}</h2>${hint ? `<span class="hint">${e(hint)}</span>` : ""}${
    more ? `<a href="${e(more.href)}">${e(more.label ?? "See all")}${icon("chevron", "icon tiny")}</a>` : ""
  }</div>`;
  const body = cards.length ? `<div class="shelf-row">${cards.join("")}</div>` : `<p class="muted">${e(empty)}</p>`;
  return `<section class="shelf${cls ? ` ${cls}` : ""}">${head}${body}</section>`;
}

// A compact row for longer lists (search, categories): a small picture, the
// name, category and town, and faces with the count.
export function itemRow(item, { showCategory = true } = {}) {
  const sub = meta(item, showCategory);
  const n = item.rec_count ?? 0;
  return `<li><a class="item-row" href="/items/${e(item.id)}">
  ${picture(item, { cls: "row-pic" })}
  <span class="row-body"><strong>${e(item.name)}</strong>${sub ? `<span class="muted small">${sub}</span>` : ""}</span>
  <span class="row-who">${faces(item, { text: false })}${n ? `<span class="stars" title="${n} ${n === 1 ? "recommendation" : "recommendations"}">★ ${n}</span>` : ""}</span></a></li>`;
}
