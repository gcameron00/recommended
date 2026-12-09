// Moderation (Phase 6): members flag items, recommendations and comments;
// moderators and administrators close flags; every action goes into the
// audit log. See docs/idea.md (Moderation) and docs/plan.md (decisions).

import { nowIso } from "./lib/http.js";
import { newId } from "./lib/crypto.js";

export const REASONS = {
  spam: "Spam or self-promotion",
  wrong: "Wrong details or a duplicate",
  offensive: "Offensive or inappropriate",
  expired: "Expired or closed (closed down, over, or the link is dead)",
};

// "Expired or closed" only makes sense for an item.
export const REASONS_FOR = {
  item: ["spam", "wrong", "offensive", "expired"],
  recommendation: ["spam", "wrong", "offensive"],
  comment: ["spam", "wrong", "offensive"],
};

export const NOTE_MAX = 500;
export const DAILY_FLAGS = 20; // per member, to stop flag floods

const isStaff = (member) => !!member && (member.role === "moderator" || member.role === "admin");

// ---- What is being flagged -----------------------------------------------------

// The flaggable content, or null if it doesn't exist. `text` is what the
// queue shows of it.
export async function loadTarget(env, type, { itemId, targetId }) {
  const DB = env.DB;
  if (type === "item") {
    const item = await DB.prepare("SELECT id, name, created_by FROM items WHERE id = ?").bind(itemId).first();
    return item && { type, targetId: item.id, itemId: item.id, authorId: item.created_by, itemName: item.name, text: null };
  }
  if (type === "recommendation") {
    const rec = await DB.prepare(
      `SELECT r.member_id, r.note, i.id AS item_id, i.name AS item_name FROM recommendations r JOIN items i ON i.id = r.item_id
        WHERE r.item_id = ? AND r.member_id = ?`,
    )
      .bind(itemId, targetId)
      .first();
    return rec && { type, targetId: rec.member_id, itemId: rec.item_id, authorId: rec.member_id, itemName: rec.item_name, text: rec.note };
  }
  if (type === "comment") {
    const c = await DB.prepare(
      "SELECT c.id, c.member_id, c.body, i.id AS item_id, i.name AS item_name FROM comments c JOIN items i ON i.id = c.item_id WHERE c.id = ?",
    )
      .bind(targetId)
      .first();
    return c && { type, targetId: c.id, itemId: c.item_id, authorId: c.member_id, itemName: c.item_name, text: c.body };
  }
  return null;
}

// ---- Flagging ----------------------------------------------------------------------

export async function flag(env, member, target, { reason, note }) {
  if (target.authorId === member.id) return { error: "You can't report your own content. Edit or delete it instead." };
  if (!REASONS_FOR[target.type].includes(reason)) return { error: "Choose a reason." };
  const text = String(note ?? "").trim();
  if (text.length > NOTE_MAX) return { error: `Keep the details under ${NOTE_MAX} characters.` };

  const already = await env.DB.prepare(
    "SELECT 1 FROM flags WHERE target_type = ? AND target_id = ? AND item_id = ? AND flagged_by = ? AND status = 'open'",
  )
    .bind(target.type, target.targetId, target.itemId, member.id)
    .first();
  if (already) return { already: true };

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { n } = await env.DB.prepare("SELECT count(*) AS n FROM flags WHERE flagged_by = ? AND created_at > ?").bind(member.id, since).first();
  if (n >= DAILY_FLAGS) return { error: "You've reported a lot today. Try again tomorrow." };

  await env.DB.prepare(
    `INSERT INTO flags (id, target_type, target_id, item_id, author_id, reason, note, flagged_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(newId(), target.type, target.targetId, target.itemId, target.authorId, reason, text || null, member.id, nowIso())
    .run();
  return {};
}

// ---- The queue ---------------------------------------------------------------------

// Open flags, one entry per piece of content (several members may flag the
// same thing), oldest first. Flags about the viewer's own content are left
// out: no one acts on a flag about their own content.
export async function openQueue(env, viewer) {
  const { results } = await env.DB.prepare(
    `SELECT f.*, fm.display_name AS flagged_by_name, am.display_name AS author_name,
            i.name AS item_name, c.name AS category_name,
            CASE f.target_type
              WHEN 'item' THEN NULL
              WHEN 'recommendation' THEN (SELECT note FROM recommendations WHERE item_id = f.item_id AND member_id = f.target_id)
              WHEN 'comment' THEN (SELECT body FROM comments WHERE id = f.target_id)
            END AS text,
            CASE f.target_type
              WHEN 'item' THEN EXISTS (SELECT 1 FROM items WHERE id = f.item_id)
              WHEN 'recommendation' THEN EXISTS (SELECT 1 FROM recommendations WHERE item_id = f.item_id AND member_id = f.target_id)
              WHEN 'comment' THEN EXISTS (SELECT 1 FROM comments WHERE id = f.target_id)
            END AS still_there
       FROM flags f
       JOIN members fm ON fm.id = f.flagged_by
       JOIN members am ON am.id = f.author_id
       LEFT JOIN items i ON i.id = f.item_id
       LEFT JOIN categories c ON c.id = i.category_id
      WHERE f.status = 'open' AND f.author_id <> ?
      ORDER BY f.created_at, f.id`,
  )
    .bind(viewer.id)
    .all();
  const groups = new Map();
  for (const f of results) {
    const key = `${f.target_type}|${f.target_id}|${f.item_id}`;
    if (!groups.has(key)) {
      groups.set(key, {
        id: f.id, // the oldest flag stands for the group in links
        type: f.target_type,
        targetId: f.target_id,
        itemId: f.item_id,
        itemName: f.item_name,
        categoryName: f.category_name,
        authorId: f.author_id,
        authorName: f.author_name,
        text: f.text,
        stillThere: !!f.still_there,
        flags: [],
      });
    }
    groups.get(key).flags.push({ reason: f.reason, note: f.note, by: f.flagged_by_name, at: f.created_at });
  }
  return [...groups.values()];
}

export async function openCount(env, viewer) {
  const { n } = await env.DB.prepare("SELECT count(DISTINCT target_type || '|' || target_id || '|' || item_id) AS n FROM flags WHERE status = 'open' AND author_id <> ?")
    .bind(viewer.id)
    .first();
  return n;
}

// Close every open flag on the same content as `flagId`. Dismissing (no
// action needed) needs a written justification; resolving (dealt with, for
// example by editing the item) takes an optional note. Logged either way.
export async function close(env, actor, flagId, { dismiss, note }) {
  if (!isStaff(actor)) return { error: "Only moderators and administrators can do that." };
  const f = await env.DB.prepare("SELECT * FROM flags WHERE id = ?").bind(flagId).first();
  if (!f) return { notFound: true };
  if (f.status !== "open") return { error: "Someone has already dealt with that report." };
  if (f.author_id === actor.id) return { error: "That report is about your own content, so someone else must deal with it." };
  const text = String(note ?? "").trim();
  if (dismiss && !text) return { error: "Say why you're dismissing it." };
  if (text.length > NOTE_MAX) return { error: `Keep it under ${NOTE_MAX} characters.` };

  const now = nowIso();
  const { results: open } = await env.DB.prepare(
    "SELECT id, reason FROM flags WHERE target_type = ? AND target_id = ? AND item_id = ? AND status = 'open'",
  )
    .bind(f.target_type, f.target_id, f.item_id)
    .all();
  const status = dismiss ? "dismissed" : "resolved";
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE flags SET status = ?, closed_by = ?, closed_at = ?, closing_note = ?
        WHERE target_type = ? AND target_id = ? AND item_id = ? AND status = 'open'`,
    ).bind(status, actor.id, now, text || null, f.target_type, f.target_id, f.item_id),
    logStatement(env, actor, {
      action: dismiss ? "flag_dismissed" : "flag_resolved",
      targetType: f.target_type,
      targetId: f.target_id,
      itemId: f.item_id,
      memberId: f.author_id,
      note: text || null,
      details: { flags: open.length, reasons: [...new Set(open.map((r) => r.reason))] },
      at: now,
    }),
  ]);
  return { status };
}

// ---- The audit log -------------------------------------------------------------------

export const ACTIONS = {
  flag_dismissed: "Dismissed a report",
  flag_resolved: "Resolved a report",
  image_approved: "Approved an image",
  image_rejected: "Rejected an image",
  role_changed: "Changed a member's role",
  account_deleted: "Deleted their own account",
};

// A statement adding one entry, to run in the same batch as the action.
export function logStatement(env, actor, { action, targetType = null, targetId = null, itemId = null, memberId = null, note = null, details = null, at = nowIso() }) {
  return env.DB.prepare(
    `INSERT INTO moderation_log (id, actor_id, action, target_type, target_id, item_id, member_id, note, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(newId(), actor.id, action, targetType, targetId, itemId, memberId, note, details ? JSON.stringify(details) : null, at);
}

export const LOG_PAGE = 100;

// Newest first, a page at a time (`before` is the created_at of the last
// entry on the previous page).
export async function logEntries(env, { before = null } = {}) {
  const { results } = await env.DB.prepare(
    `SELECT l.*, a.display_name AS actor_name, a.role AS actor_role, m.display_name AS member_name, i.name AS item_name
       FROM moderation_log l
       JOIN members a ON a.id = l.actor_id
       LEFT JOIN members m ON m.id = l.member_id
       LEFT JOIN items i ON i.id = l.item_id
      WHERE ?1 IS NULL OR l.created_at < ?1
      ORDER BY l.created_at DESC, l.id DESC LIMIT ?2`,
  )
    .bind(before, LOG_PAGE + 1)
    .all();
  return { entries: results.slice(0, LOG_PAGE), more: results.length > LOG_PAGE };
}
