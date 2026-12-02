// Members suggesting pick-list values (docs/idea.md, Pick-lists). On an item
// form a member can type a value that's missing from a pick-list. If it
// already exists it's simply picked; otherwise it waits for an
// administrator, and approving it adds it to the list and to the item.

import { newId } from "./lib/crypto.js";

export const fieldFor = (attribute) => `suggest:${attribute.id}`;
const MAX = 60;

const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, MAX);

// Before saving: suggestions that match an existing (approved, current)
// value are picked straight away, by adding them to `values`. Returns the
// suggestions that are genuinely new, as [{ attribute, label }].
export function applySuggestions(category, data, values) {
  const pending = [];
  for (const attribute of category.attributes.filter((a) => a.type === "choice" && !a.derived)) {
    const label = clean(data.get(fieldFor(attribute)));
    if (!label) continue;
    const match = (category.choices[attribute.id] ?? []).find((c) => c.label.toLowerCase() === label.toLowerCase());
    if (!match) {
      pending.push({ attribute, label });
      continue;
    }
    if (attribute.multiple) {
      const current = values[attribute.id] ? JSON.parse(values[attribute.id]) : [];
      if (!current.includes(match.id)) values[attribute.id] = JSON.stringify([...current, match.id]);
    } else if (!values[attribute.id]) {
      values[attribute.id] = match.id;
    }
  }
  return pending;
}

// After saving: records new suggestions for the item (once per label).
export async function record(env, member, itemId, pending) {
  for (const { attribute, label } of pending) {
    await env.DB.prepare(
      `INSERT INTO choice_values (id, attribute_id, label, position, status, suggested_by, suggested_item_id)
       VALUES (?, ?, ?, 0, 'suggested', ?, ?)
       ON CONFLICT DO NOTHING`,
    )
      .bind(newId(), attribute.id, label, member.id, itemId)
      .run();
  }
}

export async function pendingList(env) {
  const { results } = await env.DB.prepare(
    `SELECT cv.*, a.label AS attribute_label, a.multiple, m.display_name AS suggested_by_name,
            i.name AS item_name, COALESCE(g.name, c.name) AS owner_name
       FROM choice_values cv
       JOIN attributes a ON a.id = cv.attribute_id
       LEFT JOIN attribute_groups g ON g.id = a.group_id
       LEFT JOIN categories c ON c.id = a.category_id
       LEFT JOIN members m ON m.id = cv.suggested_by
       LEFT JOIN items i ON i.id = cv.suggested_item_id
      WHERE cv.status = 'suggested' ORDER BY cv.created_at`,
  ).all();
  return results;
}

export async function pendingCount(env) {
  return env.DB.prepare("SELECT count(*) AS n FROM choice_values WHERE status = 'suggested'").first("n");
}

// Approving adds the value to the end of the list and to the item it was
// suggested for. Rejecting just marks it rejected.
export async function decide(env, id, approve) {
  const s = await env.DB.prepare(
    "SELECT cv.*, a.multiple FROM choice_values cv JOIN attributes a ON a.id = cv.attribute_id WHERE cv.id = ? AND cv.status = 'suggested'",
  )
    .bind(id)
    .first();
  if (!s) return false;
  if (!approve) {
    await env.DB.prepare("UPDATE choice_values SET status = 'rejected' WHERE id = ?").bind(id).run();
    return true;
  }
  const position = await env.DB.prepare("SELECT COALESCE(max(position), 0) + 1 AS p FROM choice_values WHERE attribute_id = ?")
    .bind(s.attribute_id)
    .first("p");
  const statements = [env.DB.prepare("UPDATE choice_values SET status = 'approved', position = ? WHERE id = ?").bind(position, id)];
  if (s.suggested_item_id) {
    const current = await env.DB.prepare("SELECT value FROM item_values WHERE item_id = ? AND attribute_id = ?")
      .bind(s.suggested_item_id, s.attribute_id)
      .first("value");
    let value = null;
    if (s.multiple) {
      const list = current ? JSON.parse(current) : [];
      if (!list.includes(id)) value = JSON.stringify([...list, id]);
    } else if (!current) {
      value = id;
    }
    if (value) {
      statements.push(
        env.DB.prepare(
          `INSERT INTO item_values (item_id, attribute_id, value) VALUES (?, ?, ?)
           ON CONFLICT (item_id, attribute_id) DO UPDATE SET value = excluded.value`,
        ).bind(s.suggested_item_id, s.attribute_id, value),
      );
    }
  }
  await env.DB.batch(statements);
  return true;
}
