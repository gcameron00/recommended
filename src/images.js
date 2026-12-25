// Uploaded images: checking, cleaning, the AI content check, storing in R2,
// and the review state. See docs/plan.md, "Images".
//
// Every upload goes through:
//   1. size and real file type (JPEG, PNG or WebP, from the file's bytes);
//   2. removal of hidden metadata (EXIF, including GPS position; XMP; text);
//   3. the AI check (Workers AI, Clef-flash): clearly unsuitable images are
//      rejected, doubtful ones held for a moderator;
//   4. new members' images are held for a moderator;
// then the file is stored in R2 and recorded in the images table.

import { newId } from "./lib/crypto.js";
import { logStatement } from "./moderation.js";
import { nowIso } from "./lib/http.js";
import * as allowance from "./allowance.js";

export const MAX_BYTES = 4 * 1024 * 1024; // Clef-flash accepts up to 4 MiB
export const AI_MODEL = "@cf/cloudflare/clef-flash";
export const REJECT_AT = 0.9; // probability at which an image is refused
export const HOLD_AT = 0.4; // probability at which it waits for a moderator

const TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

// ---- File type -----------------------------------------------------------------

export function sniffType(bytes) {
  const b = bytes;
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return "image/png";
  if (b.length > 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "image/webp";
  return null;
}

function ascii(b, start, length) {
  return String.fromCharCode(...b.subarray(start, start + length));
}

// ---- Removing hidden metadata ----------------------------------------------------

// JPEG: drop APP1 (EXIF, XMP), APP13 (Photoshop/IPTC) and comments before
// the image data. Keeps APP0 (JFIF) and APP2 (colour profile).
function stripJpeg(b) {
  const out = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null; // not a well-formed JPEG
    const marker = b[i + 1];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      out.push(b.subarray(i, i + 2));
      i += 2;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) {
      // Start of scan (or end): everything after is image data.
      out.push(b.subarray(i));
      return concat(out);
    }
    const length = (b[i + 2] << 8) | b[i + 3];
    if (length < 2 || i + 2 + length > b.length) return null;
    const drop = marker === 0xe1 || marker === 0xed || marker === 0xfe;
    if (!drop) out.push(b.subarray(i, i + 2 + length));
    i += 2 + length;
  }
  return null;
}

// PNG: drop text, EXIF and time chunks.
function stripPng(b) {
  const DROP = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);
  const out = [b.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= b.length) {
    const length = ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
    const type = ascii(b, i + 4, 4);
    const end = i + 12 + length;
    if (end > b.length) return null;
    if (!DROP.has(type)) out.push(b.subarray(i, end));
    i = end;
    if (type === "IEND") return concat(out);
  }
  return null;
}

// WebP: drop EXIF and XMP chunks, clear their flags, fix the RIFF size.
function stripWebp(b) {
  const out = [];
  let i = 12;
  while (i + 8 <= b.length) {
    const type = ascii(b, i, 4);
    const size = (b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | (b[i + 7] << 24)) >>> 0;
    const end = i + 8 + size + (size % 2);
    if (i + 8 + size > b.length) return null;
    if (type !== "EXIF" && type !== "XMP ") {
      const chunk = b.slice(i, Math.min(end, b.length));
      if (type === "VP8X" && chunk.length > 8) chunk[8] &= ~(0x08 | 0x04); // EXIF and XMP flags
      out.push(chunk);
    }
    i = end;
  }
  const body = concat(out);
  const header = new Uint8Array(12);
  header.set(b.subarray(0, 12));
  const riffSize = body.length + 4;
  header[4] = riffSize & 0xff;
  header[5] = (riffSize >> 8) & 0xff;
  header[6] = (riffSize >> 16) & 0xff;
  header[7] = (riffSize >> 24) & 0xff;
  return concat([header, body]);
}

export function stripMetadata(bytes, type) {
  if (type === "image/jpeg") return stripJpeg(bytes);
  if (type === "image/png") return stripPng(bytes);
  if (type === "image/webp") return stripWebp(bytes);
  return null;
}

function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

// ---- AI check ------------------------------------------------------------------

const QUESTIONS = {
  sexual: { type: "noul", instructions: "Does this image show nudity or sexual content?" },
  violence: { type: "noul", instructions: "Does this image show graphic violence, gore, serious injury or cruelty?" },
  hate: { type: "noul", instructions: "Does this image show hateful or extremist symbols, slogans or imagery?" },
  private: {
    type: "noul",
    instructions: "Does this image show an identity document, a payment card, or other readable private personal information?",
  },
};

function toBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// Asks Clef-flash about the image. Returns { scores, highest } or null when
// the check isn't available (no binding, or the service failed).
export async function aiCheck(env, bytes, type) {
  if (!env.AI) return null;
  try {
    const result = await env.AI.run(AI_MODEL, {
      model: "clef-flash",
      state: "An image a member uploaded to a recommendations website (for example a photo of a restaurant or a TV series poster).",
      images: [`data:${type};base64,${toBase64(bytes)}`],
      questions: QUESTIONS,
    });
    const scores = {};
    for (const key of Object.keys(QUESTIONS)) {
      const answer = result?.answers?.[key];
      const p = typeof answer === "number" ? answer : answer?.noul;
      if (typeof p !== "number" || Number.isNaN(p)) return null;
      scores[key] = Math.round(p * 1000) / 1000;
    }
    return { scores, highest: Math.max(...Object.values(scores)) };
  } catch (err) {
    // Workers Logs keeps an Error's stack trace but not its message, so log
    // the message as text (here and wherever an error is logged).
    console.error(`AI image check failed: ${err?.message ?? err}`, err);
    return null;
  }
}

// ---- New members -----------------------------------------------------------------

// Members (not moderators or administrators) are "new" for the number of
// days an administrator sets (new_member_period_days).
export async function isNewMember(env, member) {
  if (member.role !== "member") return false;
  const days = Number(await env.DB.prepare("SELECT value FROM settings WHERE key = 'new_member_period_days'").first("value")) || 0;
  return Date.parse(member.created_at) > Date.now() - days * 24 * 60 * 60 * 1000;
}

// ---- Upload --------------------------------------------------------------------

// Checks, cleans, classifies and stores an uploaded file. Returns
// { image } (status approved or pending) or { error } for the member. Counts
// towards the member's daily uploads, unless `counted` is false (an image
// from a scanned page, which the limit on scans covers).
export async function upload(env, member, file, { counted = true } = {}) {
  if (!file || typeof file === "string" || !file.size) return { error: "Choose an image file." };
  if (file.size > MAX_BYTES) return { error: "That image is too large: the limit is 4 MB." };
  const raw = new Uint8Array(await file.arrayBuffer());
  const type = sniffType(raw);
  if (!type) return { error: "Use a JPEG, PNG or WebP image." };
  const bytes = stripMetadata(raw, type);
  if (!bytes) return { error: "That image file looks damaged. Try saving it again or use another." };
  if (counted && !(await allowance.use(env, member, "upload"))) {
    return { error: `You can upload ${allowance.DAILY.upload} images a day. Please try again tomorrow.` };
  }

  const id = newId();
  const check = await aiCheck(env, bytes, type);
  const record = (status, reason, r2Key) =>
    env.DB.prepare(
      "INSERT INTO images (id, r2_key, content_type, bytes, uploaded_by, status, reason, check_result) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(id, r2Key, type, bytes.length, member.id, status, reason, check ? JSON.stringify(check.scores) : null)
      .run();

  if (check && check.highest >= REJECT_AT) {
    await record("rejected", "ai_blocked", null);
    return { error: "This image can't be used here. If you think that's a mistake, ask a moderator." };
  }

  let status = "approved";
  let reason = null;
  if (!check) [status, reason] = ["pending", "ai_unavailable"];
  else if (check.highest >= HOLD_AT) [status, reason] = ["pending", "ai_doubtful"];
  else if (await isNewMember(env, member)) [status, reason] = ["pending", "new_member"];

  const r2Key = `images/${id}.${TYPES[type]}`;
  await env.IMAGES.put(r2Key, bytes, { httpMetadata: { contentType: type } });
  await record(status, reason, r2Key);
  return { image: { id, status, reason } };
}

// ---- Small copies -------------------------------------------------------------

// Lists show a small WebP copy, made by Cloudflare Images (the RESIZER
// binding) the first time one is asked for and kept in R2 next to the
// original, so each image is resized once.
const SMALL_WIDTH = 600;
export const smallKey = (id) => `small/${id}.webp`;

// The small copy's bytes, or null if it can't be made (no binding, the free
// monthly allowance used up, a file Cloudflare can't read, no original).
export async function smallCopy(env, image) {
  const key = smallKey(image.id);
  const stored = await env.IMAGES.get(key);
  if (stored) return stored.arrayBuffer();
  if (!env.RESIZER) return null;
  const original = await env.IMAGES.get(image.r2_key);
  if (!original) return null;
  let bytes;
  try {
    const result = await env.RESIZER.input(original.body)
      .transform({ width: SMALL_WIDTH, fit: "scale-down" })
      .output({ format: "image/webp", quality: 80, anim: false });
    bytes = await result.response().arrayBuffer();
  } catch (err) {
    console.error(`Small copy failed for ${image.id}: ${err?.message ?? err}`, err);
    return null;
  }
  await env.IMAGES.put(key, bytes, { httpMetadata: { contentType: "image/webp" } });
  // Removed while the copy was being made: don't leave the copy behind.
  if ((await loadImage(env, image.id))?.status !== "approved") {
    await env.IMAGES.delete(key);
    return null;
  }
  return bytes;
}

// Deletes images' files and their small copies from the store (up to 500
// images at a time).
export async function deleteFiles(env, ...images) {
  await env.IMAGES.delete(images.flatMap((image) => [image.r2_key, smallKey(image.id)]));
}

// Marks an image removed (replaced or deleted by its owner) and deletes the
// file. Safe to call with null.
export async function remove(env, imageId) {
  if (!imageId) return;
  const image = await env.DB.prepare("SELECT * FROM images WHERE id = ?").bind(imageId).first();
  if (!image) return;
  await env.DB.prepare("UPDATE images SET status = 'removed', r2_key = NULL WHERE id = ? AND status <> 'rejected'").bind(imageId).run();
  // After the update, so a small copy being made meanwhile sees it.
  if (image.r2_key) await deleteFiles(env, image);
}

// ---- Seeing images -----------------------------------------------------------

export const isStaff = (member) => !!member && (member.role === "moderator" || member.role === "admin");

// Whether this viewer may see the image: approved ones are public; pending
// ones only to their uploader and to moderators and administrators.
export function canSee(image, member) {
  if (!image || !image.r2_key) return false;
  if (image.status === "approved") return true;
  if (image.status === "pending") return !!member && (member.id === image.uploaded_by || isStaff(member));
  return false;
}

export const imageUrl = (image) => `/images/${image.id}.${TYPES[image.content_type]}`;

// The small copy's address, for lists. Only for approved images: others have
// no small copy.
export const smallUrl = (image) => `/images/small/${image.id}.webp`;

// Approved profile photos of the members in a list (rows with photo_id), by
// image id.
export async function approvedPhotos(env, rows) {
  const ids = [...new Set(rows.map((r) => r.photo_id).filter(Boolean))];
  if (!ids.length) return {};
  const { results } = await env.DB.prepare(
    "SELECT * FROM images WHERE status = 'approved' AND id IN (SELECT value FROM json_each(?))",
  )
    .bind(JSON.stringify(ids)) // one value: D1 allows 100 per query
    .all();
  return Object.fromEntries(results.map((img) => [img.id, img]));
}

export async function loadImage(env, id) {
  return id ? env.DB.prepare("SELECT * FROM images WHERE id = ?").bind(id).first() : null;
}

// ---- Review ---------------------------------------------------------------------

export async function pending(env) {
  const { results } = await env.DB.prepare(
    `SELECT i.*, m.display_name AS uploaded_by_name,
            (SELECT id FROM items WHERE image_id = i.id) AS item_id,
            (SELECT name FROM items WHERE image_id = i.id) AS item_name,
            (SELECT display_name FROM members WHERE photo_id = i.id) AS profile_of
       FROM images i JOIN members m ON m.id = i.uploaded_by
      WHERE i.status = 'pending' ORDER BY i.created_at`,
  ).all();
  return results;
}

// A moderator's decision. Rejecting deletes the file and takes the image off
// the item or profile that uses it.
export async function review(env, imageId, reviewer, approve) {
  const image = await env.DB.prepare("SELECT * FROM images WHERE id = ? AND status = 'pending'").bind(imageId).first();
  if (!image) return false;
  const now = nowIso();
  const log = logStatement(env, reviewer, {
    action: approve ? "image_approved" : "image_rejected",
    targetType: "image",
    targetId: imageId,
    itemId: (await env.DB.prepare("SELECT id FROM items WHERE image_id = ?").bind(imageId).first())?.id ?? null,
    memberId: image.uploaded_by,
    at: now,
  });
  if (approve) {
    await env.DB.batch([
      env.DB.prepare("UPDATE images SET status = 'approved', reviewed_by = ?, reviewed_at = ? WHERE id = ?").bind(reviewer.id, now, imageId),
      log,
    ]);
    return true;
  }
  if (image.r2_key) await deleteFiles(env, image);
  await env.DB.batch([
    env.DB.prepare("UPDATE images SET status = 'rejected', reason = 'moderator', r2_key = NULL, reviewed_by = ?, reviewed_at = ? WHERE id = ?").bind(
      reviewer.id,
      now,
      imageId,
    ),
    env.DB.prepare("UPDATE items SET image_id = NULL WHERE image_id = ?").bind(imageId),
    env.DB.prepare("UPDATE members SET photo_id = NULL WHERE photo_id = ?").bind(imageId),
    log,
  ]);
  return true;
}
