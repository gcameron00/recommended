// People and conversation: following members, comments on items, and saving
// items for later. See docs/plan.md, decisions.

import { nowIso } from "./lib/http.js";
import { newId } from "./lib/crypto.js";
import { isActive } from "./auth.js";
import { postingLimitMessage } from "./recommendations.js";
import { smallUrl } from "./images.js";

// ---- Following ----------------------------------------------------------------

// Following is private: only the follower sees who they follow. There are no
// follower counts (the site never rates people).

export async function isFollowing(env, followerId, followedId) {
  if (!followerId) return false;
  return !!(await env.DB.prepare("SELECT 1 FROM follows WHERE follower_id = ? AND followed_id = ?").bind(followerId, followedId).first());
}

export async function follow(env, member, followedId) {
  if (followedId === member.id) return { error: "You can't follow yourself." };
  const target = await env.DB.prepare("SELECT * FROM members WHERE id = ?").bind(followedId).first();
  if (!target || !isActive(target)) return { error: "That member doesn't exist." };
  await env.DB.prepare("INSERT OR IGNORE INTO follows (follower_id, followed_id, created_at) VALUES (?, ?, ?)")
    .bind(member.id, followedId, nowIso())
    .run();
  return {};
}

export async function unfollow(env, member, followedId) {
  await env.DB.prepare("DELETE FROM follows WHERE follower_id = ? AND followed_id = ?").bind(member.id, followedId).run();
}

// The members someone follows (active ones), by name.
export async function following(env, memberId) {
  const { results } = await env.DB.prepare(
    `SELECT m.id, m.display_name, m.photo_id, m.status, m.suspended_until, f.created_at AS followed_at
       FROM follows f JOIN members m ON m.id = f.followed_id
      WHERE f.follower_id = ? ORDER BY m.display_name COLLATE NOCASE`,
  )
    .bind(memberId)
    .all();
  return results.filter(isActive);
}

// The latest recommendations from the people a member follows, newest first.
export async function followingFeed(env, memberId, limit = 10) {
  const { results } = await env.DB.prepare(
    `SELECT r.item_id, r.member_id, r.note, r.created_at, m.display_name, m.photo_id,
            i.name AS item_name, i.category_id, c.name AS category_name,
            (SELECT im.content_type FROM images im
              WHERE im.id = i.image_id AND im.status = 'approved' AND im.r2_key IS NOT NULL) AS image_type,
            i.image_id
       FROM follows f
       JOIN recommendations r ON r.member_id = f.followed_id
       JOIN members m ON m.id = r.member_id
       JOIN items i ON i.id = r.item_id
       JOIN categories c ON c.id = i.category_id
      WHERE f.follower_id = ? AND c.archived_at IS NULL AND m.status = 'active'
      ORDER BY r.created_at DESC LIMIT ?`,
  )
    .bind(memberId, limit)
    .all();
  return results;
}

// ---- Faces ----------------------------------------------------------------------

// Adds `faces` to each item in a list: up to `limit` active members who
// recommend it, people the viewer follows first, then the most recent, each
// with their approved photo's address (or none, for their initial). With
// `onlyFollowed`, only people the viewer follows.
export async function addFaces(env, items, viewerId = null, { limit = 3, onlyFollowed = false } = {}) {
  const ids = [...new Set(items.map((i) => i.id))];
  for (const item of items) item.faces = [];
  if (!ids.length) return items;
  const { results } = await env.DB.prepare(
    `SELECT r.item_id, m.id, m.display_name, p.id AS photo_id
       FROM recommendations r JOIN members m ON m.id = r.member_id
       LEFT JOIN images p ON p.id = m.photo_id AND p.status = 'approved'
      WHERE m.status = 'active' AND r.item_id IN (SELECT value FROM json_each(?1))
        ${onlyFollowed ? "AND EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = ?2 AND f.followed_id = m.id)" : ""}
      ORDER BY EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = ?2 AND f.followed_id = m.id) DESC,
               r.created_at DESC`,
  )
    .bind(JSON.stringify(ids), viewerId ?? "")
    .all();
  const byItem = {};
  for (const r of results) {
    const list = (byItem[r.item_id] ??= []);
    if (list.length < limit) list.push({ id: r.id, display_name: r.display_name, photo: r.photo_id ? smallUrl({ id: r.photo_id }) : null });
  }
  for (const item of items) item.faces = byItem[item.id] ?? [];
  return items;
}

// ---- Comments -------------------------------------------------------------------

export const COMMENT_MAX = 1000;

export function cleanComment(value) {
  const body = String(value ?? "").replace(/\r\n/g, "\n").trim();
  if (!body) return { error: "Write something first." };
  if (body.length > COMMENT_MAX) return { error: `Keep comments under ${COMMENT_MAX} characters.` };
  return { body };
}

// Oldest first: a flat conversation, no replies.
export async function commentsFor(env, itemId) {
  const { results } = await env.DB.prepare(
    `SELECT c.*, m.display_name, m.photo_id FROM comments c JOIN members m ON m.id = c.member_id
      WHERE c.item_id = ? ORDER BY c.created_at, c.id`,
  )
    .bind(itemId)
    .all();
  return results;
}

export async function loadComment(env, id) {
  return env.DB.prepare("SELECT * FROM comments WHERE id = ?").bind(id).first();
}

// A new comment counts against the new-member posting limit.
export async function addComment(env, member, itemId, raw) {
  const { body, error } = cleanComment(raw);
  if (error) return { error };
  const limit = await postingLimitMessage(env, member);
  if (limit) return { error: limit };
  const id = newId();
  const now = nowIso();
  await env.DB.prepare("INSERT INTO comments (id, item_id, member_id, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, itemId, member.id, body, now, now)
    .run();
  return { id };
}

// Only the author edits or deletes a comment. Moderators get hide and
// remove, with an audit log, in Phase 6.
export async function editComment(env, member, comment, raw) {
  if (comment.member_id !== member.id) return { error: "Only the member who wrote it can edit it." };
  const { body, error } = cleanComment(raw);
  if (error) return { error };
  await env.DB.prepare("UPDATE comments SET body = ?, updated_at = ? WHERE id = ?").bind(body, nowIso(), comment.id).run();
  return {};
}

export async function deleteComment(env, member, comment) {
  if (comment.member_id !== member.id) return { error: "Only the member who wrote it can delete it." };
  await env.DB.prepare("DELETE FROM comments WHERE id = ?").bind(comment.id).run();
  return {};
}

// ---- Save for later ----------------------------------------------------------

export async function isSaved(env, memberId, itemId) {
  if (!memberId) return false;
  return !!(await env.DB.prepare("SELECT 1 FROM saves WHERE member_id = ? AND item_id = ?").bind(memberId, itemId).first());
}

export async function save(env, member, itemId) {
  await env.DB.prepare("INSERT OR IGNORE INTO saves (member_id, item_id, created_at) VALUES (?, ?, ?)").bind(member.id, itemId, nowIso()).run();
}

export async function unsave(env, member, itemId) {
  await env.DB.prepare("DELETE FROM saves WHERE member_id = ? AND item_id = ?").bind(member.id, itemId).run();
}

// A member's saved items, most recently saved first, with whether they have
// since recommended each one.
export async function savedItems(env, memberId) {
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.name, i.category_id, c.name AS category_name, s.created_at AS saved_at, i.image_id,
            (SELECT im.content_type FROM images im
              WHERE im.id = i.image_id AND im.status = 'approved' AND im.r2_key IS NOT NULL) AS image_type,
            (SELECT count(*) FROM recommendations r WHERE r.item_id = i.id) AS rec_count,
            EXISTS (SELECT 1 FROM recommendations r WHERE r.item_id = i.id AND r.member_id = s.member_id) AS recommended,
            (SELECT v.value FROM item_values v JOIN attributes a ON a.id = v.attribute_id
              WHERE v.item_id = i.id AND a.derived = 1 AND a.id LIKE '%.town' LIMIT 1) AS town
       FROM saves s JOIN items i ON i.id = s.item_id JOIN categories c ON c.id = i.category_id
      WHERE s.member_id = ? ORDER BY s.created_at DESC LIMIT 500`,
  )
    .bind(memberId)
    .all();
  return results;
}
