// A member's own data: what the site holds about them, a copy of it to
// download, and deleting their account (docs/plan.md, Phase 7, "Account
// deletion").

import { nowIso } from "./lib/http.js";
import { imageUrl, deleteFiles } from "./images.js";
import { logStatement } from "./moderation.js";

export const FORMER_MEMBER = "Former member";

// How many of each thing the site holds for this member, for "Your data".
export async function summary(env, memberId) {
  const count = (sql) => env.DB.prepare(sql).bind(memberId).first("n");
  const [recommendations, itemsAdded, comments, saves, following, picks, images, reports, invites, sessions] = await Promise.all([
    count("SELECT count(*) AS n FROM recommendations WHERE member_id = ?"),
    count("SELECT count(*) AS n FROM items WHERE created_by = ?"),
    count("SELECT count(*) AS n FROM comments WHERE member_id = ?"),
    count("SELECT count(*) AS n FROM saves WHERE member_id = ?"),
    count("SELECT count(*) AS n FROM follows WHERE follower_id = ?"),
    count("SELECT count(*) AS n FROM best_picks WHERE member_id = ?"),
    count("SELECT count(*) AS n FROM images WHERE uploaded_by = ? AND status IN ('approved', 'pending')"),
    count("SELECT count(*) AS n FROM flags WHERE flagged_by = ?"),
    count("SELECT count(*) AS n FROM invites WHERE created_by = ?"),
    count("SELECT count(*) AS n FROM sessions WHERE member_id = ? AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"),
  ]);
  return { recommendations, itemsAdded, comments, saves, following, picks, images, reports, invites, sessions };
}

// Everything the site holds about a member, as one JSON-ready object.
// Secrets (session and code hashes) are left out, and so is who reported
// the member's content: other members' identities aren't the member's data.
export async function exportData(env, member, origin) {
  const all = async (sql, ...binds) => (await env.DB.prepare(sql).bind(...binds).all()).results;
  const id = member.id;
  const invitedBy = member.invited_by
    ? await env.DB.prepare("SELECT display_name FROM members WHERE id = ?").bind(member.invited_by).first("display_name")
    : null;
  const photo = member.photo_id ? await env.DB.prepare("SELECT * FROM images WHERE id = ?").bind(member.photo_id).first() : null;
  const [recommendations, itemsAdded, comments, saves, following, picks, images, sessions, reports, suggestions, invites, moderation, feedbackSent, dailyActions] =
    await Promise.all([
      all(
        `SELECT i.name AS item, c.name AS category, i.id AS item_id, r.note, r.created_at, r.updated_at
           FROM recommendations r JOIN items i ON i.id = r.item_id JOIN categories c ON c.id = i.category_id
          WHERE r.member_id = ? ORDER BY r.created_at`,
        id,
      ),
      all(
        `SELECT i.id AS item_id, i.name, c.name AS category, i.url, i.created_at
           FROM items i JOIN categories c ON c.id = i.category_id WHERE i.created_by = ? ORDER BY i.created_at`,
        id,
      ),
      all(
        `SELECT i.name AS item, cm.item_id, cm.body, cm.created_at, cm.updated_at
           FROM comments cm JOIN items i ON i.id = cm.item_id WHERE cm.member_id = ? ORDER BY cm.created_at`,
        id,
      ),
      all("SELECT i.name AS item, s.item_id, s.created_at FROM saves s JOIN items i ON i.id = s.item_id WHERE s.member_id = ? ORDER BY s.created_at", id),
      all(
        `SELECT m.display_name AS member, f.followed_id AS member_id, f.created_at
           FROM follows f JOIN members m ON m.id = f.followed_id WHERE f.follower_id = ? ORDER BY f.created_at`,
        id,
      ),
      all(
        `SELECT b.year, c.name AS category, i.name AS item, b.item_id, b.position, b.created_at
           FROM best_picks b JOIN items i ON i.id = b.item_id JOIN categories c ON c.id = i.category_id
          WHERE b.member_id = ? ORDER BY b.year, c.name, b.position, b.created_at`,
        id,
      ),
      all("SELECT id, content_type, bytes, status, r2_key, created_at FROM images WHERE uploaded_by = ? ORDER BY created_at", id),
      all("SELECT created_at, last_seen_at, expires_at FROM sessions WHERE member_id = ? ORDER BY created_at", id),
      all(
        `SELECT target_type, target_id, item_id, reason, note, status, created_at, closed_at
           FROM flags WHERE flagged_by = ? ORDER BY created_at`,
        id,
      ),
      all(
        `SELECT a.label AS list, cv.label AS value, cv.status, cv.created_at
           FROM choice_values cv JOIN attributes a ON a.id = cv.attribute_id WHERE cv.suggested_by = ? ORDER BY cv.created_at`,
        id,
      ),
      all(
        `SELECT i.note, i.created_at, i.expires_at, i.used_at, i.revoked_at, u.display_name AS used_by
           FROM invites i LEFT JOIN members u ON u.id = i.used_by WHERE i.created_by = ? ORDER BY i.created_at`,
        id,
      ),
      // Moderation of the member or their content, without who did it.
      all("SELECT action, target_type, item_id, created_at FROM moderation_log WHERE member_id = ? AND actor_id <> ? ORDER BY created_at", id, id),
      // Only when feedback was sent, kept a day; the feedback itself isn't here.
      all("SELECT sent_at FROM feedback_sent WHERE member_id = ? ORDER BY sent_at", id),
      all("SELECT kind, used_at FROM daily_actions WHERE member_id = ? ORDER BY used_at", id),
    ]);
  const link = (path) => `${origin}${path}`;
  return {
    about: "Everything Good Shout holds about you, as of the date below. See /privacy.",
    exported_at: nowIso(),
    profile: {
      id,
      email: member.email,
      display_name: member.display_name,
      bio: member.bio,
      photo: photo?.r2_key ? link(imageUrl(photo)) : null,
      role: member.role,
      status: member.status,
      suspended_until: member.suspended_until,
      invited_by: invitedBy,
      member_since: member.created_at,
      last_login_at: member.last_login_at,
      public_page: link(`/members/${id}`),
    },
    recommendations: recommendations.map((r) => ({ ...r, link: link(`/items/${r.item_id}`) })),
    items_added: itemsAdded.map((r) => ({ ...r, link: link(`/items/${r.item_id}`) })),
    comments,
    saved_for_later: saves,
    following,
    top_picks: picks,
    images: images.map(({ r2_key, ...img }) => ({
      ...img,
      link: r2_key && (img.status === "approved" || img.status === "pending") ? link(imageUrl(img)) : null,
    })),
    logins: sessions,
    reports_made: reports,
    suggestions_made: suggestions,
    invites_created: invites,
    moderation_about_you: moderation,
    feedback_sent_in_last_day: feedbackSent,
    links_read_and_images_uploaded_in_last_day: dailyActions,
  };
}

// Whether this member may delete their account now: the last administrator
// can't, or nobody would be left to run the site.
export async function canDelete(env, member) {
  if (member.role !== "admin") return { ok: true };
  const others = await env.DB.prepare("SELECT count(*) AS n FROM members WHERE role = 'admin' AND deleted_at IS NULL AND id <> ?")
    .bind(member.id)
    .first("n");
  return others ? { ok: true } : { error: "You're the only administrator. Make someone else an administrator first, then delete your account." };
}

// Deletes an account. Their recommendations, comments, saved items, follows
// (both ways), top picks, profile photo, unused images, logins, open reports,
// feedback, link and upload times and unused invites go. Items they added stay, with their images, credited
// to a former member. The members row is kept as an anonymous tombstone so
// closed reports, suggestions and the audit log keep their meaning.
export async function deleteAccount(env, member) {
  const id = member.id;
  const now = nowIso();
  // Images that nothing else uses: their profile photo, and uploads not on
  // any item (pending ones, or left over from forms never sent).
  const { results: unused } = await env.DB.prepare(
    `SELECT id, r2_key FROM images
      WHERE uploaded_by = ?1 AND r2_key IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM items WHERE image_id = images.id)`,
  )
    .bind(id)
    .all();
  const unusedIds = JSON.stringify(unused.map((i) => i.id));
  await env.DB.batch([
    env.DB.prepare("DELETE FROM recommendations WHERE member_id = ?").bind(id),
    env.DB.prepare("DELETE FROM comments WHERE member_id = ?").bind(id),
    env.DB.prepare("DELETE FROM saves WHERE member_id = ?").bind(id),
    env.DB.prepare("DELETE FROM follows WHERE follower_id = ?1 OR followed_id = ?1").bind(id),
    env.DB.prepare("DELETE FROM best_picks WHERE member_id = ?").bind(id),
    env.DB.prepare("DELETE FROM sessions WHERE member_id = ?").bind(id),
    env.DB.prepare("DELETE FROM login_codes WHERE email = ?").bind(member.email),
    env.DB.prepare("DELETE FROM flags WHERE flagged_by = ? AND status = 'open'").bind(id),
    env.DB.prepare("DELETE FROM feedback_sent WHERE member_id = ?").bind(id),
    env.DB.prepare("DELETE FROM daily_actions WHERE member_id = ?").bind(id),
    // Invites name the person they were for: unused ones are withdrawn, and
    // every note is cleared.
    env.DB.prepare("UPDATE invites SET revoked_at = ?2 WHERE created_by = ?1 AND used_at IS NULL AND revoked_at IS NULL").bind(id, now),
    env.DB.prepare("UPDATE invites SET note = NULL WHERE created_by = ?").bind(id),
    env.DB.prepare("UPDATE images SET status = 'removed', r2_key = NULL WHERE id IN (SELECT value FROM json_each(?))").bind(unusedIds),
    env.DB.prepare(
      `UPDATE members SET email = ?2, display_name = ?3, bio = NULL, photo_id = NULL, photo_key = NULL, invited_by = NULL,
              last_login_at = NULL, role = 'member', deleted_at = ?4 WHERE id = ?1`,
    ).bind(id, `deleted-${id}@deleted.invalid`, FORMER_MEMBER, now),
    logStatement(env, member, { action: "account_deleted", targetType: "member", targetId: id, memberId: id, at: now }),
  ]);
  for (const image of unused) await deleteFiles(env, image);
}
