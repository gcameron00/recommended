// Address lookup through OpenStreetMap's Nominatim service.
//
// The browser never calls Nominatim directly: it asks this Worker, which
// identifies the site (Nominatim's usage policy), caches answers for 30 days,
// and keeps visitors' details away from a third party.
// https://operations.osmfoundation.org/policies/nominatim/

const NOMINATIM = "https://nominatim.openstreetmap.org";
const USER_AGENT = "GoodShout/1.0 (+https://goodshout.club)";
const CACHE_SECONDS = 30 * 24 * 60 * 60;
const LANGUAGES = "en,de,fr,it";

// The fetch to use: tests set env.GEO_FETCH to a fake.
const fetcher = (env) => env.GEO_FETCH ?? fetch;

async function nominatim(env, path, params) {
  const query = new URLSearchParams({ format: "jsonv2", addressdetails: "1", "accept-language": LANGUAGES, ...params });
  const url = `${NOMINATIM}${path}?${query}`;
  // Cached under the site's own domain (Cloudflare's cache is per zone).
  // The cache is a nicety: any error with it is ignored.
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const cacheKey = new Request(`https://goodshout.club/__geo-cache${path}?${query}`);
  try {
    const cached = cache && (await cache.match(cacheKey));
    if (cached) return await cached.json();
  } catch {}

  const res = await fetcher(env)(url, { headers: { "User-Agent": USER_AGENT, Referer: "https://goodshout.club/" } });
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  const body = await res.json();
  try {
    if (cache) {
      await cache.put(
        cacheKey,
        new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json", "Cache-Control": `max-age=${CACHE_SECONDS}` } }),
      );
    }
  } catch {}
  return body;
}

// The derived values the site keeps for a place. "Area" is the region
// (canton, state), which suits browsing and regional editions.
export function placeDetails(result) {
  const a = result?.address ?? {};
  return {
    town: a.city ?? a.town ?? a.village ?? a.municipality ?? a.hamlet ?? null,
    area: a.state ?? a.region ?? a.county ?? null,
    country: a.country ?? null,
  };
}

const round = (n) => Math.round(Number(n) * 1e6) / 1e6;

function toPlace(r) {
  return { label: r.display_name, lat: round(r.lat), lon: round(r.lon), ...placeDetails(r) };
}

// Up to five places matching an address.
export async function search(env, query) {
  const results = await nominatim(env, "/search", { q: query, limit: "5" });
  return results.map(toPlace);
}

// The place at a point (when a member drags the pin).
export async function reverse(env, lat, lon) {
  const result = await nominatim(env, "/reverse", { lat: String(round(lat)), lon: String(round(lon)), zoom: "18" });
  return result && !result.error ? toPlace(result) : null;
}

export function validPoint(lat, lon) {
  const la = Number(lat);
  const lo = Number(lon);
  return lat !== "" && lon !== "" && lat != null && lon != null && Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180;
}

export { round as roundCoordinate };
