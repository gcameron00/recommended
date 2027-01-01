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
// 4. Outside lookups, per category (src/scan-rules.js): IMDb refuses
//    automatic requests, so an IMDb link is looked up on TVmaze by its IMDb
//    id, and other series pages (such as JustWatch) get their gaps filled
//    from TVmaze; Amazon refuses them too, so a book's Amazon link is looked
//    up on Open Library by the ISBN in the link.
// 5. Turn what was found into form values for a category.
//
// What is particular to each category (page types, key fields for the AI
// step, other names for pick-list values, outside lookups) is in
// src/scan-rules.js.

import { fieldName } from "./catalog.js";
import { fieldFor as suggestField } from "./suggestions.js";
import * as geo from "./geo.js";
import * as ai from "./ai-fill.js";
import { RULES, KNOWN_TYPES, LOOKUPS, choiceRules } from "./scan-rules.js";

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
      // Some sites (Letterboxd) wrap it in a CDATA comment.
      jsonLd.push(...flattenLd(JSON.parse(m[1].replace(/\/\*\s*<!\[CDATA\[\s*\*\/|\/\*\s*\]\]>\s*\*\//g, "").trim())));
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
// page names no preview image. A shop's main product image (Amazon's
// id="landingImage", with its larger copy in data-old-hires) comes first.
// Sources that aren't addresses (pieces of a script's template, such as
// Amazon's "+t.image+") are skipped.
const MAIN_IMAGE = /^(landingImage|imgBlkFront|ebooksImgBlkFront|main-?image|product-?image)$/i;
const plausibleSrc = (src) => !!src && !src.startsWith("data:") && !/["'+{}<>\s\\]/.test(src);

export function pageImages(html) {
  const out = [];
  for (const m of String(html ?? "").matchAll(/<img\b[^>]*>/gi)) {
    const a = attributes(m[0]);
    const src = plausibleSrc(a.src) ? a.src : (a.srcset ?? a["data-src"] ?? "").split(",")[0].trim().split(/\s+/)[0];
    if (!plausibleSrc(src)) continue;
    if (MAIN_IMAGE.test(a.id ?? "") || MAIN_IMAGE.test(a["data-a-image-name"] ?? "")) {
      out.unshift(plausibleSrc(a["data-old-hires"]) ? a["data-old-hires"] : src);
      continue;
    }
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

// schema.org types that point to a category are in src/scan-rules.js;
// these describe a page's subject without saying which category.
// A Winery may be a wine's producer or a place to visit: the page's wording
// (through the AI step) and the member decide, not the type.
const PLACE_TYPES = new Set(["LocalBusiness", "Place", "Organization", "Winery", ...RULES.restaurant.types]);
// What a shop sells: preferred to the shop's own Organization entry.
const PRODUCT_TYPES = new Set(["Product", "ProductGroup", "IndividualProduct", "ProductModel"]);
const WORK_TYPES = new Set(["Movie", "CreativeWork", "TVEpisode", "VideoObject", "CreativeWorkSeries"]);

// The JSON-LD object that best describes the page's subject.
function mainNode(nodes) {
  return (
    nodes.find((n) => typesOf(n).some((t) => KNOWN_TYPES.has(t))) ??
    nodes.find((n) => typesOf(n).includes("Product")) ??
    nodes.find((n) => typesOf(n).some((t) => PRODUCT_TYPES.has(t))) ??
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
  return t
    .replace(/\s*\((?:TV (?:Mini )?Series|TV Movie|Film)?\s*\d{4}[^)]*\)\s*$/i, "")
    .replace(/\s*\(TV (?:Mini )?Series[^)]*\)\s*$/i, "")
    // Wikipedia's disambiguation: "Interstellar (film)", "Dune (2021 film)".
    .replace(/\s*\((?:\d{4} )?(?:[a-z]+ )?(?:film|movie|novel|book|miniseries|TV series|series|album)\)\s*$/i, "")
    .trim();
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

  let path;
  try {
    path = decodeURIComponent(url.pathname.replace(/\+/g, " "));
  } catch {
    // A broken address, such as a link cut off inside "%C3%A9".
    return null;
  }
  const exact = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(url.href);
  const at = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(url.href);
  const text = /\/maps\/(?:place|search)\/([^/@]+)/.exec(path)?.[1] ?? url.searchParams.get("query") ?? url.searchParams.get("q") ?? "";
  const coords = /^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/.exec(text.trim());
  const p = exact ? point(exact[1], exact[2]) : at ? point(at[1], at[2]) : coords ? point(coords[1], coords[2]) : null;
  const { name, address } = splitPlace(text);
  if (!name && !p) return null;
  return { name, address, point: p };
}

const YEAR = /\b(1[5-9]\d\d|20\d\d)\b/;

// People's names from schema.org (a Person, a list, or plain text) or a
// meta tag; links (Open Graph's book:author is often a profile link) are
// left out.
function people(value) {
  return list(value)
    .map(text)
    .filter((n) => n && !/^https?:\/\//i.test(n))
    .slice(0, 4)
    .join(", ")
    .slice(0, 200);
}

// ---- Albums --------------------------------------------------------------------

// Words that name an edition rather than the album: "Abbey Road (Remastered
// 2009)", "Rumours (Super Deluxe)", "Blue - Remastered", "Hounds of Love -
// EP". "(Live)" and "(Taylor's Version)" stay: they are albums of their own.
const EDITION = /\b(?:remaster(?:ed)?|deluxe|edition|expanded|anniversary|bonus tracks?|reissue|mono|stereo|\d{4} mix|legacy)\b/i;

// An album's name without edition words, so the same album from two links
// is one item.
export function albumName(name) {
  let n = clean(name);
  for (let before = ""; before !== n; ) {
    before = n;
    n = n
      .replace(/\s+-\s+(?:EP|Single)$/i, "")
      .replace(/\s*[([]([^()[\]]*)[)\]]$/, (all, inner) => (EDITION.test(inner) ? "" : all))
      .replace(/\s+[-–]\s+([^-–]+)$/, (all, inner) => (EDITION.test(inner) ? "" : all))
      .trim();
  }
  return n || clean(name);
}

// "EP" or "single" when the page says the release is one, else "".
// Apple Music: "Name - EP", og:description "EP · 2019 · 4 Songs";
// Spotify: "Artist · EP · 2019 · 4 songs", title "Name - EP by Artist".
export function releaseKind(node, meta, title, name) {
  const type = String(node.albumReleaseType ?? "");
  const said = `${meta["og:description"] ?? ""} · ${title}`;
  if (/EPRelease$/.test(type) || /\s-\s+EP$/.test(name) || /(?:^|·)\s*EP\s*·|\bEP (?:by|von|de|di|par)\b/.test(said)) return "EP";
  if (/SingleRelease$/.test(type) || /\s-\s+Single$/.test(name) || /(?:^|·)\s*Single\s*·|\bSingle (?:by|von|de|di|par)\b/.test(said)) return "single";
  return "";
}

// The band or artist: schema.org byArtist (Apple Music), Spotify's
// description ("Fleetwood Mac · Album · 1977 · 11 songs"), or the title
// ("Rumours - Album by Fleetwood Mac | Spotify", "… Album von … – Apple Music").
function artistOf(node, meta, title) {
  const by = people(node.byArtist);
  if (by) return by;
  const spotify = /^(.+?) · (?:Album|EP|Single|Compilation) · /.exec(meta["og:description"] ?? "")?.[1];
  if (spotify) return clean(spotify).slice(0, 200);
  const named = /\b(?:Album|EP|Single) (?:by|von|de|di|par) (.+?)(?:\s+[|–-]\s+|$)/.exec(clean(title))?.[1];
  return named ? named.slice(0, 200) : "";
}

// ---- Wine ----------------------------------------------------------------------

// Words that say a product is wine, in a shop's category or a property
// (German, French, Italian and English shops).
const WINE_WORDS = /wein|wine|\bvins?\b|vino|champag|prosecco|cava\b|cr[ée]mant|sekt|spumante|ros[ée]|\bport\b|portwein|sherry|madeira|mousseux|liquoreux/i;

// A shop product's properties (schema.org additionalProperty), by name.
function property(node, pattern) {
  const p = list(node.additionalProperty).find((x) => x && typeof x === "object" && pattern.test(text(x.name)));
  return p ? text(p.value) : "";
}

// Filters in a shop's breadcrumb links (Flaschenpost:
// /wein?winetype=Rotwein, /wein?country=Italien): { winetype, country }.
function breadcrumbFilters(nodes) {
  const out = {};
  for (const crumbs of nodes.filter((n) => typesOf(n).includes("BreadcrumbList"))) {
    for (const el of list(crumbs.itemListElement)) {
      const href = typeof el?.item === "string" ? el.item : (el?.item?.["@id"] ?? el?.item?.url ?? "");
      let url;
      try {
        url = new URL(href);
      } catch {
        continue;
      }
      for (const [k, v] of url.searchParams) {
        const key = k.toLowerCase().replace(/[^a-z]/g, "");
        if (["winetype", "weintyp", "typedevin"].includes(key)) out.winetype ??= clean(v, 60);
        if (["country", "land", "pays", "paese"].includes(key)) out.country ??= clean(v, 60);
      }
    }
  }
  return out;
}

// What a shop's page says about a wine: { producer, wineType, country }.
// The producer is the product's brand, unless the brand is the shop itself
// (Denner lists its own wines as "Denner").
function wineFacts(node, meta, siteName, host, jsonLd) {
  const crumbs = breadcrumbFilters(jsonLd);
  const kind =
    property(node, /^(wine ?type|weintyp|weinart|type de vin|type of wine|tipo di vino)$/i) ||
    crumbs.winetype ||
    [meta["product:category"], text(node.category)].find((c) => c && WINE_WORDS.test(c)) ||
    "";
  const country = property(node, /^(country|land|pays|paese|herkunftsland|country of origin)$/i) || text(node.countryOfOrigin) || crumbs.country || "";
  const brand = text(node.brand) || clean(meta["product:brand"] ?? "");
  const shop = [siteName, host.replace(/^www\./, "").split(".")[0]].map((s) => s.toLowerCase().replace(/[^a-z]/g, "")).filter((s) => s.length > 2);
  const own = (b) => shop.some((s) => b.toLowerCase().replace(/[^a-z]/g, "").startsWith(s) || s.startsWith(b.toLowerCase().replace(/[^a-z]/g, "")));
  return { producer: brand && !own(brand) ? brand.slice(0, 200) : "", wineType: kind.slice(0, 60), country: country.slice(0, 60) };
}

// The series a book belongs to: schema.org isPartOf, when it is a series.
function seriesOf(node) {
  const part = list(node.isPartOf).find((p) => p && typeof p === "object" && typesOf(p).some((t) => /Series$/.test(t)));
  return part ? text(part.name).slice(0, 120) : "";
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

  // A translation's page may name the original work: that is the name.
  const original = text(node.translationOfWork?.name ?? "");
  const f = {
    types,
    ogType: (meta["og:type"] ?? "").toLowerCase(),
    // A Google Maps page that could be read is usually a consent page, so
    // the name in the link wins over the page's title.
    name: original || text(node.name) || maps?.name || cleanTitle(meta["og:title"] ?? meta["twitter:title"] ?? title, siteName, base) || "",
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
    year: (YEAR.exec(text(node.startDate) || text(node.datePublished) || text(node.dateCreated) || meta["video:release_date"] || meta["book:release_date"] || meta["music:release_date"] || "") ?? [])[1] ?? "",
    // The original title, when the page uses a translated one (JustWatch
    // in German: "Slow Horses – Ein Fall für Jackson Lamb" / "Slow Horses").
    altName: (original && text(node.name)) || (list(node.alternateName).map(text).find(Boolean) ?? ""),
    genres: list(node.genre).flatMap((g) => text(g).split(/\s*(?:,|&|\/)\s*/)).filter(Boolean),
    // Letterboxd also names the director in its Twitter card.
    director: people(node.director) || (/^directed by$/i.test(meta["twitter:label1"] ?? "") ? people(meta["twitter:data1"]) : ""),
    author: people(node.author ?? node.creator) || (types.includes("Book") || /book/.test(meta["og:type"] ?? "") ? people(meta["book:author"]) : ""),
    series: seriesOf(node),
    artist: "",
    producer: "",
    wineType: "",
    country: "",
    // "EP" or "single" for a release that isn't an album.
    release: "",
    seasons: Number.isInteger(Number(node.numberOfSeasons)) && Number(node.numberOfSeasons) > 0 ? String(Number(node.numberOfSeasons)) : "",
    status: "",
    imageFallback: null,
    // Other photos on the page, tried if the main image can't be fetched
    // (Wikipedia's og:image is the full-size original; its page has a
    // small thumbnail).
    moreImages: images.slice(0, 4).map(absolute).filter(Boolean),
    googleMaps: !!maps,
    dietary: [],
    // Whether the name came from the page's structured details (reliable)
    // or from its title (often just part of the name, such as "Brasserie").
    nameFromData: !!text(node.name),
    aiKeys: new Set(),
    aiCategory: null,
  };
  if (types.some((t) => PRODUCT_TYPES.has(t)) || f.ogType === "product") Object.assign(f, wineFacts(node, meta, siteName, host, jsonLd));
  if (types.includes("MusicAlbum") || f.ogType === "music.album") {
    f.artist = artistOf(node, meta, title);
    f.release = releaseKind(node, meta, title, f.name);
    f.name = albumName(f.name);
  }
  if (f.name.length > 120) f.name = f.name.slice(0, 120).trim();
  return f;
}

// The category the page most likely belongs to, from its schema.org or
// Open Graph type; a Google Maps link or an address suggests the only
// category with a location. `categories` are loaded categories. Returns a
// category or null.
export function guessCategory(found, categories) {
  for (const c of categories) {
    const hint = RULES[c.id];
    if (hint?.not?.(found)) continue;
    if (hint && (found.types.some((t) => hint.types.includes(t)) || hint.og.includes(found.ogType) || hint.is?.(found))) return c;
  }
  const byAi = found.aiCategory && categories.find((c) => c.id === found.aiCategory && !RULES[c.id]?.not?.(found));
  if (byAi) return byAi;
  // A winery's page with an address may still be about its wine: the
  // member chooses, unless AI read it as a place to visit.
  if ((found.googleMaps || found.address || found.point) && !found.types.includes("Winery")) {
    const places = categories.filter((c) => c.attributes.some((a) => a.type === "location"));
    if (places.length === 1) return places[0];
  }
  return null;
}

// Why a category the page looks like wasn't suggested ("It's an EP, not an
// album…"), or null.
export function notSuggested(found, categories) {
  for (const c of categories) {
    const hint = RULES[c.id];
    if (hint?.not?.(found) && hint.notWhy) return hint.notWhy(found);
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
// plural "s"), then by the pick-list's other names for its values (from
// src/scan-rules.js: "History" is another name for "Historical" for screen
// genres, but books have a History genre of their own). Returns
// { ids, missing } where missing are labels with no value, which can go in
// the "suggest it" field.
export function matchChoices(labels, choices = [], aliases = {}) {
  const byLabel = new Map(choices.map((c) => [fold(c.label), c.id]));
  const find = (key) => byLabel.get(key) ?? byLabel.get(key.replace(/s$/, "")) ?? byLabel.get(`${key}s`);
  const ids = [];
  const missing = [];
  for (const label of labels) {
    const own = fold(label);
    const key = aliases[own] ?? own;
    const id = find(own) ?? find(key);
    if (id) {
      if (!ids.includes(id)) ids.push(id);
    } else if (key && !missing.some((m) => fold(m) === own)) {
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
    opening_hours: "hours", booking: "reservations", year: "year", seasons: "seasons", author: "author", series: "series", director: "director", artist: "artist",
    producer: "producer", type: "wineType", country: "country",
  };
  // A category may tidy the name (a wine's vintage and bottle size).
  data.set("name", RULES[category.id]?.tidyName?.(found) ?? found.name ?? "");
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
        {
          cuisine: found.cuisines, dietary: found.dietary, genres: found.genres, status: found.status ? [found.status] : [],
          type: found.wineType ? [found.wineType] : [], country: found.country ? [found.country] : [],
        }[key] ?? [];
      const rules = choiceRules(a.id);
      const { ids, missing } = matchChoices(labels, category.choices[a.id], rules.aliases);
      const use = a.multiple ? ids : ids.slice(0, 1);
      const suggest = rules.suggest ? missing.slice(0, 1) : [];
      for (const id of use) data.append(fieldName(a), id);
      if (suggest.length) data.set(suggestField(a), suggest[0]);
      if (use.length || suggest.length) filled.push(a.label);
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
    } else if (["author", "series", "director", "artist", "producer"].includes(key) && a.type === "text") {
      set(a, found[key]);
    }
  }
}

// The images to try for the form, best first: the page's image, another
// source's (TVmaze, Open Library), then other photos on the page. At most
// three, so a scan never waits on many slow downloads.
export function imageCandidates(found) {
  return [...new Set([found.image, found.imageFallback, ...(found.moreImages ?? [])].filter(Boolean))].slice(0, 3);
}

// ---- All together --------------------------------------------------------------

const logKey = (lookup) => lookup.source.toLowerCase().replace(/[^a-z]/g, "");

// Scans a link: { url, found, problem, via, viaUrl, ai }. `found` is always
// set (a Google Maps link still gives a name and point when the page can't
// be read); `problem` explains why the page couldn't be read, if it
// couldn't; `via` names another source that filled things in (TVmaze, Open
// Library) and `viaUrl` links to it; `ai` says whether the AI step ran
// ("used", "failed" or "skipped").
// `categoryId` is the category the member chose, if they chose one;
// `categories` are the loaded categories, for the AI step.
export async function scan(env, url, { categoryId = null, categories = [] } = {}) {
  const log = { scan: url.hostname };
  // Ids in the link that an outside source knows (an IMDb id, an Amazon
  // link's ISBN), by lookup; lookups already asked; the one that was used.
  const ids = new Map();
  const tried = new Set();
  let via = null;
  const ask = async (lookup, found, html = "") => {
    tried.add(lookup);
    const result = await lookup.fill(env, found, { id: ids.get(lookup) ?? null, html });
    log[logKey(lookup)] = result.log;
    if (result.used) via = lookup;
  };
  const done = (found, problem, aiState) => ({ url, found, problem, via: via?.source ?? null, viaUrl: via?.sourceUrl ?? null, ai: aiState });

  // IMDb: ask the outside source first, as IMDb refuses automatic
  // requests. Something it doesn't know (a film) falls through to reading
  // the page. Amazon is read first (readFirst), then asked about.
  for (const lookup of LOOKUPS) {
    const id = lookup.idFrom(url.href);
    if (!id) continue;
    ids.set(lookup, id);
    if (lookup.readFirst) continue;
    const found = facts(null, { url: url.toString() });
    if (lookup.tidyUrl) found.url = lookup.tidyUrl(id);
    await ask(lookup, found);
    if (via) {
      console.log(JSON.stringify({ ...log, ok: true, lookup: lookup.source }));
      return done(found, null, "skipped");
    }
  }

  const page = await fetchPage(env, url);
  const parsed = page.error ? null : parseHtml(page.html);
  const found = facts(parsed, { url: url.toString(), chain: page.chain });

  // A short link (or any redirect) may lead to IMDb or Amazon: the id is in
  // the chain.
  for (const lookup of LOOKUPS) {
    if (!ids.has(lookup)) {
      const id = page.chain.map(lookup.idFrom).find(Boolean);
      if (id) ids.set(lookup, id);
    }
    if (ids.has(lookup) && lookup.tidyUrl && found.url === url.toString()) found.url = lookup.tidyUrl(ids.get(lookup));
  }

  // Outside sources fill the gaps their category's pages leave.
  const lookupStep = async () => {
    for (const lookup of LOOKUPS) {
      if (!tried.has(lookup) && lookup.wants(found, { categoryId, id: ids.get(lookup) ?? null })) await ask(lookup, found, page.html ?? "");
    }
  };
  await lookupStep();
  // A link the outside source didn't know, on a page that says nothing:
  // the likely kind (an IMDb title TVmaze doesn't know is a film).
  for (const [lookup] of ids) {
    if (lookup !== via && lookup.unknownType && tried.has(lookup) && !found.types.length && !found.nameFromData) found.types.push(lookup.unknownType);
  }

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
      // A page the AI recognised (as a series, say) gets that category's
      // outside details too.
      await lookupStep();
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

  // A link an outside source should have known, on a site that gave
  // nothing (IMDb and Amazon refuse automatic requests), says why.
  const unknown = [...ids.keys()].find((lookup) => lookup !== via);
  // A page that couldn't be read but whose link an outside source knew
  // (Amazon refusing, Open Library filling in) isn't a problem to report.
  const problem = unknown && (page.error || !found.name) ? unknown.problem : via && ids.has(via) ? null : (page.error ?? null);
  // One line per scan in Workers Logs, to see which sites work. Only hosts,
  // never full links.
  console.log(
    JSON.stringify({
      ...log, ok: !page.error || !!found.name, problem, via: via?.source ?? null, ai: aiState, aiFilled: [...found.aiKeys],
      types: found.types.slice(0, 3), chain: page.chain.map((u) => new URL(u).hostname),
    }),
  );
  return done(found, problem, aiState);
}
