// Routes for moderation: reporting content, the flag queue for moderators
// and administrators, and the audit log for administrators.

import { redirect, form } from "../lib/http.js";
import { page, notFound } from "../app.js";
import * as mod from "../moderation.js";
import { pending as pendingImages } from "../images.js";
import * as v from "../views-moderation.js";

const STAFF = { auth: true, staff: true };

export const moderationRoutes = [
  ["GET", "/items/:item/report", (ctx) => reportForm(ctx, "item")],
  ["POST", "/items/:item/report", (ctx) => report(ctx, "item"), { auth: true }],
  ["GET", "/items/:item/recommendations/:target/report", (ctx) => reportForm(ctx, "recommendation")],
  ["POST", "/items/:item/recommendations/:target/report", (ctx) => report(ctx, "recommendation"), { auth: true }],
  ["GET", "/comments/:target/report", (ctx) => reportForm(ctx, "comment")],
  ["POST", "/comments/:target/report", (ctx) => report(ctx, "comment"), { auth: true }],
  ["GET", "/review", () => redirect("/review/flags"), STAFF],
  ["GET", "/review/flags", flagQueue, STAFF],
  ["POST", "/review/flags/:id/dismiss", (ctx) => closeFlag(ctx, true), STAFF],
  ["POST", "/review/flags/:id/resolve", (ctx) => closeFlag(ctx, false), STAFF],
  ["GET", "/admin/log", auditLog, { auth: true, admin: true }],
];

const target = (ctx, type) => mod.loadTarget(ctx.env, type, { itemId: ctx.params.item, targetId: ctx.params.target });

// Where the content is shown on its item page.
export function contentHref(t) {
  const anchor = t.type === "comment" ? `#comment-${t.targetId}` : t.type === "recommendation" ? `#rec-${t.targetId}` : "";
  return `/items/${t.itemId}${anchor}`;
}

async function reportForm(ctx, type) {
  if (!ctx.member) return redirect("/login");
  const t = await target(ctx, type);
  if (!t) return notFound(ctx, type);
  if (t.authorId === ctx.member.id) {
    return page(ctx, "Report", v.reportPage({ target: t, error: "You can't report your own content. Edit or delete it instead.", back: contentHref(t), closed: true }), 400);
  }
  return page(ctx, "Report", v.reportPage({ target: t, back: contentHref(t), action: ctx.url.pathname }));
}

async function report(ctx, type) {
  const t = await target(ctx, type);
  if (!t) return notFound(ctx, type);
  const data = await form(ctx.request);
  const result = await mod.flag(ctx.env, ctx.member, t, { reason: data.reason, note: data.note });
  if (result.error) {
    return page(ctx, "Report", v.reportPage({ target: t, back: contentHref(t), action: ctx.url.pathname, error: result.error, data }), 400);
  }
  return page(ctx, "Reported", v.reportedPage({ already: !!result.already, back: contentHref(t) }));
}

// ---- Queue ---------------------------------------------------------------------

async function flagQueue(ctx, { error = null, errorFor = null, draft = "", status = 200 } = {}) {
  const [groups, images] = await Promise.all([mod.openQueue(ctx.env, ctx.member), pendingImages(ctx.env)]);
  const done = ctx.url.searchParams.get("done");
  return page(ctx, "Reports", v.flagQueuePage({ groups, imageCount: images.length, done, error, errorFor, draft, hrefFor: contentHref }), status);
}

async function closeFlag(ctx, dismiss) {
  const data = await form(ctx.request);
  const result = await mod.close(ctx.env, ctx.member, ctx.params.id, { dismiss, note: data.note });
  if (result.notFound) return notFound(ctx, "report");
  if (result.error) return flagQueue(ctx, { error: result.error, errorFor: ctx.params.id, draft: data.note ?? "", status: 400 });
  return redirect(`/review/flags?done=${result.status}`);
}

// ---- Audit log -------------------------------------------------------------------

async function auditLog(ctx) {
  const before = ctx.url.searchParams.get("before");
  const { entries, more } = await mod.logEntries(ctx.env, { before: before || null });
  return page(ctx, "Audit log", v.auditLogPage({ entries, more }));
}
