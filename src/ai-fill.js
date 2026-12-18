// URL scanning, the AI step (Phase 5, part 2): when a page's own details
// leave gaps (no structured data, a title that's only part of the name, no
// category), Workers AI reads the page's visible text and fills them in.
// It only fills blanks; the member checks everything before saving, and the
// form says which fields came from AI. See docs/plan.md, decisions.
//
// Model: Llama 3.3 70B (fp8, fast) in JSON mode. Zero data retention. Only
// the public page's text is sent, never anything about the member.

import { RULES } from "./scan-rules.js";

export const AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

const fold = (s) =>
  String(s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const blank = (v) => v == null || v === "" || (Array.isArray(v) && !v.length);

// The fields that matter most for each kind of category (src/scan-rules.js;
// for a category made in Admin, guessed from its fields). A page missing any
// of them (or one that doesn't say what it is) gets the AI step.
function keyFields(category) {
  if (!category) return null;
  if (RULES[category.id]?.aiKeys) return RULES[category.id].aiKeys;
  if (category.attributes.some((a) => a.type === "location")) return RULES.restaurant.aiKeys;
  if (category.attributes.some((a) => a.id.endsWith(".author"))) return RULES.book.aiKeys;
  if (category.attributes.some((a) => a.id.endsWith(".artist"))) return RULES.album.aiKeys;
  if (category.attributes.some((a) => a.id.endsWith(".producer"))) return RULES.wine.aiKeys;
  if (category.attributes.some((a) => a.id.endsWith(".director"))) return RULES.film.aiKeys;
  if (category.attributes.some((a) => a.id.endsWith(".year"))) return RULES["tv-series"].aiKeys;
  return [];
}

export function needsAi(found, category) {
  const fields = keyFields(category);
  if (!fields) return true;
  return !found.nameFromData || fields.some((k) => blank(found[k]));
}

// Pick-list labels by kind, to steer the model towards existing values.
function labels(categories, suffix) {
  const out = new Set();
  for (const c of categories) {
    for (const a of c.attributes.filter((x) => x.type === "choice" && x.id.endsWith(suffix))) {
      for (const v of c.choices[a.id] ?? []) out.add(v.label);
    }
  }
  return [...out];
}

// The answer's shape: the category and name, then every category's own
// fields (src/scan-rules.js), whichever categories the site has: a category
// made in Admin uses the same field names.
function schema(categories) {
  const properties = {
    category: { type: "string", enum: [...categories.map((c) => c.id), "none"] },
    name: { type: "string" },
  };
  for (const r of Object.values(RULES)) Object.assign(properties, r.ai?.fields ?? {});
  return { type: "object", properties, required: Object.keys(properties) };
}

function prompt(categories) {
  const kinds = categories.map((c) => `- ${c.id}: ${c.name}${c.description ? ` (${c.description})` : ""}`).join("\n");
  const cuisines = labels(categories, ".cuisine");
  const dietary = labels(categories, ".dietary");
  const genres = labels(categories, ".genres");
  return `You read one web page for a site where people recommend things, and fill in facts about the one thing the page is about.

Rules:
- Use only what the page says. Never guess or use outside knowledge. Leave a field empty ("" or []) or "unknown" when the page doesn't say.
- category: which of these the thing is, or "none" if it is none of them:
${kinds}
- name: the thing's full name as it calls itself (for example "Brasserie Les Trois Rois", not just "Brasserie"). No slogans or site names.
${Object.values(RULES)
  .map((r) => r.ai?.prompt)
  .filter(Boolean)
  .join("\n")}
- cuisine, dietary, genres: in English. Prefer these values where they fit: cuisine: ${cuisines.join(", ") || "any"}; dietary: ${dietary.join(", ") || "any"}; genres: ${genres.join(", ") || "any"}. Use another value only if none fits.
Answer in JSON only.`;
}

// The AI's answer, checked: plain strings of sensible length, a four-digit
// year, a whole number of seasons, http(s) website, known category.
function checked(answer, categories) {
  const a = typeof answer === "string" ? JSON.parse(answer) : answer;
  if (!a || typeof a !== "object") return null;
  const s = (v, max = 200) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const list = (v) => (Array.isArray(v) ? v.map((x) => s(x, 60)).filter(Boolean).slice(0, 8) : []);
  const seasons = Number(s(a.seasons));
  let website = s(a.website, 500);
  try {
    if (!["http:", "https:"].includes(new URL(website).protocol)) website = "";
  } catch {
    website = "";
  }
  return {
    category: categories.some((c) => c.id === a.category) ? a.category : null,
    name: s(a.name, 120),
    address: s(a.address, 300),
    phone: s(a.phone, 40),
    website,
    hours: s(a.opening_hours, 200),
    cuisines: list(a.cuisine),
    dietary: list(a.dietary),
    reservations: a.booking_advised === "yes" ? "true" : "",
    year: /^(1[5-9]\d\d|20\d\d)$/.test(s(a.year)) ? s(a.year) : "",
    seasons: Number.isInteger(seasons) && seasons > 0 && seasons < 200 ? String(seasons) : "",
    status: { ongoing: "Ongoing", ended: "Ended" }[a.status] ?? "",
    genres: list(a.genres),
    author: s(a.author, 200),
    director: s(a.director, 200),
    artist: s(a.artist, 200),
    producer: s(a.producer, 200),
    wineType: a.wine_type && a.wine_type !== "unknown" ? s(a.wine_type, 40) : "",
    country: s(a.country, 60),
    series: s(a.series, 120),
  };
}

// Asks the model about a page. Returns the checked answer, or null if the
// AI is unavailable or answers badly (the scan carries on without it).
export async function ask(env, { url, title, text, categories }) {
  if (!env.AI || !text) return null;
  const result = await env.AI.run(AI_MODEL, {
    messages: [
      { role: "system", content: prompt(categories) },
      { role: "user", content: `Address: ${url}\nTitle: ${title}\n\nPage text:\n${text}` },
    ],
    response_format: { type: "json_schema", json_schema: schema(categories) },
    max_tokens: 600,
    temperature: 0,
  });
  return checked(result?.response ?? result, categories);
}

// Fills the blanks in `found` from the AI's answer and records which keys
// it filled in found.aiKeys. A name taken from the page's title gives way to
// a fuller one that contains it ("Brasserie" → "Brasserie Les Trois Rois").
export function apply(found, answer) {
  if (!answer) return;
  found.aiCategory = answer.category;
  const longer = answer.name && fold(answer.name) !== fold(found.name) && fold(answer.name).includes(fold(found.name));
  if (answer.name && (blank(found.name) || (!found.nameFromData && longer))) {
    found.name = answer.name;
    found.aiKeys.add("name");
  }
  for (const key of ["address", "phone", "website", "hours", "cuisines", "dietary", "reservations", "year", "seasons", "status", "genres", "author", "series", "director", "artist", "producer", "wineType", "country"]) {
    if (blank(found[key]) && !blank(answer[key])) {
      found[key] = answer[key];
      found.aiKeys.add(key);
    }
  }
}
