// The home page and search.
//
// Until launch (docs/plan.md, decisions), visitors see the holding page
// (public/index.html) at "/"; logged-in members get the real home page.
// wrangler.toml sends "/" to the Worker first (run_worker_first) so it can
// choose.

import { page } from "../app.js";
import * as browse from "../browse.js";
import * as catalog from "../catalog.js";
import * as people from "../people.js";
import * as v from "../views-browse.js";

export const homeRoutes = [
  ["GET", "/", home],
  ["GET", "/search", searchAll],
];

// "Only people I follow": ?following=1, for members only.
export function followingScope(ctx) {
  return ctx.member && ctx.url.searchParams.get("following") === "1" ? ctx.member.id : null;
}

async function home(ctx) {
  if (!ctx.member) return ctx.env.ASSETS.fetch(ctx.request);
  const following = followingScope(ctx);
  const [trending, recommended, newest, categories, feed, followed] = await Promise.all([
    browse.trending(ctx.env, { following }),
    browse.mostRecommended(ctx.env, { following }),
    browse.newest(ctx.env, { following }),
    catalog.listCategories(ctx.env.DB),
    people.followingFeed(ctx.env, ctx.member.id),
    people.following(ctx.env, ctx.member.id),
  ]);
  return page(
    ctx,
    "Home",
    v.homePage({ member: ctx.member, trending, recommended, newest, categories, feed, followsAnyone: followed.length > 0, following: !!following }),
  );
}

async function searchAll(ctx) {
  const q = String(ctx.url.searchParams.get("q") ?? "").trim().slice(0, 100);
  const following = followingScope(ctx);
  const results = q ? await browse.search(ctx.env, { q, sort: "recommended", following }) : [];
  const categories = await catalog.listCategories(ctx.env.DB);
  return page(ctx, q ? `Search: ${q}` : "Search", v.searchPage({ q, results, categories, member: ctx.member, following: !!following }));
}
