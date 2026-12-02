// The home page and search.
//
// Until launch (docs/plan.md, decisions), visitors see the holding page
// (public/index.html) at "/"; logged-in members get the real home page.
// wrangler.toml sends "/" to the Worker first (run_worker_first) so it can
// choose.

import { page } from "../app.js";
import * as browse from "../browse.js";
import * as catalog from "../catalog.js";
import * as v from "../views-browse.js";

export const homeRoutes = [
  ["GET", "/", home],
  ["GET", "/search", searchAll],
];

async function home(ctx) {
  if (!ctx.member) return ctx.env.ASSETS.fetch(ctx.request);
  const [trending, recommended, newest, categories] = await Promise.all([
    browse.trending(ctx.env),
    browse.mostRecommended(ctx.env),
    browse.newest(ctx.env),
    catalog.listCategories(ctx.env.DB),
  ]);
  return page(ctx, "Home", v.homePage({ member: ctx.member, trending, recommended, newest, categories }));
}

async function searchAll(ctx) {
  const q = String(ctx.url.searchParams.get("q") ?? "").trim().slice(0, 100);
  const results = q ? await browse.search(ctx.env, { q, sort: "recommended" }) : [];
  const categories = await catalog.listCategories(ctx.env.DB);
  return page(ctx, q ? `Search: ${q}` : "Search", v.searchPage({ q, results, categories }));
}
