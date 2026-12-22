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
  ["GET", "/images/small/:file", serveSmall, { noSession: true }],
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

  if (!approved) {
    const object = await env.IMAGES.get(image.r2_key);
    if (!object) return notFound(ctx, "image");
    return new Response(object.body, { headers: { ...fileHeaders(image.content_type), "Cache-Control": "private, no-store" } });
  }
  return serveApproved(ctx, images.imageUrl(image), { tag: image.id, type: image.content_type }, async () => {
    const object = await env.IMAGES.get(image.r2_key);
    return object && { body: object.body, type: image.content_type, tag: image.id, keep: DAY };
  });
}

// The small copy that lists show, for approved images only. When it can't be
// made, the full image is sent in its place, and kept for an hour so that
// the next try isn't at every request.
async function serveSmall(ctx) {
  const { env } = ctx;
  const image = await images.loadImage(env, ctx.params.file.replace(/\.webp$/, ""));
  if (!image?.r2_key || image.status !== "approved" || ctx.url.pathname !== images.smallUrl(image)) return notFound(ctx, "image");
  return serveApproved(ctx, images.smallUrl(image), { tag: `${image.id}-small`, type: "image/webp" }, async () => {
    const small = await images.smallCopy(env, image);
    if (small) return { body: small, type: "image/webp", tag: `${image.id}-small`, keep: DAY };
    const object = await env.IMAGES.get(image.r2_key);
    return object && { body: object.body, type: image.content_type, tag: image.id, keep: HOUR };
  });
}

const fileHeaders = (type) => ({
  "Content-Type": type,
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
});

// Sends an approved image from Cloudflare's cache, or from `load`, which
// gives { body, type, tag, keep }: `tag` names this version of the file for
// browsers, `keep` is how long Cloudflare's cache holds it, in seconds. A
// browser that already has the `usual` version is told so without looking
// further.
async function serveApproved(ctx, path, usual, load) {
  const known = ctx.request.headers.get("If-None-Match") ?? "";
  const send = (body, type, etag) => {
    const headers = { ...fileHeaders(type), "Cache-Control": `public, max-age=${HOUR}`, ETag: etag };
    return new Response(body, { headers });
  };
  if (known.includes(`"${usual.tag}"`)) {
    return new Response(null, { status: 304, headers: { "Cache-Control": `public, max-age=${HOUR}`, ETag: `"${usual.tag}"` } });
  }

  const cache = typeof caches !== "undefined" ? caches.default : null;
  const cacheKey = new Request(ctx.url.origin + path);
  try {
    // Only the file, its type and its tag come from the cache.
    const hit = cache && (await cache.match(cacheKey));
    if (hit) return send(hit.body, hit.headers.get("Content-Type") ?? usual.type, hit.headers.get("ETag") ?? `"${usual.tag}"`);
  } catch {}

  const file = await load();
  if (!file) return notFound(ctx, "image");
  const etag = `"${file.tag}"`;
  let body = file.body;
  if (cache) {
    const copy = new Response(body, { headers: { ...fileHeaders(file.type), "Cache-Control": `public, max-age=${file.keep}`, ETag: etag } });
    body = copy.clone().body;
    try {
      await cache.put(cacheKey, copy);
    } catch {}
  }
  return send(body, file.type, etag);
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

