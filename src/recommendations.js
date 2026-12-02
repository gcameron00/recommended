// Recommendations: a member's endorsement of an item, with an optional note.
// One per member per item; withdrawing deletes it. Adding an item counts as
// recommending it. See docs/plan.md, decisions.

import { nowIso } from "./lib/http.js";
import { isStaff } from "./images.js";

export const NOTE_MAX = 500;

export function cleanNote(value) {
  const note = String(value ?? "").replace(/\r\n/g, "\n").trim();
  if (note.length > NOTE_MAX) return { error: `Keep the note under ${NOTE_MAX} characters.` };
  return { note: note || null };
}

// ---- New-member posting limit ----------------------------------------------

// New members (role member, joined within the new-member period) may make a
// limited number of recommendations in any 24 hours. Adding an item counts,
// as it recommends the item; editing a note doesn't. Moderators and
// administrators are never limited. Returns null if allowed, or a message.
export async function postingLimitMessage(env, member) {
  if (isStaff(member)) return null;
  const { results } = await env.DB.prepare(
    "SELECT key, value FROM settings WHERE key IN ('new_member_period_days', 'new_member_daily_posts')",
  ).all();
  const setting = Object.fromEntries(results.map((r) => [r.key, Number(r.value)]));
  const days = setting.new_member_period_days || 0;
  const perDay = setting.new_member_daily_posts ?? 0;
  if (Date.parse(member.created_at) <= Date.now() - days * 86400000) return null;

  const recent = await env.DB.prepare("SELECT count(*) AS n FROM recommendations WHERE member_id = ? AND created_at > ?")
    .bind(member.id, nowIso(-86400000))
    .first("n");
  if (recent < perDay) return null;
  return `New members can recommend up to ${perDay} ${perDay === 1 ? "thing" : "things"} a day for their first ${days} days. You can recommend more tomorrow.`;
}

// ---- Reading -------------------------------------------------------------------

export async function forItem(env, itemId) {
  const { results } = await env.DB.prepare(
    `SELECT r.*, m.display_name, m.photo_id FROM recommendations r JOIN members m ON m.id = r.member_id
      WHERE r.item_id = ? ORDER BY (r.note IS NULL), r.created_at`,
  )
    .bind(itemId)
    .all();
  return results;
}

export async function byMember(env, memberId) {
  const { results } = await env.DB.prepare(
    `SELECT r.*, i.name AS item_name, i.category_id, c.name AS category_name,
            (SELECT count(*) FROM recommendations x WHERE x.item_id = r.item_id) AS count
       FROM recommendations r JOIN items i ON i.id = r.item_id JOIN categories c ON c.id = i.category_id
      WHERE r.member_id = ? ORDER BY r.created_at DESC LIMIT 200`,
  )
    .bind(memberId)
    .all();
  return results;
}

// ---- Writing -------------------------------------------------------------------

// Adds a recommendation, or updates the note of an existing one (which
// doesn't count against the posting limit). Returns { created } or { error }.
export async function recommend(env, member, itemId, rawNote) {
  const { note, error } = cleanNote(rawNote);
  if (error) return { error };
  const existing = await env.DB.prepare("SELECT 1 FROM recommendations WHERE item_id = ? AND member_id = ?").bind(itemId, member.id).first();
  if (existing) {
    await env.DB.prepare("UPDATE recommendations SET note = ?, updated_at = ? WHERE item_id = ? AND member_id = ?")
      .bind(note, nowIso(), itemId, member.id)
      .run();
    return { created: false };
  }
  const limit = await postingLimitMessage(env, member);
  if (limit) return { error: limit };
  const now = nowIso();
  await env.DB.prepare("INSERT INTO recommendations (item_id, member_id, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
    .bind(itemId, member.id, note, now, now)
    .run();
  return { created: true };
}

export async function withdraw(env, member, itemId) {
  await env.DB.prepare("DELETE FROM recommendations WHERE item_id = ? AND member_id = ?").bind(itemId, member.id).run();
}
