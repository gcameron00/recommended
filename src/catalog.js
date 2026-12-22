// Categories, attribute groups, attributes, pick-list values and items:
// loading them, checking submitted values, and formatting values for pages.

import { nowIso } from "./lib/http.js";
import { newId } from "./lib/crypto.js";
import * as geo from "./geo.js";

export const TYPES = {
  text: "Text",
  long_text: "Long text",
  number: "Number",
  boolean: "Yes/no",
  date: "Date",
  datetime: "Date and time",
  duration: "Duration (minutes)",
  location: "Location",
  choice: "Pick-list",
  link: "Link",
};

export function slugify(text) {
  return (
    String(text ?? "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "item"
  );
}

// A free id built from `base`, adding -2, -3… until `table` has no such id.
export async function uniqueId(db, table, base) {
  for (let i = 1; i < 100; i++) {
    const id = i === 1 ? base : `${base}-${i}`;
    if (!(await db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).bind(id).first())) return id;
  }
  return `${base}-${newId().slice(0, 8)}`;
}

// ---- Loading ---------------------------------------------------------------

export async function listCategories(db, { includeArchived = false } = {}) {
  const { results } = await db
    .prepare(
      `SELECT c.*, (SELECT count(*) FROM items i WHERE i.category_id = c.id) AS item_count,
              (SELECT group_concat(name, ' + ') FROM (
                  SELECT g.name FROM category_groups cg JOIN attribute_groups g ON g.id = cg.group_id
                   WHERE cg.category_id = c.id ORDER BY cg.position)) AS group_names,
              (SELECT group_concat(group_id, ' ') FROM (
                  SELECT cg.group_id FROM category_groups cg WHERE cg.category_id = c.id ORDER BY cg.position)) AS group_ids
         FROM categories c ${includeArchived ? "" : "WHERE c.archived_at IS NULL"}
        ORDER BY c.position, c.name`,
    )
    .all();
  return results;
}

export async function listGroups(db) {
  const { results } = await db
    .prepare(
      `SELECT g.*,
              (SELECT count(*) FROM attributes a WHERE a.group_id = g.id AND a.archived_at IS NULL) AS attribute_count,
              (SELECT group_concat(c.name, ', ') FROM category_groups cg JOIN categories c ON c.id = cg.category_id
                WHERE cg.group_id = g.id) AS used_by
         FROM attribute_groups g ORDER BY g.name`,
    )
    .all();
  return results;
}

// Pick-list values by attribute id. `current` limits them to approved,
// unarchived values (what a form offers); otherwise all values are returned,
// so items still show values that were archived later.
async function choicesFor(db, attributeIds, { current = true } = {}) {
  const byAttribute = {};
  if (!attributeIds.length) return byAttribute;
  const { results } = await db
    .prepare(
      `SELECT * FROM choice_values WHERE ${current ? "status = 'approved' AND archived_at IS NULL AND" : ""}
          attribute_id IN (SELECT value FROM json_each(?))
        ORDER BY position, label`,
    )
    .bind(JSON.stringify(attributeIds))
    .all();
  for (const c of results) (byAttribute[c.attribute_id] ??= []).push(c);
  return byAttribute;
}

// A category with everything needed to show or fill in its items: its groups
// in order, and the effective attribute list (group attributes first, then
// its own), each with this category's required/searchable settings.
export async function loadCategory(db, id) {
  const category = await db.prepare("SELECT * FROM categories WHERE id = ?").bind(id).first();
  if (!category) return null;
  const { results: groups } = await db
    .prepare(
      `SELECT g.*, cg.position AS cg_position FROM category_groups cg JOIN attribute_groups g ON g.id = cg.group_id
        WHERE cg.category_id = ? ORDER BY cg.position, g.name`,
    )
    .bind(id)
    .all();
  const { results: attributes } = await db
    .prepare(
      `SELECT a.*, COALESCE(s.required, 0) AS required, COALESCE(s.searchable, 0) AS searchable,
              g.name AS group_name, cg.position AS group_position
         FROM attributes a
         LEFT JOIN category_groups cg ON cg.group_id = a.group_id AND cg.category_id = ?
         LEFT JOIN attribute_groups g ON g.id = a.group_id
         LEFT JOIN category_attribute_settings s ON s.attribute_id = a.id AND s.category_id = ?
        WHERE a.archived_at IS NULL AND (cg.category_id IS NOT NULL OR a.category_id = ?)
        ORDER BY CASE WHEN a.group_id IS NULL THEN 1 ELSE 0 END, cg.position, a.position, a.label`,
    )
    .bind(id, id, id)
    .all();
  const choiceIds = attributes.filter((a) => a.type === "choice").map((a) => a.id);
  const choices = await choicesFor(db, choiceIds);
  const allChoices = await choicesFor(db, choiceIds, { current: false });
  return { ...category, groups, attributes, choices, allChoices };
}

export async function loadGroup(db, id) {
  const group = await db.prepare("SELECT * FROM attribute_groups WHERE id = ?").bind(id).first();
  if (!group) return null;
  const { results: attributes } = await db
    .prepare("SELECT * FROM attributes WHERE group_id = ? ORDER BY archived_at IS NOT NULL, position, label")
    .bind(id)
    .all();
  const { results: categories } = await db
    .prepare(
      "SELECT c.id, c.name FROM category_groups cg JOIN categories c ON c.id = cg.category_id WHERE cg.group_id = ? ORDER BY c.name",
    )
    .bind(id)
    .all();
  return { ...group, attributes, categories };
}

export async function loadItem(db, id) {
  const item = await db
    .prepare(
      `SELECT i.*, m.display_name AS created_by_name, m.deleted_at AS created_by_deleted FROM items i JOIN members m ON m.id = i.created_by WHERE i.id = ?`,
    )
    .bind(id)
    .first();
  if (!item) return null;
  const { results } = await db.prepare("SELECT attribute_id, value FROM item_values WHERE item_id = ?").bind(id).all();
  item.values = Object.fromEntries(results.map((r) => [r.attribute_id, r.value]));
  return item;
}

export async function listItems(db, categoryId, limit = 100) {
  const { results } = await db
    .prepare(
      `SELECT i.*, (SELECT count(*) FROM recommendations r WHERE r.item_id = i.id) AS rec_count
         FROM items i WHERE i.category_id = ? ORDER BY i.created_at DESC LIMIT ?`,
    )
    .bind(categoryId, limit)
    .all();
  return results;
}

// ---- Checking submitted values -------------------------------------------------

export const fieldName = (attribute) => `a:${attribute.id}`;

const MAX = { text: 200, long_text: 2000, location: 300, link: 500 };

function cleanLink(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && value.length <= MAX.link ? url.toString() : null;
  } catch {
    return null;
  }
}

// Turns one attribute's submitted form values into the stored text, or an
// error message. Returns { value } (null when left empty) or { error }.
export function checkValue(attribute, raw, choices = [], point = null) {
  const all = raw.map((v) => String(v).trim()).filter((v) => v !== "");
  const v = all[0] ?? "";
  if (attribute.type === "choice") {
    const allowed = new Map(choices.map((c, i) => [c.id, i]));
    const picked = [...new Set(all)];
    if (picked.some((id) => !allowed.has(id))) return { error: "Pick from the list." };
    if (!picked.length) return { value: null };
    if (!attribute.multiple) return picked.length === 1 ? { value: picked[0] } : { error: "Pick one." };
    return { value: JSON.stringify(picked.sort((a, b) => allowed.get(a) - allowed.get(b))) };
  }
  if (v === "") return { value: null };
  switch (attribute.type) {
    case "text":
    case "long_text":
      return v.length <= MAX[attribute.type] ? { value: v } : { error: `Keep it under ${MAX[attribute.type]} characters.` };
    case "number": {
      const n = Number(v);
      return Number.isFinite(n) && Math.abs(n) < 1e12 ? { value: String(n) } : { error: "Enter a number." };
    }
    case "boolean":
      return v === "1" || v === "0" ? { value: v } : { error: "Choose yes or no." };
    case "date":
      return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? { value: v } : { error: "Enter a date." };
    case "datetime":
      return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))
        ? { value: v }
        : { error: "Enter a date and time." };
    case "duration": {
      const n = Number(v);
      return Number.isInteger(n) && n >= 0 && n <= 100000 ? { value: String(n) } : { error: "Enter whole minutes." };
    }
    case "location": {
      if (v.length > MAX.location) return { error: "That address is too long." };
      // A map point comes from the address lookup on the form (lat/lon
      // fields beside the address). Without it, the point is looked up when
      // the item is saved.
      if (point && (point.lat || point.lon)) {
        if (!geo.validPoint(point.lat, point.lon)) return { error: "That map point isn't valid." };
        return { value: JSON.stringify({ address: v, lat: geo.roundCoordinate(point.lat), lon: geo.roundCoordinate(point.lon) }) };
      }
      return { value: JSON.stringify({ address: v }) };
    }
    case "link": {
      const url = cleanLink(v);
      return url ? { value: url } : { error: "Enter a web address starting with https://" };
    }
    default:
      return { error: "Unknown attribute type." };
  }
}

// Checks a whole item form against its category. `data` is a FormData.
// Returns { name, url, values, errors } where values maps attribute id to
// stored text (or null to clear), and errors maps field name to message.
export function checkItemForm(category, data) {
  const errors = {};
  const name = String(data.get("name") ?? "").replace(/\s+/g, " ").trim();
  if (!name) errors.name = "Give it a name.";
  else if (name.length > 120) errors.name = "Keep the name under 120 characters.";

  const rawUrl = String(data.get("url") ?? "").trim();
  const url = rawUrl ? cleanLink(rawUrl) : null;
  if (rawUrl && !url) errors.url = "Enter a web address starting with https://";

  const values = {};
  for (const attribute of category.attributes) {
    if (attribute.derived) continue;
    const field = fieldName(attribute);
    const point = attribute.type === "location" ? { lat: data.get(`${field}:lat`) ?? "", lon: data.get(`${field}:lon`) ?? "" } : null;
    const result = checkValue(attribute, data.getAll(field), category.choices[attribute.id], point);
    if (result.error) errors[field] = result.error;
    else if (result.value === null && attribute.required) errors[field] = "This is required.";
    else values[attribute.id] = result.value;
  }
  return { name, url, values, errors };
}

// ---- Derived values ----------------------------------------------------------

// The derived attributes that belong with a location attribute: area, town
// and country in the same group (place.location -> place.area, place.town,
// place.country), when the category has them.
function derivedFor(category, location) {
  if (!location.group_id) return {};
  const out = {};
  for (const key of ["area", "town", "country"]) {
    const a = category.attributes.find((x) => x.id === `${location.group_id}.${key}` && x.derived);
    if (a) out[key] = a.id;
  }
  return out;
}

// Fills in a location's map point (if missing) and its derived area, town
// and country, by looking the place up. Changes `values` in place. A failed
// lookup leaves the address as typed and clears the derived values, so they
// are never stale. `previous` is the item's stored values when editing:
// an unchanged location is not looked up again.
export async function fillDerived(env, category, values, previous = {}) {
  for (const location of category.attributes.filter((a) => a.type === "location" && !a.derived)) {
    if (!(location.id in values)) continue;
    const derived = derivedFor(category, location);
    const stored = values[location.id];
    const clear = () => Object.values(derived).forEach((id) => (values[id] = null));
    if (stored === null) {
      clear();
      continue;
    }
    if (stored === previous[location.id] && Object.values(derived).some((id) => previous[id])) continue;

    const place = JSON.parse(stored);
    let found = null;
    try {
      if (place.lat != null) {
        found = await geo.reverse(env, place.lat, place.lon);
      } else {
        found = (await geo.search(env, place.address))[0] ?? null;
        if (found) values[location.id] = JSON.stringify({ ...place, lat: found.lat, lon: found.lon });
      }
    } catch (err) {
      console.error("Location lookup failed", err);
    }
    if (!found) {
      clear();
      continue;
    }
    for (const [key, id] of Object.entries(derived)) values[id] = found[key] ?? null;
  }
}

// ---- Saving ------------------------------------------------------------------

// Creates or updates an item and its (non-derived) values in one batch.
export async function saveItem(db, { id = null, categoryId, name, url, values, memberId }) {
  const itemId = id ?? newId();
  const now = nowIso();
  const statements = [
    id
      ? db.prepare("UPDATE items SET name = ?, url = ?, updated_at = ? WHERE id = ?").bind(name, url, now, itemId)
      : db
          .prepare("INSERT INTO items (id, category_id, name, url, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
          .bind(itemId, categoryId, name, url, memberId, now, now),
  ];
  for (const [attributeId, value] of Object.entries(values)) {
    statements.push(
      value === null
        ? db.prepare("DELETE FROM item_values WHERE item_id = ? AND attribute_id = ?").bind(itemId, attributeId)
        : db
            .prepare(
              `INSERT INTO item_values (item_id, attribute_id, value) VALUES (?, ?, ?)
               ON CONFLICT (item_id, attribute_id) DO UPDATE SET value = excluded.value`,
            )
            .bind(itemId, attributeId, value),
    );
  }
  await db.batch(statements);
  return itemId;
}

// ---- Formatting ----------------------------------------------------------------

// The plain-text form of a stored value, for pages (callers escape it).
// Links are returned as { href, text } so the page can make them clickable.
export function displayValue(attribute, stored, choices = []) {
  if (stored == null || stored === "") return null;
  const label = (id) => choices.find((c) => c.id === id)?.label ?? null;
  switch (attribute.type) {
    case "boolean":
      return stored === "1" ? "Yes" : "No";
    case "choice": {
      const ids = attribute.multiple ? JSON.parse(stored) : [stored];
      const labels = ids.map(label).filter(Boolean);
      return labels.length ? labels.join(", ") : null;
    }
    case "duration": {
      const n = Number(stored);
      const h = Math.floor(n / 60);
      const m = n % 60;
      return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
    }
    case "datetime":
      return stored.replace("T", " ");
    case "location":
      return JSON.parse(stored).address ?? null;
    case "link":
      return { href: stored, text: stored.replace(/^https?:\/\//, "").replace(/\/$/, "") };
    default:
      return stored;
  }
}

// The map point of a stored location, or null.
export function locationPoint(stored) {
  if (!stored) return null;
  const place = JSON.parse(stored);
  return place.lat != null ? { lat: place.lat, lon: place.lon } : null;
}

// The value to put back into a form field: a string, or an array for
// several choices.
export function formValue(attribute, stored) {
  if (stored == null) return attribute.type === "choice" && attribute.multiple ? [] : "";
  if (attribute.type === "choice" && attribute.multiple) return JSON.parse(stored);
  if (attribute.type === "location") return JSON.parse(stored).address ?? "";
  return stored;
}
