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
import * as best from "../best.js";
import { redirect, form } from "../lib/http.js";
import { notFound } from "../app.js";

export const homeRoutes = [
  ["GET", "/", home],
  ["GET", "/search", searchAll],
  ["GET", "/best", (ctx) => redirect(`/best/${new Date().getUTCFullYear()}`)],
  ["GET", "/best/:year", bestOfYear],
  ["GET", "/my-top-5", myTopFive, { auth: true }],
  ["POST", "/my-top-5", addToTopFive, { auth: true }],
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

// "Best of <year>": the top 5 TV shows, books, films and albums, by
// members' picks, then recommendations made that year. Open to visitors,
// like Browse; a member sees their own picks for the current year to edit.
async function bestOfYear(ctx) {
  const year = best.validYear(ctx.params.year);
  if (!year) return notFound(ctx);
  const categories = await catalog.listCategories(ctx.env.DB);
  const sections = await best.bestOf(ctx.env, categories, year);
  const mine = ctx.member && year === best.pickYear() ? await best.memberPicks(ctx.env, ctx.member.id, year) : null;
  return page(ctx, `Best of ${year}`, v.bestOfPage({ year, sections, mine }));
}

// "My top 5 of <year>": a member enters their picks for the current year.
async function myTopFive(ctx, { error = null, status = 200 } = {}) {
  const year = best.pickYear();
  const categories = await catalog.listCategories(ctx.env.DB);
  const sections = best.SECTIONS.map((s) => ({ ...s, category: best.matchCategory(s, categories) }));
  const mine = await best.memberPicks(ctx.env, ctx.member.id, year);
  const options = {};
  for (const s of sections.filter((x) => x.category)) {
    options[s.category.id] = await best.pickOptions(ctx.env, s.category.id, ctx.member.id, year);
  }
  return page(ctx, `My top 5 of ${year}`, v.myTopPage({ year, sections, mine, options, error }), status);
}

async function addToTopFive(ctx) {
  const { item: itemId } = await form(ctx.request);
  const item = itemId ? await catalog.loadItem(ctx.env.DB, String(itemId)) : null;
  if (!item) return myTopFive(ctx, { error: "Choose something to add.", status: 400 });
  const category = await catalog.loadCategory(ctx.env.DB, item.category_id);
  const result = await best.pick(ctx.env, ctx.member, item, category);
  if (result.error) return myTopFive(ctx, { error: result.error, status: 400 });
  return redirect("/my-top-5");
}
