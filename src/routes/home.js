// The home page and search.
//
// Until launch (docs/plan.md, decisions), visitors see the holding page
// (public/index.html) at "/"; logged-in members get the real home page.
// wrangler.toml sends "/" to the Worker first (run_worker_first) so it can
// choose.

import { page, notFound, categoriesFor } from "../app.js";
import * as browse from "../browse.js";
import * as catalog from "../catalog.js";
import * as people from "../people.js";
import * as v from "../views-browse.js";
import * as best from "../best.js";
import { redirect, form } from "../lib/http.js";
import { approvedPhotos, smallUrl } from "../images.js";

export const homeRoutes = [
  ["GET", "/", home],
  ["GET", "/search", searchAll],
  ["GET", "/best", (ctx) => redirect(`/best/${new Date().getUTCFullYear()}`)],
  ["GET", "/best/:year", bestOfYear],
  ["GET", "/my-top-5", myTopFive, { auth: true }],
  ["POST", "/my-top-5", addToTopFive, { auth: true }],
  ["POST", "/my-top-5/order", reorderTopFive, { auth: true }],
  ["POST", "/my-top-5/move", moveInTopFive, { auth: true }],
];

// "Only people I follow": ?following=1, for members only.
export function followingScope(ctx) {
  return ctx.member && ctx.url.searchParams.get("following") === "1" ? ctx.member.id : null;
}

async function home(ctx) {
  if (!ctx.member) return ctx.env.ASSETS.fetch(ctx.request);
  const { env, member } = ctx;
  const following = followingScope(ctx);
  const [trending, recommended, newest, categories, feed, followed, town] = await Promise.all([
    browse.trending(env, { following, limit: 11 }),
    browse.mostRecommended(env, { following }),
    browse.newest(env, { following }),
    categoriesFor(ctx),
    people.followingFeed(env, member.id),
    people.following(env, member.id),
    browse.favouriteTown(env, member.id),
  ]);
  const around = town ? await browse.inTown(env, town, { following }) : [];
  const [photos] = await Promise.all([
    approvedPhotos(env, feed),
    people.addFaces(env, [...trending, ...recommended, ...newest, ...around], member.id, { onlyFollowed: !!following }),
  ]);
  for (const r of feed) r.photo = photos[r.photo_id] ? smallUrl(photos[r.photo_id]) : null;
  return page(
    ctx,
    "Home",
    v.homePage({ member, trending, recommended, newest, categories, feed, followsAnyone: followed.length > 0, following: !!following, town, around }),
  );
}

async function searchAll(ctx) {
  categoriesFor(ctx);
  const q = String(ctx.url.searchParams.get("q") ?? "").trim().slice(0, 100);
  const following = followingScope(ctx);
  const results = q ? await browse.search(ctx.env, { q, sort: "recommended", following }) : [];
  await people.addFaces(ctx.env, results, ctx.member?.id, { onlyFollowed: !!following });
  const categories = await categoriesFor(ctx);
  return page(ctx, q ? `Search: ${q}` : "Search", v.searchPage({ q, results, categories, member: ctx.member, following: !!following }));
}

// "Best of <year>": the top 5 TV shows, books, films and albums, by
// members' picks, then recommendations made that year. Open to visitors,
// like Browse; a member sees their own picks for the current year to edit.
async function bestOfYear(ctx) {
  const year = best.validYear(ctx.params.year);
  if (!year) return notFound(ctx);
  const categories = await categoriesFor(ctx);
  const [sections, mine] = await Promise.all([
    best.bestOf(ctx.env, categories, year),
    ctx.member && year === best.pickYear() ? best.memberPicks(ctx.env, ctx.member.id, year) : null,
  ]);
  return page(ctx, `Best of ${year}`, v.bestOfPage({ year, sections, mine }));
}

// "My top 5 of <year>": a member enters their picks for the current year.
async function myTopFive(ctx, { error = null, status = 200 } = {}) {
  const year = best.pickYear();
  const [categories, mine] = await Promise.all([categoriesFor(ctx), best.memberPicks(ctx.env, ctx.member.id, year)]);
  const sections = best.SECTIONS.map((s) => ({ ...s, category: best.matchCategory(s, categories) }));
  const options = {};
  await Promise.all(
    sections.filter((s) => s.category).map(async ({ category }) => {
      options[category.id] = await best.pickOptions(ctx.env, category.id, ctx.member.id, year);
    }),
  );
  return page(
    ctx,
    `My top 5 of ${year}`,
    v.myTopPage({ year, sections, mine, options, error }),
    status,
    {},
    '<script defer src="/assets/js/reorder.js"></script>',
  );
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

// Drag and drop on "My top 5" sends a category's new order: `category` and
// `order` (item ids, comma-separated, number one first). Answers 204 to the
// page's script, or goes back to the page.
async function reorderTopFive(ctx) {
  const { category, order } = await form(ctx.request);
  const ids = String(order ?? "").split(",").filter(Boolean);
  const result = await best.reorder(ctx.env, ctx.member, String(category ?? ""), ids);
  const script = (ctx.request.headers.get("Accept") ?? "").includes("application/json");
  if (result.error) {
    return script ? Response.json({ error: result.error }, { status: 409 }) : myTopFive(ctx, { error: result.error, status: 409 });
  }
  return script ? new Response(null, { status: 204 }) : redirect("/my-top-5");
}

// The Up and Down buttons, which work without the script too.
async function moveInTopFive(ctx) {
  const { item, direction } = await form(ctx.request);
  const result = await best.move(ctx.env, ctx.member, String(item ?? ""), direction);
  if (result.error) return myTopFive(ctx, { error: result.error, status: 400 });
  return redirect("/my-top-5");
}
