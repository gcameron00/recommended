// Film details from Wikipedia (free, no key; text CC BY-SA), for film links
// whose pages can't be read (Letterboxd refuses Cloudflare's servers).
// Page summaries are tried first, by title (they follow redirects, so
// "Amelie (film)" gives "Amélie"):
//   https://en.wikipedia.org/api/rest_v1/page/summary/Dune_(2021_film)
// gives { type, title, description: "Film by Denis Villeneuve", thumbnail,
// originalimage }. Only if no title fits is the title search asked, as it
// limits anonymous requests far more strictly:
//   https://en.wikipedia.org/w/rest.php/v1/search/page?q=1917%20film&limit=8
// Only a page Wikipedia describes as a film, with the same name (and year,
// when known), is used. At most four requests.

import { fetchJson } from "./lib/fetch.js";

const API = "https://en.wikipedia.org/api/rest_v1/page/summary/";
const SEARCH = "https://en.wikipedia.org/w/rest.php/v1/search/page";

// What a summary gives the Film form, or null if it isn't about a film.
//   "1993 drama film directed by James Ivory", "Film by Denis Villeneuve",
//   "2001 French romantic comedy film by Jean-Pierre Jeunet"
export function filmFacts(summary) {
  if (!summary || summary.type !== "standard") return null;
  const description = String(summary.description ?? "");
  if (!/\bfilm\b/i.test(description) || /\bfilm (?:series|franchise|director|actor|actress|studio)\b/i.test(description)) return null;
  const year = /^(1[89]\d\d|20\d\d)\b/.exec(description)?.[1] ?? /\((1[89]\d\d|20\d\d)\b[^)]*film\)$/.exec(summary.title ?? "")?.[1] ?? "";
  const director = /\bfilm\b.*?\b(?:directed )?by (.+)$/i.exec(description)?.[1]?.trim() ?? "";
  // A poster on English Wikipedia is small; a large original (a free photo)
  // is too big to store, so its thumbnail is used instead.
  const original = summary.originalimage;
  const small = original?.source && original.width <= 1500 && original.height <= 2200;
  const image = (small ? original.source : summary.thumbnail?.source) ?? null;
  return {
    name: String(summary.title ?? "").replace(/\s*\((?:\d{4} )?(?:[a-z]+ )?film\)$/i, "").slice(0, 120),
    year,
    director: director.replace(/\band\b/g, ",").replace(/\s*,\s*,?\s*/g, ", ").slice(0, 200),
    image,
    imageFallback: image === summary.thumbnail?.source ? null : (summary.thumbnail?.source ?? null),
    url: summary.content_urls?.desktop?.page ?? null,
  };
}

const fold = (v) =>
  String(v ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// The search result that is this film: same name once "(film)" is dropped,
// described as a film, and from the same year when the year is known (a
// remake has the same name).
export function pickFilm(pages, name, year = "") {
  for (const page of Array.isArray(pages) ? pages : []) {
    const facts = filmFacts({ type: "standard", title: page.title, description: page.description });
    if (!facts || fold(facts.name) !== fold(name)) continue;
    if (year && facts.year && facts.year !== year) continue;
    return page.key;
  }
  return null;
}

// Wikipedia page titles to try for a film, most specific first.
export function filmTitles(name, year = "") {
  const n = String(name ?? "").trim();
  return n ? [year ? `${n} (${year} film)` : null, `${n} (film)`, n].filter(Boolean) : [];
}

const fits = (facts, name, year) => !!facts && fold(facts.name) === fold(name) && (!year || !facts.year || facts.year === year);
const summary = (env, title) => fetchJson(env, API + encodeURIComponent(title.replace(/ /g, "_")));

// The film's details, or null.
export async function film(env, name, year = "") {
  for (const title of filmTitles(name, year)) {
    const facts = filmFacts(await summary(env, title));
    if (fits(facts, name, year)) return facts;
  }
  if (!String(name ?? "").trim()) return null;
  const q = encodeURIComponent(`${name} ${year} film`.replace(/\s+/g, " ").trim());
  const key = pickFilm((await fetchJson(env, `${SEARCH}?q=${q}&limit=8`))?.pages, name, year);
  if (!key) return null;
  const facts = filmFacts(await summary(env, key));
  return fits(facts, name, year) ? facts : null;
}
