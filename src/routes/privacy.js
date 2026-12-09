// Privacy: the public privacy page, a member's own data (see, download) and
// deleting their account (docs/plan.md, Phase 7).

import { form } from "../lib/http.js";
import { page } from "../app.js";
import { issueCode, checkCode, clearSessionCookie } from "../auth.js";
import { sendCode } from "../email.js";
import * as privacy from "../privacy.js";
import * as v from "../views-privacy.js";

export const privacyRoutes = [
  ["GET", "/privacy", (ctx) => page(ctx, "Privacy", v.privacyPage({ member: ctx.member }))],
  ["GET", "/me/data", showData, { auth: true }],
  ["GET", "/me/export", exportData, { auth: true }],
  ["GET", "/me/delete", showDelete, { auth: true }],
  ["POST", "/me/delete", sendDeleteCode, { auth: true }],
  ["POST", "/me/delete/confirm", confirmDelete, { auth: true }],
];

async function showData(ctx) {
  const summary = await privacy.summary(ctx.env, ctx.member.id);
  return page(ctx, "Your data", v.dataPage({ member: ctx.member, summary }));
}

async function exportData(ctx) {
  const data = await privacy.exportData(ctx.env, ctx.member, ctx.url.origin);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="good-shout-data-${data.exported_at.slice(0, 10)}.json"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function showDelete(ctx) {
  const allowed = await privacy.canDelete(ctx.env, ctx.member);
  return page(ctx, "Delete your account", v.deletePage({ member: ctx.member, blocked: allowed.error }));
}

// The code is stored as a login code (the table only knows "login" and
// "join"); the email says what it's for. Either way it proves the member
// can read their email.
async function sendDeleteCode(ctx) {
  const { env, member } = ctx;
  const allowed = await privacy.canDelete(env, member);
  if (allowed.error) return page(ctx, "Delete your account", v.deletePage({ member, blocked: allowed.error }), 400);
  const code = await issueCode(env, { email: member.email, purpose: "login" });
  if (!code) return page(ctx, "Delete your account", v.deletePage({ member, error: "Too many codes requested. Try again in an hour." }), 429);
  const result = await sendCode(env, { to: member.email, code, purpose: "delete" });
  return page(ctx, "Delete your account", v.deleteCodePage({ email: member.email, previewCode: result.sent ? null : code }));
}

async function confirmDelete(ctx) {
  const { env, member } = ctx;
  const data = await form(ctx.request);
  const allowed = await privacy.canDelete(env, member);
  if (allowed.error) return page(ctx, "Delete your account", v.deletePage({ member, blocked: allowed.error }), 400);
  const result = await checkCode(env, member.email, data.code);
  if (result.error) return page(ctx, "Delete your account", v.deleteCodePage({ email: member.email, error: result.error }), 400);
  await privacy.deleteAccount(env, member);
  return page({ ...ctx, member: null }, "Account deleted", v.deletedPage(), 200, { "Set-Cookie": clearSessionCookie() });
}
