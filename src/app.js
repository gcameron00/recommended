// Shared by the route modules: rendering a full page in the site layout.

import { html } from "./lib/http.js";
import { layout, messagePage } from "./views.js";
import { listCategories } from "./catalog.js";
import { metaTags } from "./og.js";

// The sidebar lists the categories, with how many things each has. A route
// can set ctx.og for the page's sharing preview (see og.js).
export async function page(ctx, title, body, status = 200, headers = {}, head = "") {
  const categories = await listCategories(ctx.env.DB).catch(() => []);
  const meta = metaTags({ title, origin: ctx.url?.origin, path: ctx.url?.pathname ?? "/", og: ctx.og });
  return html(layout({ title, member: ctx.member, environment: ctx.env.ENVIRONMENT, body, head: `${meta}\n${head}`, path: ctx.url?.pathname ?? "/", categories }), { status, headers });
}

export function notFound(ctx, what = "page") {
  const link = ctx.member
    ? { href: `/feedback?from=${encodeURIComponent(ctx.url?.pathname ?? "/")}`, label: "Expected something here? Tell us" }
    : null;
  return page(ctx, "Not found", messagePage({ heading: "Not found", text: `That ${what} doesn't exist.`, link }), 404);
}

export function forbidden(ctx, text = "You can't do that.") {
  return page(ctx, "Not allowed", messagePage({ heading: "Not allowed", text }), 403);
}
