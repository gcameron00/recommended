// Shared by the route modules: rendering a full page in the site layout.

import { html } from "./lib/http.js";
import { layout, messagePage } from "./views.js";
import { listCategories } from "./catalog.js";

// The sidebar lists the categories, with how many things each has.
export async function page(ctx, title, body, status = 200, headers = {}, head = "") {
  const categories = await listCategories(ctx.env.DB).catch(() => []);
  return html(layout({ title, member: ctx.member, environment: ctx.env.ENVIRONMENT, body, head, path: ctx.url?.pathname ?? "/", categories }), { status, headers });
}

export function notFound(ctx, what = "page") {
  return page(ctx, "Not found", messagePage({ heading: "Not found", text: `That ${what} doesn't exist.` }), 404);
}

export function forbidden(ctx, text = "You can't do that.") {
  return page(ctx, "Not allowed", messagePage({ heading: "Not allowed", text }), 403);
}
