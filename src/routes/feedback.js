// Feedback about the site (docs/plan.md, "Feedback"). Members only. The
// message goes to the feedback Worker through a Queue; see src/feedback.js.

import { form, redirect } from "../lib/http.js";
import { page } from "../app.js";
import * as feedback from "../feedback.js";
import { feedbackPage } from "../views-feedback.js";

const HEAD = '<script defer src="/assets/js/feedback.js"></script>';

export const feedbackRoutes = [
  ["GET", "/feedback", showForm, { auth: true }],
  ["POST", "/feedback", send, { auth: true }],
];

function showForm(ctx) {
  const from = feedback.cleanFrom(ctx.url.searchParams.get("from"));
  if (ctx.url.searchParams.get("sent") === "1") return page(ctx, "Thank you", feedbackPage({ from, sent: true }));
  return page(ctx, "Send feedback", feedbackPage({ from, unavailable: !feedback.available(ctx.env) }), 200, {}, HEAD);
}

async function send(ctx) {
  const data = await form(ctx.request);
  const from = feedback.cleanFrom(data.from);
  const result = await feedback.sendFeedback(ctx.env, ctx.member, {
    type: data.type,
    text: data.text,
    page: from,
    viewport: data.viewport,
    userAgent: ctx.request.headers.get("User-Agent"),
    lang: feedback.languageOf(ctx.request),
  });
  if (result.error) {
    return page(ctx, "Send feedback", feedbackPage({ from, type: data.type, text: data.text, error: result.error }), result.status, {}, HEAD);
  }
  return redirect(`/feedback?sent=1${from ? `&from=${encodeURIComponent(from)}` : ""}`);
}
