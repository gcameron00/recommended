// URL scanning (Phase 5): a member pastes a link and the site fills in the
// add form from the page's own details. The member always checks the form
// before anything is saved. See docs/plan.md, decisions.
//
// 1. Fetch the page safely: http(s) on the usual ports, public hosts only,
//    a few redirects, a time limit and a size limit.
// 2. Read what the page says about itself: <title>, Open Graph and other
//    <meta> tags, the canonical link, and schema.org JSON-LD.
// 3. Google Maps links carry the place name and map point (or a search for
//    the place) in the address itself, so they work even when the page
//    can't be read.
// 4. TV series: IMDb refuses automatic requests, so an IMDb link is looked
//    up on TVmaze by its IMDb id; other series pages (such as JustWatch)
//    get their gaps filled from TVmaze.
// 5. Turn what was found into form values for a category.

import { fieldName } from "./catalog.js";
import { fieldFor as suggestField } from "./suggestions.js";
import * as geo from "./geo.js";
import * as tvmaze from "./tvmaze.js";
import * as ai from "./ai-fill.js";

export { fetchableUrl, fetchPage, fetchImage, MAX_IMAGE_BYTES } from "./lib/fetch.js";
import { fetchPage, MAX_HTML_BYTES } from "./lib/fetch.js";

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
  return { title, meta, canonical, jsonLd, text: visibleText(head), images: pageImages(head) };
}

// The words a visitor sees: scripts, styles, navigation chrome and tags
// removed, blocks on their own lines, limited in length (for the AI step).
export const TEXT_LIMIT = 8000;

export function visibleText(html) {
  return decodeEntities(
    String(html ?? "")
      .replace(/<(script|style|noscript|svg|template|iframe)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(br|p|div|li|h[1-6]|tr|section|article|header|footer|dt|dd|address)\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\u00a0\u2028]+/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 1)
    .join("\n")
    .slice(0, TEXT_LIMIT);
}

// Photos on the page, in order: <img> sources (or the first srcset entry),
// leaving out logos, icons, tracking pixels, SVGs and GIFs. Used when the
// page names no preview image.
export function pageImages(html) {
  const out = [];
  for (const m of String(html ?? "").matchAll(/<img\b[^>]*>/gi)) {
    const a = attributes(m[0]);
    const src = a.src && !a.src.startsWith("data:") ? a.src : (a.srcset ?? a["data-src"] ?? "").split(",")[0].trim().split(/\s+/)[0];
    if (!src || src.startsWith("data:")) continue;
    const hint = `${src} ${a.alt ?? ""} ${a.class ?? ""}`.toLowerCase();
    if (/logo|icon|sprite|avatar|badge|pixel|spacer|placeholder|flag|\.svg|\.gif/.test(hint)) continue;
    if ((Number(a.width) && Number(a.width) < 200) || (Number(a.height) && Number(a.height) < 150)) continue;
    out.push(src);
    if (out.length >= 10) break;
  }
  return out;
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

// "Name, Street 5, 4051 Basel" → { name, address }. A text without a
// comma is just a name.
function splitPlace(text) {
  const t = clean(text, 300);
  if (!t || /^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/.test(t)) return { name: null, address: "" };
  const i = t.indexOf(",");
  return i < 0 ? { name: t.slice(0, 120), address: "" } : { name: t.slice(0, i).trim().slice(0, 120), address: t.slice(i + 1).trim() };
}

// Google keeps the place in the link. The forms seen so far:
//   /maps/place/<name>/@lat,lon,17z/data=...!3d<lat>!4d<lon>
//   /maps/search/<text>/@lat,lon  and  /maps/search/?api=1&query=<text>
//   /maps/place/?q=<text>, /maps?q=<text or lat,lon>, maps.google.ch/?q=...
//   google.com/search?q=<name, address> (where share.google links lead)
// Returns { name, address, point } or null.
export function fromGoogleMaps(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, "");
  if (!/^(maps\.)?google\.[a-z.]+$/.test(host)) return null;
  const isMaps = url.pathname.startsWith("/maps") || host.startsWith("maps.");
  const isSearch = url.pathname === "/search" && url.searchParams.has("q");
  if (!isMaps && !isSearch) return null;

  const path = decodeURIComponent(url.pathname.replace(/\+/g, " "));
  const exact = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(url.href);
  const at = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(url.href);
  const text = /\/maps\/(?:place|search)\/([^/@]+)/.exec(path)?.[1] ?? url.searchParams.get("query") ?? url.searchParams.get("q") ?? "";
  const coords = /^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/.exec(text.trim());
  const p = exact ? point(exact[1], exact[2]) : at ? point(at[1], at[2]) : coords ? point(coords[1], coords[2]) : null;
  const { name, address } = splitPlace(text);
  if (!name && !p) return null;
  return { name, address, point: p };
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
  const { meta = {}, jsonLd = [], title = "", canonical = null, images = [] } = page ?? {};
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
    image: absolute(imageOf(node.image) ?? meta["og:image"] ?? meta["og:image:url"] ?? meta["twitter:image"] ?? "") ?? absolute(images[0]) ?? null,
    address: formatAddress(node.address) || clean(meta["og:street-address"] ?? "") || maps?.address || "",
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
    year: (/\b(1[89]\d\d|20\d\d)\b/.exec(text(node.startDate) || text(node.datePublished) || text(node.dateCreated) || meta["video:release_date"] || "") ?? [])[1] ?? "",
    // The original title, when the page uses a translated one (JustWatch
    // in German: "Slow Horses – Ein Fall für Jackson Lamb" / "Slow Horses").
    altName: list(node.alternateName).map(text).find(Boolean) ?? "",
    genres: list(node.genre).flatMap((g) => text(g).split(/\s*(?:,|&|\/)\s*/)).filter(Boolean),
    seasons: Number.isInteger(Number(node.numberOfSeasons)) && Number(node.numberOfSeasons) > 0 ? String(Number(node.numberOfSeasons)) : "",
    status: "",
    imageFallback: null,
    googleMaps: !!maps,
    dietary: [],
    // Whether the name came from the page's structured details (reliable)
    // or from its title (often just part of the name, such as "Brasserie").
    nameFromData: !!text(node.name),
    aiKeys: new Set(),
    aiCategory: null,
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
  const byAi = found.aiCategory && categories.find((c) => c.id === found.aiCategory);
  if (byAi) return byAi;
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
// Other names for the same value, as other sites write them.
// German ones too: JustWatch and others serve Swiss visitors in German.
const ALIASES = {
  history: "historical", "sci fi": "science fiction", scifi: "science fiction", running: "ongoing", "returning series": "ongoing",
  krimi: "crime", komodie: "comedy", dokumentation: "documentary", dokumentarfilm: "documentary", geschichte: "historical",
  historie: "historical", romantik: "romance", liebesfilm: "romance", abenteuer: "action", "reality tv": "reality", zeichentrick: "animation",
  italienisch: "italian", schweizerisch: "swiss", franzosisch: "french", spanisch: "spanish", griechisch: "greek", indisch: "indian",
  chinesisch: "chinese", japanisch: "japanese", koreanisch: "korean", mexikanisch: "mexican", amerikanisch: "american", britisch: "british",
  "fisch meeresfruchte": "seafood", meeresfruchte: "seafood",
};

export function matchChoices(labels, choices = []) {
  const byLabel = new Map(choices.map((c) => [fold(c.label), c.id]));
  const ids = [];
  const missing = [];
  for (const label of labels) {
    const key = ALIASES[fold(label)] ?? fold(label);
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
  // Labels of fields the AI step filled from the page's text.
  const aiFilled = [];
  const aiKeys = found.aiKeys ?? new Set();
  const SOURCE = {
    cuisine: "cuisines", dietary: "dietary", genres: "genres", status: "status", website: "website", phone: "phone",
    opening_hours: "hours", booking: "reservations", year: "year", seasons: "seasons",
  };
  data.set("name", found.name ?? "");
  data.set("url", found.url ?? "");
  if (found.name) filled.push("Name");
  if (found.name && aiKeys.has("name")) aiFilled.push("Name");
  const set = (attribute, value) => {
    if (value == null || value === "") return;
    data.set(fieldName(attribute), String(value));
    filled.push(attribute.label);
  };
  for (const a of category.attributes.filter((x) => !x.derived)) {
    const key = a.id.split(".").pop();
    const before = filled.length;
    const source = a.type === "location" ? "address" : SOURCE[key];
    try {
      fillOne(a, key);
    } finally {
      if (filled.length > before && source && aiKeys.has(source)) aiFilled.push(a.label);
    }
  }
  return { data, filled, aiFilled };

  function fillOne(a, key) {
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
      const labels =
        { cuisine: found.cuisines, dietary: found.dietary, genres: found.genres, status: found.status ? [found.status] : [] }[key] ?? [];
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
}

// ---- All together --------------------------------------------------------------

const TV_FIELDS = ["year", "genres", "seasons", "status", "image"];
const blank = (v) => v == null || v === "" || (Array.isArray(v) && !v.length);

// Fills the blanks in `found` from a TVmaze show. Returns true if it did.
function fillFromShow(found, show) {
  const tv = tvmaze.showFacts(show);
  let used = false;
  // A translated title gives way to the original one, when TVmaze confirms
  // it: "Slow Horses – Ein Fall für Jackson Lamb" becomes "Slow Horses".
  if (found.altName && fold(found.altName) === fold(tv.name) && fold(found.name) !== fold(tv.name)) {
    found.name = found.altName;
    used = true;
  }
  for (const key of ["name", ...TV_FIELDS, "imageFallback"]) {
    // TVmaze's structured data beats what AI read from the page.
    if ((blank(found[key]) || found.aiKeys.has(key)) && !blank(tv[key])) {
      found[key] = tv[key];
      found.aiKeys.delete(key);
      if (key !== "imageFallback") used = true;
    }
  }
  if (!found.types.includes("TVSeries")) found.types.push("TVSeries");
  return used;
}

// Scans a link: { url, found, problem, via, ai }. `found` is always set (a
// Google Maps link still gives a name and point when the page can't be
// read); `problem` explains why the page couldn't be read, if it couldn't;
// `via` names another source that filled things in (TVmaze); `ai` says
// whether the AI step ran ("used", "failed" or "skipped").
// `categoryId` is the category the member chose, if they chose one;
// `categories` are the loaded categories, for the AI step.
export async function scan(env, url, { categoryId = null, categories = [] } = {}) {
  const log = { scan: url.hostname };

  // IMDb: ask TVmaze first. A film, or a series TVmaze doesn't know, falls
  // through to reading the page.
  let imdbId = tvmaze.imdbIdFrom(url.href);
  if (imdbId) {
    const show = await tvmaze.byImdb(env, imdbId).catch(() => null);
    log.tvmaze = show ? "found" : "not found";
    if (show) {
      const found = facts(null, { url: url.toString() });
      found.url = `https://www.imdb.com/title/${imdbId}/`;
      fillFromShow(found, show);
      console.log(JSON.stringify({ ...log, ok: true, imdb: true }));
      return { url, found, problem: null, via: "TVmaze", ai: "skipped" };
    }
  }

  const page = await fetchPage(env, url);
  const parsed = page.error ? null : parseHtml(page.html);
  const found = facts(parsed, { url: url.toString(), chain: page.chain });
  let via = null;

  // A short link (or any redirect) may lead to IMDb: its id is in the chain.
  if (!imdbId) imdbId = page.chain.map(tvmaze.imdbIdFrom).find(Boolean) ?? null;
  if (imdbId) found.url = found.url === url.toString() ? `https://www.imdb.com/title/${imdbId}/` : found.url;

  let triedTvmaze = false;
  const tvmazeStep = async () => {
    const tvLike =
      categoryId === "tv-series" || found.aiCategory === "tv-series" || found.types.includes("TVSeries") || found.ogType === "video.tv_show" || !!imdbId;
    if (triedTvmaze || !tvLike || !TV_FIELDS.some((k) => blank(found[k]) || found.aiKeys.has(k))) return;
    triedTvmaze = true;
    const id = imdbId ?? tvmaze.imdbIdInPage(page.html);
    let show = id ? await tvmaze.byImdb(env, id).catch(() => null) : null;
    for (const name of [found.name, found.altName]) {
      if (show || !name) continue;
      show = await tvmaze.byName(env, name, found.year).catch(() => null);
    }
    log.tvmaze = `${show ? "found" : "not found"}${id ? " by IMDb id" : " by name"}`;
    if (show && fillFromShow(found, show)) via = "TVmaze";
  };
  await tvmazeStep();

  // AI: only for a page that could be read, has some text, and leaves the
  // category or a key field unknown.
  let aiState = "skipped";
  if (parsed && parsed.text.length >= 100 && categories.length) {
    const pre = categoryId ? categories.find((c) => c.id === categoryId) : guessCategory(found, categories);
    if (ai.needsAi(found, pre ?? null)) {
      try {
        const answer = await ai.ask(env, { url: url.toString(), title: parsed.title, text: parsed.text, categories });
        ai.apply(found, answer);
        aiState = answer ? "used" : "failed";
      } catch (err) {
        console.error("AI fill failed", err?.message ?? err);
        aiState = "failed";
      }
      // A page the AI recognised as a series gets TVmaze's details too.
      await tvmazeStep();
    }
  }

  // Places: a pin without an address gets the address from OpenStreetMap,
  // and an address without a pin gets the pin, as on the form.
  try {
    if (found.point && !found.address) {
      found.address = (await geo.reverse(env, found.point.lat, found.point.lon))?.label?.slice(0, 300) ?? "";
    } else if (found.address && !found.point) {
      const hit = (await geo.search(env, found.address))[0];
      if (hit) found.point = { lat: hit.lat, lon: hit.lon };
    }
  } catch {
    // The member can use "Find on map".
  }

  const problem = page.error ? (imdbId ? "IMDb doesn't let other sites read its pages, and TVmaze doesn't know this one." : page.error) : null;
  // One line per scan in Workers Logs, to see which sites work. Only hosts,
  // never full links.
  console.log(
    JSON.stringify({
      ...log, ok: !page.error || !!found.name, problem, via, ai: aiState, aiFilled: [...found.aiKeys],
      types: found.types.slice(0, 3), chain: page.chain.map((u) => new URL(u).hostname),
    }),
  );
  return { url, found, problem, via, ai: aiState };
}
