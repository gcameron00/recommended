// URL scanning (Phase 5): a member pastes a link and the site fills in the
// add form from the page's own details. The member always checks the form
// before anything is saved. See docs/plan.md, decisions.
//
// 1. Fetch the page safely: http(s) on the usual ports, public hosts only,
//    a few redirects, a time limit and a size limit.
// 2. Read what the page says about itself: <title>, Open Graph and other
//    <meta> tags, the canonical link, and schema.org JSON-LD.
// 3. Google Maps links carry the place name and map point in the address
//    itself, so they work even when the page can't be read.
// 4. Turn what was found into form values for a category.

import { fieldName } from "./catalog.js";
import { fieldFor as suggestField } from "./suggestions.js";
import * as geo from "./geo.js";

const USER_AGENT = "Mozilla/5.0 (compatible; GoodShout/1.0; +https://goodshout.club)";
const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 5;
const MAX_HTML_BYTES = 1_500_000;
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

// The fetch to use: tests set env.SCAN_FETCH to a fake.
const fetcher = (env) => env.SCAN_FETCH ?? fetch;

// ---- Which addresses may be fetched -----------------------------------------------

function privateIPv4(host) {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19))
  );
}

// A link the site may fetch: http or https, the standard port, and a public
// host name (no internal names, no private or local IP addresses, no user
// name or password). Returns a URL, or null.
export function fetchableUrl(raw) {
  let url;
  try {
    url = new URL(String(raw ?? "").trim());
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol) || url.port || url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host.includes(".") || host.startsWith("[")) return null; // single-label names and IPv6 literals
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|invalid|example)$/.test(host)) return null;
  if (privateIPv4(host)) return null;
  if (/^[\d.]+$/.test(host) && !/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null; // odd numeric forms
  return url;
}

// ---- Fetching ---------------------------------------------------------------------

// Follows redirects by hand so every hop is checked. Returns
// { response, url, chain } or { error, chain }; chain lists every address
// visited, which matters for short links (maps.app.goo.gl).
async function safeFetch(env, start, { accept, signal }) {
  const chain = [];
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    chain.push(url.toString());
    let response;
    try {
      response = await fetcher(env)(url.toString(), {
        redirect: "manual",
        signal,
        headers: { "User-Agent": USER_AGENT, Accept: accept, "Accept-Language": "en,de;q=0.8,fr;q=0.6,it;q=0.5" },
      });
    } catch (err) {
      return { error: err?.name === "TimeoutError" || err?.name === "AbortError" ? "The page took too long to answer." : "The page couldn't be reached.", chain };
    }
    if (response.status >= 300 && response.status < 400 && response.headers.get("Location")) {
      const next = fetchableUrl(new URL(response.headers.get("Location"), url).toString());
      if (!next) return { error: "The link redirects somewhere the site can't follow.", chain };
      url = next;
      continue;
    }
    return { response, url, chain };
  }
  return { error: "The link redirects too many times.", chain };
}

// Reads at most `max` bytes of a body. Returns bytes, or null if larger.
async function readLimited(response, max) {
  const declared = Number(response.headers.get("Content-Length"));
  if (declared > max) return null;
  if (!response.body) return new Uint8Array(await response.arrayBuffer()).slice(0, max);
  const reader = response.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return parts.length ? concat(parts, size - value.length) : null;
    }
    parts.push(value);
  }
  return concat(parts, size);
}

function concat(parts, size) {
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p.subarray(0, size - at), at);
    at += p.length;
    if (at >= size) break;
  }
  return out;
}

function decode(bytes, contentType) {
  const charset = /charset=["']?([\w-]+)/i.exec(contentType ?? "")?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

// Fetches a page's HTML. Returns { html, url, chain } or { error, chain }.
export async function fetchPage(env, url) {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const got = await safeFetch(env, url, { accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", signal });
  if (got.error) return got;
  const { response, chain } = got;
  if (!response.ok) return { error: `The page answered with an error (${response.status}).`, chain };
  const type = response.headers.get("Content-Type") ?? "";
  if (!/text\/html|application\/xhtml\+xml/i.test(type)) return { error: "That link isn't a web page.", chain };
  try {
    // Pages bigger than the limit are read up to it: the details are at the top.
    const bytes = await readLimited(response, MAX_HTML_BYTES);
    return { html: decode(bytes ?? new Uint8Array(), type), url: got.url, chain };
  } catch {
    return { error: "The page couldn't be read.", chain };
  }
}

// Fetches an image found on a page. Returns a File, or null.
export async function fetchImage(env, rawUrl) {
  const url = fetchableUrl(rawUrl);
  if (!url) return null;
  const got = await safeFetch(env, url, { accept: "image/webp,image/png,image/jpeg;q=0.9", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (got.error || !got.response.ok) return null;
  const type = (got.response.headers.get("Content-Type") ?? "").split(";")[0].trim().toLowerCase();
  if (!["image/jpeg", "image/png", "image/webp"].includes(type)) return null;
  try {
    const bytes = await readLimited(got.response, MAX_IMAGE_BYTES);
    if (!bytes || bytes.length === 0 || bytes.length >= MAX_IMAGE_BYTES) return null;
    return new File([bytes], "scanned", { type });
  } catch {
    return null;
  }
}

// ---- Reading the page ------------------------------------------------------------

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…" };

export function decodeEntities(text) {
  return String(text ?? "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

function attributes(tag) {
  const out = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    out[m[1].toLowerCase()] = decodeEntities(m[3] ?? m[4] ?? m[5] ?? "");
  }
  return out;
}

const clean = (text, max = 300) => decodeEntities(String(text ?? "")).replace(/\s+/g, " ").trim().slice(0, max);

// The parts of a page that describe it: title, meta tags (by property or
// name, lower case), the canonical link and JSON-LD objects.
export function parseHtml(html) {
  const head = html.slice(0, MAX_HTML_BYTES);
  const meta = {};
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attributes(m[0]);
    const key = (a.property ?? a.name ?? a.itemprop ?? "").toLowerCase();
    if (key && a.content != null && !(key in meta)) meta[key] = a.content;
  }
  let canonical = null;
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    const a = attributes(m[0]);
    if ((a.rel ?? "").toLowerCase().split(/\s+/).includes("canonical") && a.href) canonical = a.href;
  }
  const title = clean(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] ?? "");
  const jsonLd = [];
  for (const m of head.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      jsonLd.push(...flattenLd(JSON.parse(m[1].trim())));
    } catch {
      // Broken JSON-LD is common: ignore it.
    }
  }
  return { title, meta, canonical, jsonLd };
}

function flattenLd(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => flattenLd(n, out));
  else if (node && typeof node === "object") {
    if (Array.isArray(node["@graph"])) flattenLd(node["@graph"], out);
    if (node["@type"]) out.push(node);
  }
  return out;
}

const typesOf = (node) => [node?.["@type"] ?? []].flat().map((t) => String(t).replace(/^https?:\/\/schema\.org\//, ""));
const list = (v) => [v ?? []].flat().filter((x) => x != null && x !== "");
const text = (v) => (typeof v === "string" || typeof v === "number" ? clean(v) : v && typeof v === "object" ? clean(v.name ?? v["@value"] ?? "") : "");

// ---- What the page describes ------------------------------------------------------

// schema.org types, and Open Graph types, that point to a category.
export const CATEGORY_HINTS = {
  restaurant: {
    types: ["Restaurant", "FoodEstablishment", "CafeOrCoffeeShop", "BarOrPub", "Bakery", "FastFoodRestaurant", "IceCreamShop", "Winery", "Brewery", "Distillery"],
    og: ["restaurant.restaurant", "restaurant"],
  },
  "tv-series": {
    types: ["TVSeries", "TVSeason"],
    og: ["video.tv_show"],
  },
};

const KNOWN_TYPES = new Set(Object.values(CATEGORY_HINTS).flatMap((h) => h.types));
const PLACE_TYPES = new Set(["LocalBusiness", "Place", "Organization", ...CATEGORY_HINTS.restaurant.types]);
const WORK_TYPES = new Set(["Movie", "CreativeWork", "TVEpisode", "VideoObject", "CreativeWorkSeries"]);

// The JSON-LD object that best describes the page's subject.
function mainNode(nodes) {
  return (
    nodes.find((n) => typesOf(n).some((t) => KNOWN_TYPES.has(t))) ??
    nodes.find((n) => typesOf(n).some((t) => PLACE_TYPES.has(t) || WORK_TYPES.has(t))) ??
    null
  );
}

function formatAddress(address) {
  if (!address) return "";
  if (typeof address === "string") return clean(address);
  const a = [address].flat()[0] ?? {};
  const town = [text(a.postalCode), text(a.addressLocality)].filter(Boolean).join(" ");
  return [text(a.streetAddress), town, text(a.addressCountry)].filter(Boolean).join(", ").slice(0, 300);
}

const DAYS = { Monday: "Mon", Tuesday: "Tue", Wednesday: "Wed", Thursday: "Thu", Friday: "Fri", Saturday: "Sat", Sunday: "Sun" };

function formatHours(node) {
  const plain = list(node.openingHours).map(text).filter(Boolean);
  if (plain.length) return plain.join("; ").slice(0, 200);
  const spec = list(node.openingHoursSpecification)
    .map((s) => {
      const days = list(s.dayOfWeek).map((d) => DAYS[String(d).replace(/^https?:\/\/schema\.org\//, "")] ?? text(d)).join(", ");
      const time = s.opens && s.closes ? `${String(s.opens).slice(0, 5)}–${String(s.closes).slice(0, 5)}` : "";
      return [days, time].filter(Boolean).join(" ");
    })
    .filter(Boolean);
  return spec.join("; ").slice(0, 200);
}

function imageOf(value) {
  const first = list(value)[0];
  if (!first) return null;
  return typeof first === "string" ? first : (first.url ?? first.contentUrl ?? null);
}

function point(lat, lon) {
  const la = Number(lat);
  const lo = Number(lon);
  return Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180 && (la !== 0 || lo !== 0)
    ? { lat: Math.round(la * 1e6) / 1e6, lon: Math.round(lo * 1e6) / 1e6 }
    : null;
}

// Drops the site's name and decorations from a page title:
// "Slow Horses (TV Series 2022– ) - IMDb" → "Slow Horses";
// "Menu | Trattoria Uno" → "Menu", but on the home page
// "Trattoria Uno | Italian food in Basel" → "Trattoria Uno" (there the
// site's name is the name of the thing). `page` is the page's address.
export function cleanTitle(title, siteName = "", page = "") {
  let host = "";
  let home = false;
  try {
    const u = new URL(page);
    host = u.hostname;
    home = u.pathname === "/" || u.pathname === "";
  } catch {
    host = page;
  }
  let t = clean(title, 300).replace(/\s*⭐.*$/u, "");
  const site = [siteName, host.replace(/^www\./, "").split(".")[0]].filter((x) => x && x.length > 2).map((x) => x.toLowerCase());
  const isSite = (p) => site.some((x) => p.toLowerCase() === x || p.toLowerCase().includes(x) || x.includes(p.toLowerCase()));
  const parts = t.split(/\s+[|·•—–-]\s+/).filter(Boolean);
  if (parts.length > 1) t = home || !isSite(parts[0]) ? parts[0] : (parts.find((p) => !isSite(p)) ?? parts[0]);
  return t.replace(/\s*\((?:TV (?:Mini )?Series|TV Movie|Film)?\s*\d{4}[^)]*\)\s*$/i, "").replace(/\s*\(TV (?:Mini )?Series[^)]*\)\s*$/i, "").trim();
}

// Google Maps keeps the place in the address: /maps/place/<name>/@lat,lon
// or ...!3d<lat>!4d<lon>, or ?q=lat,lon. Returns { name, point } or null.
export function fromGoogleMaps(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, "");
  if (!/^(maps\.)?google\.[a-z.]+$/.test(host) || !(url.pathname.startsWith("/maps") || host.startsWith("maps."))) return null;
  const path = decodeURIComponent(url.pathname.replace(/\+/g, " "));
  const name = /\/maps\/place\/([^/]+)/.exec(path)?.[1]?.trim() ?? null;
  const exact = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(url.href);
  const at = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(url.href);
  const q = /^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/.exec(url.searchParams.get("q") ?? "");
  const p = exact ? point(exact[1], exact[2]) : at ? point(at[1], at[2]) : q ? point(q[1], q[2]) : null;
  if (!name && !p) return null;
  return { name: name && !/^-?\d/.test(name) ? name.slice(0, 120) : null, point: p };
}

// Everything found about the page's subject, independent of category.
export function facts(page, { url, chain = [] } = {}) {
  const base = chain.at(-1) ?? url;
  const absolute = (href) => {
    if (!href) return null;
    try {
      const u = new URL(href, base);
      return ["http:", "https:"].includes(u.protocol) ? u.toString() : null;
    } catch {
      return null;
    }
  };
  const { meta = {}, jsonLd = [], title = "", canonical = null } = page ?? {};
  const node = mainNode(jsonLd) ?? {};
  const types = typesOf(node);
  const host = (() => {
    try {
      return new URL(base).hostname;
    } catch {
      return "";
    }
  })();
  const siteName = meta["og:site_name"] ?? "";
  const maps = chain.map(fromGoogleMaps).find(Boolean) ?? fromGoogleMaps(url);

  const f = {
    types,
    ogType: (meta["og:type"] ?? "").toLowerCase(),
    // A Google Maps page that could be read is usually a consent page, so
    // the name in the link wins over the page's title.
    name: text(node.name) || maps?.name || cleanTitle(meta["og:title"] ?? meta["twitter:title"] ?? title, siteName, base) || "",
    url: absolute(canonical ?? meta["og:url"] ?? "") ?? url,
    description: clean(text(node.description) || meta["og:description"] || meta.description || "", 500),
    image: absolute(imageOf(node.image) ?? meta["og:image"] ?? meta["og:image:url"] ?? meta["twitter:image"] ?? "") ?? null,
    address: formatAddress(node.address) || clean(meta["og:street-address"] ?? ""),
    point:
      point(node.geo?.latitude, node.geo?.longitude) ??
      point(meta["place:location:latitude"] ?? meta["og:latitude"], meta["place:location:longitude"] ?? meta["og:longitude"]) ??
      maps?.point ??
      null,
    phone: text(node.telephone),
    website: absolute(text(node.url) || "") ?? null,
    hours: formatHours(node),
    cuisines: list(node.servesCuisine).flatMap((c) => text(c).split(/\s*,\s*/)).filter(Boolean),
    reservations: node.acceptsReservations,
    year: (/\b(1[89]\d\d|20\d\d)\b/.exec(text(node.startDate) || text(node.datePublished) || meta["video:release_date"] || "") ?? [])[1] ?? "",
    genres: list(node.genre).flatMap((g) => text(g).split(/\s*,\s*/)).filter(Boolean),
    seasons: Number.isInteger(Number(node.numberOfSeasons)) && Number(node.numberOfSeasons) > 0 ? String(Number(node.numberOfSeasons)) : "",
    googleMaps: !!maps,
  };
  if (f.name.length > 120) f.name = f.name.slice(0, 120).trim();
  return f;
}

// The category the page most likely belongs to, from its schema.org or
// Open Graph type; a Google Maps link or an address suggests the only
// category with a location. `categories` are loaded categories. Returns a
// category or null.
export function guessCategory(found, categories) {
  for (const c of categories) {
    const hint = CATEGORY_HINTS[c.id];
    if (hint && (found.types.some((t) => hint.types.includes(t)) || hint.og.includes(found.ogType))) return c;
  }
  if (found.googleMaps || found.address || found.point) {
    const places = categories.filter((c) => c.attributes.some((a) => a.type === "location"));
    if (places.length === 1) return places[0];
  }
  return null;
}

// ---- Filling in the form -------------------------------------------------------

const fold = (s) =>
  String(s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// Pick-list values matching the labels found (ignoring case, accents and a
// plural "s"). Returns { ids, missing } where missing are labels with no
// value, which can go in the "suggest it" field.
export function matchChoices(labels, choices = []) {
  const byLabel = new Map(choices.map((c) => [fold(c.label), c.id]));
  const ids = [];
  const missing = [];
  for (const label of labels) {
    const key = fold(label);
    const id = byLabel.get(key) ?? byLabel.get(key.replace(/s$/, "")) ?? byLabel.get(`${key}s`);
    if (id) {
      if (!ids.includes(id)) ids.push(id);
    } else if (key && !missing.some((m) => fold(m) === key)) {
      missing.push(clean(label, 60));
    }
  }
  return { ids, missing };
}

// Form values for a category from what was found, as URLSearchParams (what
// the item form reads), and the labels of the fields that were filled in.
export function toForm(category, found) {
  const data = new URLSearchParams();
  const filled = [];
  data.set("name", found.name ?? "");
  data.set("url", found.url ?? "");
  if (found.name) filled.push("Name");
  const set = (attribute, value) => {
    if (value == null || value === "") return;
    data.set(fieldName(attribute), String(value));
    filled.push(attribute.label);
  };
  for (const a of category.attributes.filter((x) => !x.derived)) {
    const key = a.id.split(".").pop();
    if (a.type === "location") {
      if (found.address || found.point) {
        data.set(fieldName(a), found.address ?? "");
        if (found.point) {
          data.set(`${fieldName(a)}:lat`, String(found.point.lat));
          data.set(`${fieldName(a)}:lon`, String(found.point.lon));
        }
        filled.push(a.label);
      }
    } else if (a.type === "choice") {
      const labels = { cuisine: found.cuisines, genres: found.genres }[key] ?? [];
      const { ids, missing } = matchChoices(labels, category.choices[a.id]);
      const use = a.multiple ? ids : ids.slice(0, 1);
      for (const id of use) data.append(fieldName(a), id);
      if (missing.length) data.set(suggestField(a), missing[0]);
      if (use.length || missing.length) filled.push(a.label);
    } else if (key === "website" && a.type === "link") {
      set(a, found.website);
    } else if (key === "phone") {
      set(a, found.phone);
    } else if (key === "opening_hours") {
      set(a, found.hours);
    } else if (key === "booking" && a.type === "boolean") {
      const r = String(found.reservations ?? "").toLowerCase();
      set(a, ["true", "yes", "1"].includes(r) ? "1" : ["false", "no", "0"].includes(r) ? "0" : "");
    } else if (key === "year" && a.type === "number") {
      set(a, found.year);
    } else if (key === "seasons" && a.type === "number") {
      set(a, found.seasons);
    }
  }
  return { data, filled };
}

// ---- All together --------------------------------------------------------------

// Scans a link: { url, found, problem }. `found` is always set (a Google
// Maps link still gives a name and point when the page can't be read);
// `problem` explains why the page couldn't be read, if it couldn't.
// A map point without an address (a Google Maps link) gets the address
// from OpenStreetMap, like dragging the pin on the form.
export async function scan(env, url) {
  const page = await fetchPage(env, url);
  const found = facts(page.error ? null : parseHtml(page.html), { url: url.toString(), chain: page.chain });
  if (found.point && !found.address) {
    try {
      found.address = (await geo.reverse(env, found.point.lat, found.point.lon))?.label?.slice(0, 300) ?? "";
    } catch {
      // The member can type it.
    }
  }
  return { url, found, problem: page.error ?? null };
}
