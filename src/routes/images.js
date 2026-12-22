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

const HOUR = 60 * 60;
const DAY = 24 * HOUR;

// Approved images are public, and kept in Cloudflare's cache for a day to
// save reading the store. The database is asked first, every time, so an
// image that is removed (or whose member deletes their account) stops being
// served everywhere at once, whatever the caches still hold: Cloudflare's
// cache can only be emptied one data centre at a time from here. Browsers
// keep an image for an hour, then ask again and usually get a short "not
// changed" (an image never changes: a new upload gets a new id).
// Being in Cloudflare's cache also lets the CSAM Scanning Tool check images,
// if it's turned on. Pending images are only for their uploader and
// moderators, never cached.
async function serveImage(ctx) {
  const { env, request } = ctx;
  const id = ctx.params.file.replace(/\.(jpg|png|webp)$/, "");
  const image = await images.loadImage(env, id);
  if (!image || !image.r2_key || ctx.url.pathname !== images.imageUrl(image)) return notFound(ctx, "image");
  const approved = image.status === "approved";
  const viewer = approved ? null : await currentMember(request, env);
  if (!images.canSee(image, viewer)) return notFound(ctx, "image");

  const headers = {
    "Content-Type": image.content_type,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cache-Control": approved ? `public, max-age=${HOUR}` : "private, no-store",
  };
  if (!approved) {
    const object = await env.IMAGES.get(image.r2_key);
    return object ? new Response(object.body, { headers }) : notFound(ctx, "image");
  }

  headers.ETag = `"${image.id}"`;
  if ((request.headers.get("If-None-Match") ?? "").includes(headers.ETag)) return new Response(null, { status: 304, headers });

  const cache = typeof caches !== "undefined" ? caches.default : null;
  const cacheKey = new Request(ctx.url.origin + images.imageUrl(image));
  try {
    // Only the file comes from the cache; browsers get the headers above.
    const hit = cache && (await cache.match(cacheKey));
    if (hit) return new Response(hit.body, { headers });
  } catch {}

  const object = await env.IMAGES.get(image.r2_key);
  if (!object) return notFound(ctx, "image");
  const response = new Response(object.body, { headers });
  if (cache) {
    try {
      const copy = new Response(response.clone().body, { headers: { ...headers, "Cache-Control": `public, max-age=${DAY}` } });
      await cache.put(cacheKey, copy);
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

