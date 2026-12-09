// "Best of <year>": members pick up to 5 items in each of a few sections
// (TV shows, books, films, albums) for the current year, from items on the
// site. /best/<year> ranks each section by how many members picked an item,
// then by recommendations made that year (docs/plan.md, decisions).

import { nowIso } from "./lib/http.js";

// The sections the page shows, in order. Categories are made by
// administrators, so each section finds its category by id or name
// (lower case, letters and digits only); a section with no matching
// category says so and fills in once an administrator adds one.
export const SECTIONS = [
  { title: "TV shows", noun: "TV series", keys: ["tvseries", "tvshow", "tvshows", "tv", "television"] },
  { title: "Books", noun: "Book", keys: ["book", "books"] },
  { title: "Films", noun: "Film", keys: ["film", "films", "movie", "movies"] },
  { title: "Albums", noun: "Album", keys: ["album", "albums"] },
];

export const TOP = 5;
export const PICK_LIMIT = 5;
export const FIRST_YEAR = 2026;

const key = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

// The category for a section, or null.
export function matchCategory(section, categories) {
  return categories.find((c) => section.keys.includes(key(c.id)) || section.keys.includes(key(c.name))) ?? null;
}

// The section a category belongs to, or null (a restaurant has none).
export function sectionFor(category) {
  return SECTIONS.find((s) => matchCategory(s, [category])) ?? null;
}

// Members pick for the current year only.
export function pickYear(now = new Date()) {
  return now.getUTCFullYear();
}

// Years the page exists for: FIRST_YEAR to this year.
export function validYear(value, now = new Date()) {
  if (!/^\d{4}$/.test(value)) return null;
  const year = Number(value);
  return year >= FIRST_YEAR && year <= now.getUTCFullYear() ? year : null;
}

// The top items in one category for a year: most picked first, then most
// recommended that year (UTC), then most recommended overall, then by name.
// Items need a pick or a recommendation that year. `pickers` lists who
// picked it.
export async function topForYear(env, categoryId, year, limit = TOP) {
  const from = `${year}-01-01T00:00:00.000Z`;
  const to = `${year + 1}-01-01T00:00:00.000Z`;
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.name, i.category_id,
            (SELECT count(*) FROM best_picks p WHERE p.item_id = i.id AND p.year = ?4) AS pick_count,
            (SELECT group_concat(display_name, ', ') FROM (
                SELECT m.display_name FROM best_picks p JOIN members m ON m.id = p.member_id
                 WHERE p.item_id = i.id AND p.year = ?4 ORDER BY p.created_at)) AS pickers,
            (SELECT count(*) FROM recommendations r
              WHERE r.item_id = i.id AND r.created_at >= ?2 AND r.created_at < ?3) AS year_count,
            (SELECT count(*) FROM recommendations r WHERE r.item_id = i.id) AS rec_count
       FROM items i
      WHERE i.category_id = ?1
        AND (EXISTS (SELECT 1 FROM best_picks p WHERE p.item_id = i.id AND p.year = ?4)
             OR EXISTS (SELECT 1 FROM recommendations r
                         WHERE r.item_id = i.id AND r.created_at >= ?2 AND r.created_at < ?3))
      ORDER BY pick_count DESC, year_count DESC, rec_count DESC, i.name COLLATE NOCASE
      LIMIT ?5`,
  )
    .bind(categoryId, from, to, year, limit)
    .all();
  return results;
}

// Every section with its category (or null) and its top items.
export async function bestOf(env, categories, year) {
  return Promise.all(
    SECTIONS.map(async (section) => {
      const category = matchCategory(section, categories);
      const items = category ? await topForYear(env, category.id, year) : [];
      return { ...section, category, items };
    }),
  );
}

// ---- A member's picks --------------------------------------------------------

// A member's picks for a year, in their order: those they've placed first
// (by position), then the rest in the order picked; each with its category.
export async function memberPicks(env, memberId, year) {
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.name, i.category_id, c.name AS category_name
       FROM best_picks p JOIN items i ON i.id = p.item_id JOIN categories c ON c.id = i.category_id
      WHERE p.member_id = ? AND p.year = ?
      ORDER BY p.position IS NULL, p.position, p.created_at, i.name`,
  )
    .bind(memberId, year)
    .all();
  return results;
}

// Items a member can still add in a category: not already picked that year,
// by name. A long list is fine at this site's size.
export async function pickOptions(env, categoryId, memberId, year, limit = 500) {
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.name FROM items i
      WHERE i.category_id = ? AND NOT EXISTS (
            SELECT 1 FROM best_picks p WHERE p.item_id = i.id AND p.member_id = ? AND p.year = ?)
      ORDER BY i.name COLLATE NOCASE LIMIT ?`,
  )
    .bind(categoryId, memberId, year, limit)
    .all();
  return results;
}

export async function isPicked(env, memberId, itemId, year) {
  if (!memberId) return false;
  return !!(await env.DB.prepare("SELECT 1 FROM best_picks WHERE member_id = ? AND item_id = ? AND year = ?").bind(memberId, itemId, year).first());
}

// Picks an item for this year. Returns { error } when the item's category
// isn't in a Best of section or the member already has PICK_LIMIT picks in
// that category.
export async function pick(env, member, item, category, year = pickYear()) {
  const section = sectionFor(category);
  if (!section) return { error: `${category.name} isn't part of Best of ${year}.` };
  if (await isPicked(env, member.id, item.id, year)) return {};
  const row = await env.DB.prepare(
    `SELECT count(*) AS n FROM best_picks p JOIN items i ON i.id = p.item_id
      WHERE p.member_id = ? AND p.year = ? AND i.category_id = ?`,
  )
    .bind(member.id, year, category.id)
    .first();
  if (row.n >= PICK_LIMIT) {
    return { error: `You've already picked ${PICK_LIMIT} ${section.title.toLowerCase()} for Best of ${year}. Remove one first.` };
  }
  await env.DB.prepare("INSERT OR IGNORE INTO best_picks (member_id, item_id, year, created_at) VALUES (?, ?, ?, ?)")
    .bind(member.id, item.id, year, nowIso())
    .run();
  return {};
}

export async function unpick(env, member, itemId, year = pickYear()) {
  await env.DB.prepare("DELETE FROM best_picks WHERE member_id = ? AND item_id = ? AND year = ?").bind(member.id, itemId, year).run();
}

// Puts a member's picks in one category in the order given (item ids, their
// number one first). `ids` must be exactly their picks in that category, so
// a stale page can't drop or add one. Returns { error } otherwise.
export async function reorder(env, member, categoryId, ids, year = pickYear()) {
  const current = (await memberPicks(env, member.id, year)).filter((p) => p.category_id === categoryId).map((p) => p.id);
  const same = ids.length === current.length && new Set(ids).size === ids.length && ids.every((id) => current.includes(id));
  if (!same) return { error: "Your top 5 changed in the meantime. Try again." };
  if (!ids.length) return {};
  await env.DB.batch(
    ids.map((id, n) =>
      env.DB.prepare("UPDATE best_picks SET position = ? WHERE member_id = ? AND year = ? AND item_id = ?").bind(n + 1, member.id, year, id),
    ),
  );
  return {};
}

// Moves one pick up or down a place within its category.
export async function move(env, member, itemId, direction, year = pickYear()) {
  const picks = await memberPicks(env, member.id, year);
  const pick = picks.find((p) => p.id === itemId);
  if (!pick) return { error: "That isn't in your top 5." };
  const ids = picks.filter((p) => p.category_id === pick.category_id).map((p) => p.id);
  const from = ids.indexOf(itemId);
  const to = direction === "up" ? from - 1 : direction === "down" ? from + 1 : -1;
  if (to < 0 || to >= ids.length) return {};
  [ids[from], ids[to]] = [ids[to], ids[from]];
  return reorder(env, member, pick.category_id, ids, year);
}
