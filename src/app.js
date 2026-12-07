// Shared by the route modules: rendering a full page in the site layout.

import { html } from "./lib/http.js";
import { layout, messagePage } from "./views.js";

export function page(ctx, title, body, status = 200, headers = {}, head = "") {
  return html(layout({ title, member: ctx.member, environment: ctx.env.ENVIRONMENT, body, head, path: ctx.url?.pathname ?? "/" }), { status, headers });
}

export function notFound(ctx, what = "page") {
  return page(ctx, "Not found", messagePage({ heading: "Not found", text: `That ${what} doesn't exist.` }), 404);
}

export function forbidden(ctx, text = "You can't do that.") {
  return page(ctx, "Not allowed", messagePage({ heading: "Not allowed", text }), 403);
}
