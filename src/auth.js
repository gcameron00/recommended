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

// Creates a code for an email address, unless too many were requested in the
// last hour. Returns the plain code (to send) or null when rate limited.
export async function issueCode(env, { email, purpose, inviteId = null, displayName = null }) {
  const recent = await env.DB.prepare("SELECT count(*) AS n FROM login_codes WHERE email = ? AND created_at > ?")
    .bind(email, nowIso(-60 * 60 * 1000))
    .first("n");
  if (recent >= CODES_PER_HOUR) return null;

  const code = randomCode();
  // Earlier unused codes for this address stop working once a new one is sent.
  await env.DB.batch([
    env.DB.prepare("UPDATE login_codes SET used_at = ? WHERE email = ? AND used_at IS NULL").bind(nowIso(), email),
    env.DB.prepare(
      `INSERT INTO login_codes (id, email, code_hash, purpose, invite_id, display_name, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(newId(), email, await codeHash(email, code), purpose, inviteId, displayName, nowIso(CODE_MINUTES * 60 * 1000)),
  ]);
  return code;
}

// Checks a code. Returns the code row when it matches (and marks it used), or
// { error } explaining why not.
export async function checkCode(env, email, code) {
  const row = await env.DB.prepare(
    "SELECT * FROM login_codes WHERE email = ? AND used_at IS NULL ORDER BY created_at DESC LIMIT 1",
  )
    .bind(email)
    .first();
  if (!row || row.expires_at <= nowIso()) return { error: "That code has expired. Ask for a new one." };
  if (row.attempts >= CODE_MAX_ATTEMPTS) return { error: "Too many wrong attempts. Ask for a new code." };

  if (!/^\d{6}$/.test(code ?? "") || (await codeHash(email, code)) !== row.code_hash) {
    await env.DB.prepare("UPDATE login_codes SET attempts = attempts + 1 WHERE id = ?").bind(row.id).run();
    return { error: "That code isn't right. Check it and try again." };
  }
  await env.DB.prepare("UPDATE login_codes SET used_at = ? WHERE id = ?").bind(nowIso(), row.id).run();
  return row;
}

function codeHash(email, code) {
  return sha256(`${email}:${code}`);
}
