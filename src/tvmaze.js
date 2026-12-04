// TV series details from TVmaze (https://www.tvmaze.com/api): free, no key,
// data under CC BY-SA. Used when scanning a link to a series, because IMDb
// refuses automatic requests and streaming guides often leave gaps. TVmaze
// allows 20 requests every 10 seconds; a scan makes at most two.

import { fetchJson } from "./lib/fetch.js";

const API = "https://api.tvmaze.com";

// "tt0944947" from an IMDb address, or from links to IMDb in a page.
export function imdbIdFrom(text) {
  return /imdb\.com\/(?:[a-z]{2}\/)?title\/(tt\d{5,10})/i.exec(String(text ?? ""))?.[1] ?? null;
}

// The IMDb id a page mentions: a link to IMDb, or else a bare id, if the
// page mentions exactly one (JustWatch keeps it in its page data, not as a
// link). Several different ids could be anything, so none is used.
export function imdbIdInPage(html) {
  const linked = imdbIdFrom(html);
  if (linked) return linked;
  const ids = new Set(String(html ?? "").match(/\btt\d{7,9}\b/g) ?? []);
  return ids.size === 1 ? [...ids][0] : null;
}

const fold = (s) =>
  String(s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// A show by IMDb id. TVmaze answers the lookup with a redirect to the show.
export async function byImdb(env, imdbId) {
  if (!/^tt\d{5,10}$/.test(imdbId ?? "")) return null;
  const show = await fetchJson(env, `${API}/lookup/shows?imdb=${imdbId}`);
  return show?.id ? withSeasons(env, show) : null;
}

// A show by name, only if the name matches exactly (ignoring case, accents
// and punctuation) and, when the year is known, it started that year.
export async function byName(env, name, year = "") {
  if (!fold(name)) return null;
  const results = await fetchJson(env, `${API}/search/shows?q=${encodeURIComponent(name)}`);
  if (!Array.isArray(results)) return null;
  const match = results
    .map((r) => r.show)
    .find((s) => s && fold(s.name) === fold(name) && (!year || String(s.premiered ?? "").startsWith(year)));
  return match ? withSeasons(env, match) : null;
}

async function withSeasons(env, show) {
  const full = await fetchJson(env, `${API}/shows/${show.id}?embed=seasons`);
  return full?.id ? full : show;
}

// What a show gives the TV series form, in the same shape as page facts.
// Seasons count those that have started (TVmaze lists announced ones too).
export function showFacts(show, today = new Date().toISOString().slice(0, 10)) {
  const seasons = (show._embedded?.seasons ?? []).filter((s) => s.premiereDate && s.premiereDate <= today).length;
  const status = { Running: "Ongoing", Ended: "Ended" }[show.status] ?? "";
  return {
    name: String(show.name ?? "").slice(0, 120),
    year: /^\d{4}/.exec(show.premiered ?? "")?.[0] ?? "",
    genres: Array.isArray(show.genres) ? show.genres : [],
    seasons: seasons ? String(seasons) : "",
    status,
    image: show.image?.original ?? show.image?.medium ?? null,
    imageFallback: show.image?.medium ?? null,
    imdbId: show.externals?.imdb ?? null,
  };
}
