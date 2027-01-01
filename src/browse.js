// Lists of items: trending, most recommended, newest, and search with
// filters on a category's searchable attributes.
//
// Trending (docs/plan.md, decisions): recommendations from the last 28
// days, each weighted (28 - age in days) / 28, so today's counts 1 and
// older ones fade to nothing.

import { nowIso } from "./lib/http.js";

export const TRENDING_DAYS = 28;

// Columns every list needs: the item, its category, recommendation count,
// trending score, image and town (if it has one). ?1 is now. With
// `following`, ?2 is a member id and only recommendations from the people
// that member follows count, so items nobody they follow recommends drop out.
// An item's picture, for lists: only approved ones (a pending picture shows
// on the item's own page to its uploader and moderators, not in lists).
export const IMAGE_TYPE = `(SELECT im.content_type FROM images im
            WHERE im.id = i.image_id AND im.status = 'approved' AND im.r2_key IS NOT NULL)`;
export const TOWN = `(SELECT v.value FROM item_values v JOIN attributes a ON a.id = v.attribute_id
           WHERE v.item_id = i.id AND a.derived = 1 AND a.id LIKE '%.town' LIMIT 1)`;

const FOLLOWED = "AND r.member_id IN (SELECT followed_id FROM follows WHERE follower_id = ?2)";

function select(following) {
  const scope = following ? FOLLOWED : "";
  return `
  SELECT i.id, i.name, i.category_id, i.created_at, i.image_id, c.name AS category_name,
         ${IMAGE_TYPE} AS image_type,
         (SELECT r.note FROM recommendations r WHERE r.item_id = i.id AND r.note IS NOT NULL ${scope}
           ORDER BY r.created_at DESC LIMIT 1) AS top_note,
         (SELECT count(*) FROM recommendations r WHERE r.item_id = i.id ${scope}) AS rec_count,
         (SELECT COALESCE(sum((${TRENDING_DAYS}.0 - (julianday(?1) - julianday(r.created_at))) / ${TRENDING_DAYS}.0), 0)
            FROM recommendations r
           WHERE r.item_id = i.id AND julianday(?1) - julianday(r.created_at) < ${TRENDING_DAYS} ${scope}) AS trend,
         ${TOWN} AS town
    FROM items i JOIN categories c ON c.id = i.category_id
   WHERE c.archived_at IS NULL${following ? ` AND EXISTS (SELECT 1 FROM recommendations r WHERE r.item_id = i.id ${scope})` : ""}`;
}

const ORDER = {
  trending: "trend DESC, rec_count DESC, i.created_at DESC",
  recommended: "rec_count DESC, trend DESC, i.created_at DESC",
  newest: "i.created_at DESC",
  name: "i.name COLLATE NOCASE",
};
export const SORTS = { recommended: "Most recommended", trending: "Trending", newest: "Newest", name: "Name" };
export const DEFAULT_SORT = "recommended";

// A ranked list. `where` narrows it (its binds are ?4 on).
// `following` is the id of a member whose followed people
// alone count (the "only people I follow" filter), or null for everyone.
async function ranked(env, order, limit, following, where = "", extra = []) {
  const binds = [nowIso(), following ?? ""];
  const { results } = await env.DB.prepare(`${select(following)} ${where} ORDER BY ${order} LIMIT ?3`)
    .bind(...binds, limit, ...extra)
    .all();
  return results;
}

export async function trending(env, { limit = 10, following = null } = {}) {
  return (await ranked(env, ORDER.trending, limit, following)).filter((r) => r.trend > 0);
}

export async function mostRecommended(env, { limit = 10, following = null } = {}) {
  return (await ranked(env, ORDER.recommended, limit, following)).filter((r) => r.rec_count > 0);
}

export async function newest(env, { limit = 10, following = null } = {}) {
  return ranked(env, ORDER.newest, limit, following);
}

// The town a member recommends most things in (the "Around …" shelf), or
// null if they haven't recommended anything with a town.
export async function favouriteTown(env, memberId) {
  const row = await env.DB.prepare(
    `SELECT v.value AS town, count(*) AS n
       FROM recommendations r
       JOIN item_values v ON v.item_id = r.item_id
       JOIN attributes a ON a.id = v.attribute_id AND a.derived = 1 AND a.id LIKE '%.town'
      WHERE r.member_id = ?
      GROUP BY v.value ORDER BY n DESC, max(r.created_at) DESC LIMIT 1`,
  )
    .bind(memberId)
    .first();
  return row?.town ?? null;
}

// The most recommended things in a town.
export async function inTown(env, town, { limit = 10, following = null } = {}) {
  const where = `AND EXISTS (SELECT 1 FROM item_values v JOIN attributes a ON a.id = v.attribute_id
                  WHERE v.item_id = i.id AND a.derived = 1 AND a.id LIKE '%.town' AND v.value = ?4)`;
  return (await ranked(env, ORDER.recommended, limit, following, where, [town])).filter((r) => r.rec_count > 0);
}

// ---- Filters -----------------------------------------------------------------

// The filters a category offers: one per searchable attribute, with the
// values to pick from. Pick-lists offer their values; yes/no offers yes and
// no; text (such as the derived town or country) offers the values items
// actually have; numbers offer a from/to range.
export async function filtersFor(env, category) {
  const searchable = category.attributes.filter((a) => a.searchable);
  const texts = searchable.filter((a) => a.type === "text");
  const used = texts.length
    ? await env.DB.batch(
        texts.map((a) =>
          env.DB.prepare(
            `SELECT DISTINCT v.value FROM item_values v JOIN items i ON i.id = v.item_id
              WHERE v.attribute_id = ? AND i.category_id = ? ORDER BY v.value COLLATE NOCASE LIMIT 200`,
          ).bind(a.id, category.id),
        ),
      )
    : [];
  const filters = [];
  for (const a of searchable) {
    if (a.type === "choice") {
      filters.push({ attribute: a, kind: "choice", options: (category.choices[a.id] ?? []).map((c) => ({ value: c.id, label: c.label })) });
    } else if (a.type === "boolean") {
      filters.push({ attribute: a, kind: "boolean", options: [{ value: "1", label: "Yes" }, { value: "0", label: "No" }] });
    } else if (a.type === "number" || a.type === "duration") {
      filters.push({ attribute: a, kind: "range" });
    } else if (a.type === "text") {
      const { results } = used[texts.indexOf(a)];
      if (results.length) filters.push({ attribute: a, kind: "value", options: results.map((r) => ({ value: r.value, label: r.value })) });
    }
  }
  return filters;
}

// Reads the chosen filters from the page address: f:<attribute>=value
// (repeatable), and f:<attribute>:min / :max for ranges. Unknown attributes
// and values are ignored.
export function chosenFilters(filters, params) {
  const chosen = {};
  for (const f of filters) {
    const key = `f:${f.attribute.id}`;
    if (f.kind === "range") {
      const min = params.get(`${key}:min`);
      const max = params.get(`${key}:max`);
      const range = {};
      if (min !== null && min !== "" && Number.isFinite(Number(min))) range.min = Number(min);
      if (max !== null && max !== "" && Number.isFinite(Number(max))) range.max = Number(max);
      if (Object.keys(range).length) chosen[f.attribute.id] = range;
    } else {
      const allowed = new Set(f.options.map((o) => o.value));
      const values = params.getAll(key).filter((v) => allowed.has(v));
      if (values.length) chosen[f.attribute.id] = values;
    }
  }
  return chosen;
}

// Items matching a search: optional category, words in the name, filters
// (any of the chosen values within one attribute; all attributes must
// match), optionally only what people a member follows recommend, sorted.
export async function search(env, { categoryId = null, q = "", filters = [], chosen = {}, sort = "recommended", limit = 100, following = null }) {
  const where = ["1"];
  const binds = [nowIso(), following ?? ""];
  const bind = (v) => {
    binds.push(v);
    return `?${binds.length}`;
  };
  if (categoryId) where.push(`i.category_id = ${bind(categoryId)}`);
  for (const word of String(q).trim().split(/\s+/).filter(Boolean).slice(0, 8)) {
    // Not LIKE: D1 refuses LIKE patterns over 50 bytes (a pasted link).
    where.push(`instr(lower(i.name), lower(${bind(word)})) > 0`);
  }
  for (const f of filters) {
    const value = chosen[f.attribute.id];
    if (!value) continue;
    const attr = bind(f.attribute.id);
    if (f.kind === "range") {
      const parts = [];
      if (value.min !== undefined) parts.push(`CAST(v.value AS REAL) >= ${bind(value.min)}`);
      if (value.max !== undefined) parts.push(`CAST(v.value AS REAL) <= ${bind(value.max)}`);
      where.push(`EXISTS (SELECT 1 FROM item_values v WHERE v.item_id = i.id AND v.attribute_id = ${attr} AND ${parts.join(" AND ")})`);
    } else {
      const list = `SELECT value FROM json_each(${bind(JSON.stringify(value))})`;
      const several = f.kind === "choice" && f.attribute.multiple;
      where.push(
        several
          ? `EXISTS (SELECT 1 FROM item_values v, json_each(v.value) j WHERE v.item_id = i.id AND v.attribute_id = ${attr} AND j.value IN (${list}))`
          : `EXISTS (SELECT 1 FROM item_values v WHERE v.item_id = i.id AND v.attribute_id = ${attr} AND v.value IN (${list}))`,
      );
    }
  }
  const order = ORDER[sort] ?? ORDER.recommended;
  const { results } = await env.DB.prepare(`${select(following)} AND ${where.join(" AND ")} ORDER BY ${order} LIMIT ${bind(limit)}`)
    .bind(...binds)
    .all();
  return results;
}
