// Public member pages: name, photo, bio and recommendations. Never the
// email address or role. Also following members, and a member's own lists
// of who they follow and what they've saved for later (both private).

import { redirect, form } from "../lib/http.js";
import { page, notFound, categoriesFor } from "../app.js";
import * as recs from "../recommendations.js";
import * as images from "../images.js";
import * as people from "../people.js";
import { isActive } from "../auth.js";
import { memberPage, savedPage, followingPage } from "../views-catalog.js";
import { messagePage } from "../views.js";
import * as best from "../best.js";
import { memberTopFive } from "../views-browse.js";

export const memberRoutes = [
  ["GET", "/members/:id", showMember],
  ["POST", "/members/:id/follow", followMember, { auth: true }],
  ["POST", "/members/:id/unfollow", unfollowMember, { auth: true }],
  ["GET", "/following", showFollowing, { auth: true }],
  ["GET", "/saved", showSaved, { auth: true }],
];

async function showMember(ctx) {
  categoriesFor(ctx);
  const member = await ctx.env.DB.prepare("SELECT * FROM members WHERE id = ?").bind(ctx.params.id).first();
  if (!member || !isActive(member)) return notFound(ctx, "member");
  const year = best.pickYear();
  const [photo, recommendations, isFollowing, picks, categories] = await Promise.all([
    images.loadImage(ctx.env, member.photo_id),
    recs.byMember(ctx.env, member.id),
    people.isFollowing(ctx.env, ctx.member?.id, member.id),
    best.memberPicks(ctx.env, member.id, year),
    categoriesFor(ctx),
  ]);
  const sections = best.SECTIONS.map((s) => ({ ...s, category: best.matchCategory(s, categories) }));
  const topFive = memberTopFive({ year, sections, picks });
  return page(ctx, member.display_name, memberPage({ member, photo, recommendations, viewer: ctx.member, isFollowing, topFive, tab: ctx.url.searchParams.get("c") }));
}

async function followMember(ctx) {
  const result = await people.follow(ctx.env, ctx.member, ctx.params.id);
  if (result.error) return page(ctx, "Can't follow", messagePage({ heading: "Can't follow", text: result.error }), 400);
  return redirect(`/members/${encodeURIComponent(ctx.params.id)}`);
}

async function unfollowMember(ctx) {
  await people.unfollow(ctx.env, ctx.member, ctx.params.id);
  const { back } = await form(ctx.request);
  return redirect(back === "following" ? "/following" : `/members/${encodeURIComponent(ctx.params.id)}`);
}

async function showFollowing(ctx) {
  categoriesFor(ctx);
  const members = await people.following(ctx.env, ctx.member.id);
  const photos = await images.approvedPhotos(ctx.env, members);
  return page(ctx, "People you follow", followingPage({ members, photos }));
}

async function showSaved(ctx) {
  categoriesFor(ctx);
  const items = await people.savedItems(ctx.env, ctx.member.id);
  await people.addFaces(ctx.env, items, ctx.member.id);
  return page(ctx, "Saved for later", savedPage({ items }));
}
