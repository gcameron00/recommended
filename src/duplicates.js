// Finding items that may already be on the site, so a member adding
// something can recommend the existing item instead of creating a duplicate.
//
// Within the same category, an existing item is a likely match when it has:
//   - the same link (ignoring https/www/trailing slash/query), or
//   - a similar name (after removing accents, punctuation, words like
//     "the" or "restaurant", and anything in brackets), unless both have
//     authors (books) or artists (albums) and they are clearly different:
//     different books often share a title, and many artists have a
//     "Greatest Hits", or
//   - a location within 60 metres (for places).

const SAME_PLACE_METRES = 60;
const NAME_MATCH = 0.8;
const MAX_RESULTS = 5;

// Words that don't tell items apart: articles, and generic kinds of place.
const FILLER = new Set([
  "the", "a", "an", "and", "of",
  "le", "la", "les", "l", "il", "lo", "der", "die", "das", "el",
  "restaurant", "ristorante", "trattoria", "pizzeria", "osteria", "cafe", "bar", "bistro",
  "gasthaus", "gasthof", "hotel", "beizli", "stubli", "stube",
]);

export function normaliseName(name) {
  return String(name ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !FILLER.has(w))
    .join(" ");
}

function levenshtein(a, b) {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

// How alike two names are, from 0 to 1.
export function nameSimilarity(a, b) {
  const x = normaliseName(a);
  const y = normaliseName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const cx = x.replace(/ /g, "");
  const cy = y.replace(/ /g, "");
  if (cx === cy) return 1;
  // One name contained in the other ("Kronenhalle" in "Kronenhalle Zurich").
  const [short, long] = cx.length <= cy.length ? [cx, cy] : [cy, cx];
  const contained = short.length >= 5 && long.includes(short) ? 0.85 : 0;
  // Typos and small differences.
  const spelling = 1 - levenshtein(cx, cy) / Math.max(cx.length, cy.length);
  // Same words in a different order.
  const wx = new Set(x.split(" "));
  const wy = new Set(y.split(" "));
  const shared = [...wx].filter((w) => wy.has(w)).length;
  const words = shared / new Set([...wx, ...wy]).size;
  return Math.max(contained, spelling, words);
}

export function normaliseUrl(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const path = url.pathname.replace(/\/+$/, "");
    return `${host}${path}`;
  } catch {
    return null;
  }
}

export function distanceMetres(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

// Words of a list of authors that can tell them apart: names of three
// letters or more, so initials don't count ("K. Ishiguro" and "Kazuo
// Ishiguro" share "ishiguro").
function authorWords(authors) {
  return new Set(normaliseName(authors).split(" ").filter((w) => w.length >= 3));
}

// The field that names who made a thing: a book's author, an album's
// artist. Used for the duplicate check.
export const isCreatorField = (a) => a.type === "text" && /\.(?:author|artist)$/.test(a.id);

// Whether two lists of authors may be the same people: they share a name.
// When in doubt they may (the member is only asked, never stopped).
export function sameAuthors(a, b) {
  const x = authorWords(a);
  const y = authorWords(b);
  if (!x.size || !y.size) return true;
  return [...x].some((w) => y.has(w));
}

// Items in `categoryId` that may be the same as { name, url, point, author }.
// Returns up to five { id, name, reasons, rec_count, ... }, best first.
export async function findSimilar(env, categoryId, { name, url = null, point = null, author = null }, { excludeId = null } = {}) {
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.name, i.url, i.image_id,
            (SELECT count(*) FROM recommendations r WHERE r.item_id = i.id) AS rec_count,
            (SELECT v.value FROM item_values v JOIN attributes a ON a.id = v.attribute_id
              WHERE v.item_id = i.id AND a.type = 'location' LIMIT 1) AS location,
            (SELECT v.value FROM item_values v JOIN attributes a ON a.id = v.attribute_id
              WHERE v.item_id = i.id AND a.derived = 1 AND a.id LIKE '%.town' LIMIT 1) AS town,
            (SELECT v.value FROM item_values v JOIN attributes a ON a.id = v.attribute_id
              WHERE v.item_id = i.id AND a.type = 'text' AND (a.id LIKE '%.author' OR a.id LIKE '%.artist') LIMIT 1) AS author,
            (SELECT a.id FROM item_values v JOIN attributes a ON a.id = v.attribute_id
              WHERE v.item_id = i.id AND a.type = 'text' AND (a.id LIKE '%.author' OR a.id LIKE '%.artist') LIMIT 1) AS author_field
       FROM items i WHERE i.category_id = ? ORDER BY i.created_at DESC LIMIT 2000`,
  )
    .bind(categoryId)
    .all();

  const wantUrl = url ? normaliseUrl(url) : null;
  const matches = [];
  for (const item of results) {
    if (item.id === excludeId) continue;
    const reasons = [];
    let score = 0;
    if (wantUrl && item.url && normaliseUrl(item.url) === wantUrl) {
      reasons.push("same link");
      score = Math.max(score, 1);
    }
    const similarity = nameSimilarity(name, item.name);
    if (similarity >= NAME_MATCH && (!author || !item.author || sameAuthors(author, item.author))) {
      reasons.push(similarity === 1 ? "same name" : "similar name");
      if (author && item.author) reasons.push(item.author_field.endsWith(".artist") ? "same artist" : "same author");
      score = Math.max(score, similarity);
    }
    const place = item.location ? JSON.parse(item.location) : null;
    if (point && place?.lat != null) {
      const metres = distanceMetres(point, { lat: place.lat, lon: place.lon });
      if (metres <= SAME_PLACE_METRES) {
        reasons.push("same place");
        score = Math.max(score, 0.9);
      }
    }
    if (reasons.length) matches.push({ ...item, address: place?.address ?? null, reasons, score });
  }
  return matches.sort((a, b) => b.score - a.score || b.rec_count - a.rec_count).slice(0, MAX_RESULTS);
}
