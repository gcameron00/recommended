// The daily clean-up: deletes what the site no longer needs. A Cron Trigger
// runs it in production (wrangler.toml); an administrator can run it at any
// time from /admin/settings, which is also how to check it in a Preview.

import { nowIso } from "./lib/http.js";
import { deleteFiles } from "./images.js";

const DAY = 24 * 60 * 60 * 1000;
export const IMAGE_DAYS = 3; // time to finish a form an image was uploaded for
const IMAGES_A_RUN = 500; // the store deletes up to 1,000 files at once: two each

// Returns how many of each were deleted. Safe to run at any time, and again.
export async function cleanUp(env) {
  const yesterday = nowIso(-DAY);
  const [codes, sessions, ...times] = await env.DB.batch([
    // Codes hold an email address, and a name for people joining. The limit
    // on codes looks back an hour, so these no longer count.
    env.DB.prepare("DELETE FROM login_codes WHERE expires_at <= ?").bind(yesterday),
    env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(nowIso()),
    // The daily limits look back a day.
    env.DB.prepare("DELETE FROM feedback_sent WHERE sent_at <= ?").bind(yesterday),
    env.DB.prepare("DELETE FROM daily_actions WHERE used_at <= ?").bind(yesterday),
  ]);
  return {
    codes: codes.meta.changes,
    sessions: sessions.meta.changes,
    times: times.reduce((n, r) => n + r.meta.changes, 0),
    images: await unusedImages(env),
  };
}

// Images on no item or profile, left over from forms that were never sent.
// They are first marked removed, then their files deleted, and only then is
// the file's name forgotten: if deleting fails, the next run tries again.
async function unusedImages(env) {
  await env.DB.prepare(
    `UPDATE images SET status = 'removed'
      WHERE status IN ('approved', 'pending') AND created_at <= ?
        AND id NOT IN (SELECT image_id FROM items WHERE image_id IS NOT NULL)
        AND id NOT IN (SELECT photo_id FROM members WHERE photo_id IS NOT NULL)`,
  )
    .bind(nowIso(-IMAGE_DAYS * DAY))
    .run();
  const { results } = await env.DB.prepare("SELECT id, r2_key FROM images WHERE status = 'removed' AND r2_key IS NOT NULL LIMIT ?")
    .bind(IMAGES_A_RUN)
    .all();
  if (!results.length) return 0;
  await deleteFiles(env, ...results);
  await env.DB.prepare("UPDATE images SET r2_key = NULL WHERE status = 'removed' AND id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(results.map((i) => i.id)))
    .run();
  return results.length;
}
