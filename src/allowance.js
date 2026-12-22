// Daily limits on what costs money to run: reading a link and uploading an
// image can each call AI. For every member, whatever their role: this guards
// against a runaway script or a stolen login, so it is far above normal use.

import { nowIso } from "./lib/http.js";

export const DAILY = { scan: 50, upload: 50 };
const DAY = 24 * 60 * 60 * 1000;

// Uses one of a member's `kind` for the day. Returns false when none are
// left. The INSERT itself checks the limit, so requests sent at the same
// moment can't get past it.
export async function use(env, member, kind) {
  const since = nowIso(-DAY);
  const [, inserted] = await env.DB.batch([
    env.DB.prepare("DELETE FROM daily_actions WHERE used_at <= ?").bind(since),
    env.DB.prepare(
      `INSERT INTO daily_actions (member_id, kind, used_at)
       SELECT ?1, ?2, ?3
        WHERE (SELECT count(*) FROM daily_actions WHERE member_id = ?1 AND kind = ?2 AND used_at > ?4) < ?5`,
    ).bind(member.id, kind, nowIso(), since, DAILY[kind]),
  ]);
  return inserted.meta.changes > 0;
}
