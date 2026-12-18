// Book details from Open Library (https://openlibrary.org/developers/api):
// free, no key, data under CC0. Used only for links that can't be read:
// Amazon refuses automatic requests, but a print book's Amazon link carries
// its ISBN-10 (/dp/<ISBN>). One request a scan; covers come from
// covers.openlibrary.org.

import { fetchJson } from "./lib/fetch.js";

const API = "https://openlibrary.org";
const COVERS = "https://covers.openlibrary.org";

// An ISBN-10 with a valid check digit (Amazon's ids for anything that isn't
// a print book start with "B0" and fail this).
export function validIsbn10(value) {
  const s = String(value ?? "").toUpperCase();
  if (!/^\d{9}[\dX]$/.test(s)) return false;
  const sum = [...s].reduce((total, ch, i) => total + (ch === "X" ? 10 : Number(ch)) * (10 - i), 0);
  return sum % 11 === 0;
}

// The ISBN-10 in an Amazon product link, on any Amazon shop:
//   amazon.de/<title>/dp/3453421604, amazon.com/dp/0141439602?ref=...,
//   amazon.co.uk/gp/product/0141439602, .../exec/obidos/ASIN/0141439602
export function isbnFromAmazon(href) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (!/(^|\.)amazon\.(com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(url.hostname)) return null;
  const id = /\/(?:dp|gp\/product|exec\/obidos\/ASIN|gp\/aw\/d)\/([0-9X]{10})(?:[/?]|$)/i.exec(url.pathname + "/")?.[1]?.toUpperCase();
  return id && validIsbn10(id) ? id : null;
}

// The authors on an Amazon product page, from its byline: each contributor
// is a link followed by their role, "Kazuo Ishiguro (Author), Hermann
// Stiehl (Translator)". Only authors are kept (in English, German, French,
// Italian and Spanish). Returns "" when the page has no byline.
const AUTHOR_ROLE = /^(author|autor|autorin|auteur|autrice|autore|autrice|autora)$/i;

export function amazonAuthors(html) {
  const byline = /id="bylineInfo"[\s\S]{0,8000}?Format/i.exec(String(html ?? ""))?.[0] ?? "";
  const names = [];
  for (const m of byline.matchAll(/<a\b[^>]*>([^<]{2,100})<\/a>\s*<span class="contribution"[^>]*>\s*<span[^>]*>\s*\(([^)]+)\)/gi)) {
    const name = m[1].replace(/\s+/g, " ").trim();
    const roles = m[2].split(/\s*,\s*/);
    if (roles.some((r) => AUTHOR_ROLE.test(r)) && !names.includes(name)) names.push(name);
  }
  return names.slice(0, 4).join(", ").slice(0, 200);
}

// Names Open Library uses when it doesn't know the author ("Varios" is
// Spanish for "various"): no author at all, for the member to fill in.
const NO_AUTHOR = new Set([
  "various", "various authors", "varios", "varios autores", "autores varios", "vari", "autori vari", "aa vv", "aavv", "vv aa",
  "divers", "divers auteurs", "collectif", "diverse", "diverse autoren", "verschiedene", "verschiedene autoren", "unknown", "n a",
]);
const realAuthor = (name) => !NO_AUTHOR.has(String(name).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]+/g, " ").trim());

// The book (Open Library's "work": all its editions and translations) an
// ISBN belongs to, or null.
export async function byIsbn(env, isbn) {
  if (!/^[\dX]{10}$|^\d{13}$/.test(isbn ?? "")) return null;
  const fields = "key,title,author_name,first_publish_year,subject,cover_i";
  const body = await fetchJson(env, `${API}/search.json?isbn=${isbn}&fields=${fields}&limit=1`);
  const doc = body?.docs?.[0];
  return doc?.title ? doc : null;
}

// Subjects that are about the book's setting rather than its kind, when the
// book is a novel: a historical novel is "History" too in library terms.
const NON_FICTION = /^(history|science|travel|biography|biographies|autobiography|memoirs?)$/i;

// What a book gives the Book form, in the same shape as page facts. The
// title is the work's, which is the original title even when the ISBN is a
// translation's. Subjects are library headings: they only fill the genres
// they match, and are never offered as new genres.
export function bookFacts(doc) {
  const subjects = (Array.isArray(doc.subject) ? doc.subject : []).map(String).slice(0, 60);
  const fiction = subjects.some((s) => /\bfiction\b/i.test(s) && !/non-?fiction/i.test(s));
  return {
    name: String(doc.title ?? "").slice(0, 120),
    author: (Array.isArray(doc.author_name) ? doc.author_name : []).filter(realAuthor).slice(0, 4).join(", ").slice(0, 200),
    year: /^(1[5-9]\d\d|20\d\d)$/.test(String(doc.first_publish_year ?? "")) ? String(doc.first_publish_year) : "",
    genres: subjects.filter((s) => !(fiction && NON_FICTION.test(s.trim()))),
    image: Number.isInteger(doc.cover_i) && doc.cover_i > 0 ? `${COVERS}/b/id/${doc.cover_i}-L.jpg` : null,
    imageFallback: Number.isInteger(doc.cover_i) && doc.cover_i > 0 ? `${COVERS}/b/id/${doc.cover_i}-M.jpg` : null,
  };
}
