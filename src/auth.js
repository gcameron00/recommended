// Sessions and one-time login codes.

import { cookies, nowIso } from "./lib/http.js";
import { randomToken, randomCode, sha256, newId } from "./lib/crypto.js";

export const SESSION_COOKIE = "__Host-session";
const SESSION_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;
const TOUCH_AFTER_MS = 60 * 60 * 1000; // update last_seen_at at most hourly

export const CODE_MINUTES = 10;
export const CODE_MAX_ATTEMPTS = 5;
export const CODES_PER_HOUR = 5;

// ---- Sessions --------------------------------------------------------------

export async function createSession(env, memberId) {
  const token = randomToken();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO sessions (token_hash, member_id, expires_at) VALUES (?, ?, ?)").bind(
      await sha256(token),
      memberId,
      nowIso(SESSION_DAYS * DAY),
    ),
    env.DB.prepare("UPDATE members SET last_login_at = ? WHERE id = ?").bind(nowIso(), memberId),
  ]);
  return sessionCookie(token, SESSION_DAYS * 24 * 60 * 60);
}

export function sessionCookie(token, maxAgeSeconds) {
  return `${SESSION_COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export const clearSessionCookie = () => sessionCookie("", 0);

// The logged-in member for this request, or null. Suspended members and
// expired sessions count as logged out.
export async function currentMember(request, env) {
  const token = cookies(request)[SESSION_COOKIE];
  if (!token || !env.DB) return null;
  const tokenHash = await sha256(token);
  const row = await env.DB.prepare(
    `SELECT m.*, s.last_seen_at AS session_last_seen, s.token_hash AS session_hash
       FROM sessions s JOIN members m ON m.id = s.member_id
      WHERE s.token_hash = ? AND s.expires_at > ?`,
  )
    .bind(tokenHash, nowIso())
    .first();
  if (!row || !isActive(row)) return null;

  if (Date.parse(row.session_last_seen) < Date.now() - TOUCH_AFTER_MS) {
    await env.DB.prepare("UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?").bind(nowIso(), tokenHash).run();
  }
  return row;
}

export function isActive(member) {
  if (member.deleted_at) return false;
  if (member.status === "active") return true;
  return member.status === "suspended" && member.suspended_until != null && member.suspended_until <= nowIso();
}

export async function endSession(env, sessionHash) {
  await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(sessionHash).run();
}

export async function endAllSessions(env, memberId) {
  await env.DB.prepare("DELETE FROM sessions WHERE member_id = ?").bind(memberId).run();
}

// ---- One-time codes --------------------------------------------------------

// Every reason a code is refused gets the same answer: "wrong", "expired" and
// "too many tries" would show that a code was sent, so that the address
// belongs to a member.
const CODE_REFUSED = `That code didn't work. Check it and try again, or ask for a new one: a code lasts ${CODE_MINUTES} minutes and stops working after ${CODE_MAX_ATTEMPTS} wrong tries.`;

// Creates a code for an email address, unless too many were requested in the
// last hour. Returns the plain code (to send) or null when rate limited. The
// limit is checked by the INSERT itself, so requests sent at the same moment
// can't get past it.
export async function issueCode(env, { email, purpose, inviteId = null, displayName = null }) {
  const code = randomCode();
  const id = newId();
  const [inserted] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO login_codes (id, email, code_hash, purpose, invite_id, display_name, expires_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
        WHERE (SELECT count(*) FROM login_codes WHERE email = ?2 AND created_at > ?8) < ?9`,
    ).bind(id, email, await codeHash(email, code), purpose, inviteId, displayName, nowIso(CODE_MINUTES * 60 * 1000), nowIso(-60 * 60 * 1000), CODES_PER_HOUR),
    // Earlier unused codes for this address stop working once a new one is sent.
    env.DB.prepare(
      `UPDATE login_codes SET used_at = ?1 WHERE email = ?2 AND used_at IS NULL AND id <> ?3
          AND EXISTS (SELECT 1 FROM login_codes WHERE id = ?3)`,
    ).bind(nowIso(), email, id),
  ]);
  return inserted.meta.changes ? code : null;
}

// Checks a code. Returns the code row when it matches (and marks it used), or
// { error }. Each try is counted before the code is compared, and using the
// code is a single conditional update, so tries sent at the same moment can't
// get past the limit or use a code twice.
export async function checkCode(env, email, code) {
  const row = await env.DB.prepare(
    `UPDATE login_codes SET attempts = attempts + 1
      WHERE id = (SELECT id FROM login_codes WHERE email = ?1 AND used_at IS NULL ORDER BY created_at DESC LIMIT 1)
        AND used_at IS NULL AND expires_at > ?2 AND attempts < ?3
      RETURNING *`,
  )
    .bind(email, nowIso(), CODE_MAX_ATTEMPTS)
    .first();
  if (!row || !/^\d{6}$/.test(code ?? "") || (await codeHash(email, code)) !== row.code_hash) return { error: CODE_REFUSED };

  const used = await env.DB.prepare("UPDATE login_codes SET used_at = ? WHERE id = ? AND used_at IS NULL").bind(nowIso(), row.id).run();
  return used.meta.changes ? row : { error: CODE_REFUSED };
}

function codeHash(email, code) {
  return sha256(`${email}:${code}`);
}
