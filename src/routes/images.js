// Routes for images: serving them, profile photos, and the review queue.

import { redirect } from "../lib/http.js";
import { page, notFound } from "../app.js";
import { currentMember } from "../auth.js";
import * as images from "../images.js";
import { openCount } from "../moderation.js";
import * as v from "../views-images.js";
import { profilePage } from "../views.js";

export const imageRoutes = [
  ["GET", "/images/:file", serveImage, { noSession: true }],
  ["POST", "/me/photo", uploadPhoto, { auth: true }],
  ["POST", "/me/photo/remove", removePhoto, { auth: true }],
  ["GET", "/review/images", reviewQueue, { auth: true, staff: true }],
  ["POST", "/review/images/:id/approve", (ctx) => decide(ctx, true), { auth: true, staff: true }],
  ["POST", "/review/images/:id/reject", (ctx) => decide(ctx, false), { auth: true, staff: true }],
];

const YEAR = 365 * 24 * 60 * 60;

// Approved images are public and never change (a new upload gets a new id),
// so they are cached by browsers and by Cloudflare. Being in Cloudflare's
// cache also lets the CSAM Scanning Tool check them, if it's turned on.
// Pending images are only for their uploader and moderators, never cached.
async function serveImage(ctx) {
  const { env, request } = ctx;
  const id = ctx.params.file.replace(/\.(jpg|png|webp)$/, "");
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const cacheKey = new Request(new URL(request.url).toString());
  try {
    const hit = cache && (await cache.match(cacheKey));
    if (hit) return hit;
  } catch {}

  const image = await images.loadImage(env, id);
  if (!image || !image.r2_key || !request.url.endsWith(images.imageUrl(image))) return notFound(ctx, "image");
  const viewer = image.status === "approved" ? null : await currentMember(request, env);
  if (!images.canSee(image, viewer)) return notFound(ctx, "image");

  const object = await env.IMAGES.get(image.r2_key);
  if (!object) return notFound(ctx, "image");
  const headers = {
    "Content-Type": image.content_type,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cache-Control": image.status === "approved" ? `public, max-age=${YEAR}, immutable` : "private, no-store",
  };
  const response = new Response(object.body, { headers });
  if (image.status === "approved" && cache) {
    try {
      await cache.put(cacheKey, response.clone());
    } catch {}
  }
  return response;
}

// ---- Profile photo -----------------------------------------------------------------

async function uploadPhoto(ctx) {
  const { env, member } = ctx;
  const data = await ctx.request.formData();
  const result = await images.upload(env, member, data.get("photo"));
  if (result.error) {
    const photo = await images.loadImage(env, member.photo_id);
    return page(ctx, "Your profile", profilePage({ member, photo, photoError: result.error }), 400);
  }
  await env.DB.prepare("UPDATE members SET photo_id = ? WHERE id = ?").bind(result.image.id, member.id).run();
  await images.remove(env, member.photo_id);
  return redirect(`/me?photo=${result.image.status}`);
}

async function removePhoto(ctx) {
  const { env, member } = ctx;
  await env.DB.prepare("UPDATE members SET photo_id = NULL WHERE id = ?").bind(member.id).run();
  await images.remove(env, member.photo_id);
  return redirect("/me?photo=removed");
}

// ---- Review queue ------------------------------------------------------------------

async function reviewQueue(ctx) {
  const done = ctx.url.searchParams.get("done");
  return page(ctx, "Images to review", v.reviewPage({ pending: await images.pending(ctx.env), done, flagCount: await openCount(ctx.env, ctx.member) }));
}

async function decide(ctx, approve) {
  const ok = await images.review(ctx.env, ctx.params.id, ctx.member, approve);
  if (!ok) return notFound(ctx, "image waiting for review");
  return redirect(`/review/images?done=${approve ? "approved" : "rejected"}`);
}

