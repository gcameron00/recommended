// Feedback about the site. A member's message goes to the feedback Worker
// (repo recommended-feedback) through a Queue, in the format agreed there
// ("The message", version 1). Nothing that identifies the member is sent:
// `sender` is a keyed hash of their id, with a secret only this site holds.
// This site keeps only when each member sent feedback, to limit how often.

import { nowIso } from "./lib/http.js";

export const FEEDBACK_TYPES = [
  ["bug", "Something isn't working"],
  ["suggestion", "A suggestion"],
  // "question": something unclear or confusing. Members get no reply, so it
  // isn't offered as a question; developers may answer it in a help page.
  ["question", "Something's unclear or confusing"],
  ["other", "Something else"],
];
export const MAX_TEXT = 2000;
export const DAILY_LIMIT = 5;

const TYPE_IDS = FEEDBACK_TYPES.map(([id]) => id);
const VIEWPORT_RE = /^\d{1,5}x\d{1,5}$/;
const LANG_RE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;

// Feedback needs the Queue and the secret; without either the form says so.
export function available(env) {
  return Boolean(env.FEEDBACK_QUEUE && env.FEEDBACK_SENDER_KEY);
}

// The page a member came from: a path on this site, no query string or
// fragment (they can hold search terms). Anything else is dropped.
export function cleanFrom(value) {
  const s = String(value ?? "");
  if (!s.startsWith("/") || s.startsWith("//") || s.includes("\\")) return null;
  const path = s.split(/[?#]/)[0];
  return path.length <= 500 ? path : null;
}

// The browser's first preferred language, as a hint for translating.
export function languageOf(request) {
  const first = (request.headers.get("Accept-Language") ?? "").split(",")[0].split(";")[0].trim();
  return LANG_RE.test(first) ? first : null;
}

export async function senderRef(secret, memberId) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(memberId));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sentInLastDay(env, memberId) {
  return env.DB.prepare("SELECT count(*) AS n FROM feedback_sent WHERE member_id = ?1 AND sent_at > ?2")
    .bind(memberId, nowIso(-86400000))
    .first("n");
}

// Checks and sends one piece of feedback. Returns { sent: true } or
// { error, status }.
export async function sendFeedback(env, member, { type, text, page, viewport, userAgent, lang }) {
  if (!available(env)) return { error: "Feedback can't be sent right now. Please try again later.", status: 503 };
  if (!TYPE_IDS.includes(type)) return { error: "Choose what your feedback is about.", status: 400 };
  const words = String(text ?? "").trim();
  if (!words) return { error: "Write your feedback first.", status: 400 };
  if ([...words].length > MAX_TEXT) return { error: `Feedback can be up to ${MAX_TEXT} characters.`, status: 400 };
  if ((await sentInLastDay(env, member.id)) >= DAILY_LIMIT) {
    return { error: `You can send feedback ${DAILY_LIMIT} times a day. Thank you for all of it: please try again tomorrow.`, status: 429 };
  }

  const message = {
    v: 1,
    id: crypto.randomUUID(),
    type,
    text: words,
    page: cleanFrom(page),
    submitted_at: nowIso(),
    user_agent: userAgent ? String(userAgent).slice(0, 300) : null,
    viewport: VIEWPORT_RE.test(viewport ?? "") ? viewport : null,
    lang,
    sender: await senderRef(env.FEEDBACK_SENDER_KEY, member.id),
    source: env.ENVIRONMENT === "production" ? "production" : "preview",
  };
  try {
    await env.FEEDBACK_QUEUE.send(message);
  } catch (err) {
    console.error(JSON.stringify({ event: "feedback_send_failed", error: String(err?.message ?? err).slice(0, 200) }));
    return { error: "Your feedback couldn't be sent. Please try again in a moment.", status: 503 };
  }
  await env.DB.batch([
    env.DB.prepare("DELETE FROM feedback_sent WHERE sent_at <= ?").bind(nowIso(-86400000)),
    env.DB.prepare("INSERT INTO feedback_sent (member_id, sent_at) VALUES (?, ?)").bind(member.id, message.submitted_at),
  ]);
  return { sent: true };
}
