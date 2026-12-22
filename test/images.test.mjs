import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, fakeAI, call, login, lastCode } from "./helpers.mjs";
import { stripMetadata, sniffType, MAX_BYTES, smallKey } from "../src/images.js";

// ---- Test images ------------------------------------------------------------

const bytes = (...parts) => {
  const arrays = parts.map((p) => (typeof p === "string" ? new TextEncoder().encode(p) : Uint8Array.from(p)));
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of arrays) {
    out.set(a, o);
    o += a.length;
  }
  return out;
};
const seg = (marker, payload) => {
  const p = typeof payload === "string" ? new TextEncoder().encode(payload) : payload;
  const len = p.length + 2;
  return bytes([0xff, marker, len >> 8, len & 0xff], p);
};
// A JPEG with a JFIF header, an EXIF segment holding a GPS position, a
// comment, a colour profile, then image data.
const JPEG = bytes(
  [0xff, 0xd8],
  seg(0xe0, "JFIF\0\x01\x01"),
  seg(0xe1, "Exif\0\0GPSLatitude=47.55;GPSLongitude=7.58"),
  seg(0xfe, "secret comment"),
  seg(0xe2, "ICC_PROFILE\0colour"),
  seg(0xdb, "quant-table"),
  [0xff, 0xda, 0x00, 0x04, 0x01, 0x02],
  "IMAGEDATA",
  [0xff, 0xd9],
);
const jpegFile = (name = "photo.jpg", data = JPEG) => new File([data], name, { type: "image/jpeg" });

const u32 = (n) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const pngChunk = (type, data) => bytes(u32(data.length), type, data, [0, 0, 0, 0]);
const PNG = bytes(
  [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  pngChunk("IHDR", "0123456789abc"),
  pngChunk("tEXt", "Comment\0GPS 47.55 7.58"),
  pngChunk("eXIf", "exif-data"),
  pngChunk("IDAT", "pixels"),
  pngChunk("IEND", ""),
);

const le32 = (n) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
const riffChunk = (type, data) => bytes(type, le32(data.length), data, data.length % 2 ? [0] : []);
const webpBody = bytes(
  "WEBP",
  riffChunk("VP8X", bytes([0x08 | 0x04 | 0x10, 0, 0, 0], [0, 0, 0, 0, 0, 0])),
  riffChunk("VP8 ", "frame-data"),
  riffChunk("EXIF", "GPS 47.55 7.58"),
  riffChunk("XMP ", "<xmp/>"),
);
const WEBP = bytes("RIFF", le32(webpBody.length), webpBody);

const has = (data, text) => new TextDecoder("latin1").decode(data).includes(text);

// ---- Helpers ------------------------------------------------------------------

async function setJoined(env, memberId, daysAgo) {
  await env.DB.prepare("UPDATE members SET created_at = ? WHERE id = ?")
    .bind(new Date(Date.now() - daysAgo * 86400000).toISOString(), memberId)
    .run();
}

async function addWithImage(env, cookie, file, name = "Photo place") {
  const res = await call(env, "/items/new/tv-series", { method: "POST", multipart: [["name", name], ["image", file]], cookie });
  const id = res.headers.get("Location")?.match(/^\/items\/([\w-]+)$/)?.[1];
  return { res, id };
}

const itemImage = (env, itemId) =>
  env.DB.prepare("SELECT im.* FROM items it JOIN images im ON im.id = it.image_id WHERE it.id = ?").bind(itemId).first();

// ---- Cleaning -----------------------------------------------------------------

test("file types are recognised from their bytes, not their names", () => {
  assert.equal(sniffType(JPEG), "image/jpeg");
  assert.equal(sniffType(PNG), "image/png");
  assert.equal(sniffType(WEBP), "image/webp");
  assert.equal(sniffType(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>")), null);
});

test("hidden metadata is removed from JPEG, PNG and WebP", () => {
  const jpeg = stripMetadata(JPEG, "image/jpeg");
  assert.ok(!has(jpeg, "GPSLatitude") && !has(jpeg, "secret comment"));
  assert.ok(has(jpeg, "JFIF") && has(jpeg, "ICC_PROFILE") && has(jpeg, "IMAGEDATA"));
  assert.deepEqual([...jpeg.subarray(0, 2)], [0xff, 0xd8]);
  assert.deepEqual([...jpeg.subarray(-2)], [0xff, 0xd9]);

  const png = stripMetadata(PNG, "image/png");
  assert.ok(!has(png, "GPS") && !has(png, "eXIf"));
  assert.ok(has(png, "IHDR") && has(png, "IDAT") && has(png, "IEND"));

  const webp = stripMetadata(WEBP, "image/webp");
  assert.ok(!has(webp, "GPS") && !has(webp, "XMP "));
  assert.ok(has(webp, "VP8 ") && has(webp, "frame-data"));
  const riffSize = webp[4] | (webp[5] << 8) | (webp[6] << 16) | (webp[7] << 24);
  assert.equal(riffSize, webp.length - 8, "RIFF size updated");
  const flags = webp[20];
  assert.equal(flags & 0x0c, 0, "EXIF and XMP flags cleared");
  assert.equal(flags & 0x10, 0x10, "other flags kept");

  assert.equal(stripMetadata(bytes([0xff, 0xd8, 0x00]), "image/jpeg"), null, "damaged files are refused");
});

// ---- Uploading ----------------------------------------------------------------

test("an established member's image goes live, cleaned, and is cached publicly", async () => {
  const env = makeEnv();
  await setJoined(env, "seed-member-1", 60);
  const cookie = await login(env, "member1@example.com");
  const { res, id } = await addWithImage(env, cookie, jpegFile());
  assert.equal(res.status, 303);
  const image = await itemImage(env, id);
  assert.equal(image.status, "approved");
  assert.equal(image.content_type, "image/jpeg");
  const stored = env.IMAGES.objects.get(image.r2_key);
  assert.ok(stored && !has(stored.bytes, "GPSLatitude"), "stored without GPS");

  const call0 = env.AI.calls[0];
  assert.equal(call0.model, "@cf/cloudflare/clef-flash");
  assert.match(call0.input.images[0], /^data:image\/jpeg;base64,/);
  assert.deepEqual(Object.keys(call0.input.questions), ["sexual", "violence", "hate", "private"]);

  const page = await (await call(env, `/items/${id}`)).text();
  assert.match(page, new RegExp(`<img src="/images/${image.id}.jpg" alt="Photo place"`));

  const served = await call(env, `/images/${image.id}.jpg`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get("Content-Type"), "image/jpeg");
  assert.equal(served.headers.get("Cache-Control"), "public, max-age=3600");
  assert.match(served.headers.get("Content-Security-Policy"), /sandbox/);
  assert.equal(served.headers.get("Set-Cookie"), null);
  assert.equal((await call(env, `/images/${image.id}.png`)).status, 404, "wrong extension");
});

test("a new member's image waits for a moderator", async () => {
  const env = makeEnv();
  await setJoined(env, "seed-member-2", 2);
  const robin = await login(env, "member2@example.com");
  const { id } = await addWithImage(env, robin, jpegFile());
  const image = await itemImage(env, id);
  assert.equal(image.status, "pending");
  assert.equal(image.reason, "new_member");

  assert.equal((await call(env, `/images/${image.id}.jpg`)).status, 404, "hidden from visitors");
  assert.doesNotMatch(await (await call(env, `/items/${id}`)).text(), /<img src="\/images/);
  const own = await call(env, `/images/${image.id}.jpg`, { cookie: robin });
  assert.equal(own.status, 200);
  assert.equal(own.headers.get("Cache-Control"), "private, no-store");
  assert.match(await (await call(env, `/items/${id}`, { cookie: robin })).text(), /Waiting for a moderator/);

  const mo = await login(env, "moderator@example.com");
  const queue = await (await call(env, "/review/images", { cookie: mo })).text();
  assert.match(queue, /New member/);
  assert.match(queue, /Photo place/);
  await call(env, `/review/images/${image.id}/approve`, { method: "POST", cookie: mo });
  assert.equal((await call(env, `/images/${image.id}.jpg`)).status, 200, "public once approved");
  assert.equal((await itemImage(env, id)).reviewed_by, "seed-moderator");
});

test("moderators and administrators are never held as new members", async () => {
  const env = makeEnv();
  await setJoined(env, "seed-moderator", 1);
  const mo = await login(env, "moderator@example.com");
  const { id } = await addWithImage(env, mo, jpegFile());
  assert.equal((await itemImage(env, id)).status, "approved");
});

test("a moderator rejecting an image deletes it and takes it off the item", async () => {
  const env = makeEnv();
  await setJoined(env, "seed-member-2", 2);
  const robin = await login(env, "member2@example.com");
  const { id } = await addWithImage(env, robin, jpegFile());
  const image = await itemImage(env, id);
  const admin = await login(env, "admin@example.com");
  await call(env, `/review/images/${image.id}/reject`, { method: "POST", cookie: admin });
  assert.equal(env.IMAGES.objects.size, 0);
  assert.equal(await env.DB.prepare("SELECT image_id FROM items WHERE id = ?").bind(id).first("image_id"), null);
  assert.equal(await env.DB.prepare("SELECT status FROM images WHERE id = ?").bind(image.id).first("status"), "rejected");
});

test("the AI check rejects clear cases and holds doubtful ones", async () => {
  const blocked = makeEnv({ ai: fakeAI({ scores: { sexual: 0.97 } }) });
  await setJoined(blocked, "seed-member-1", 60);
  let cookie = await login(blocked, "member1@example.com");
  const res = await addWithImage(blocked, cookie, jpegFile(), "Blocked");
  assert.equal(res.res.status, 400);
  assert.match(await res.res.text(), /can&#39;t be used here/);
  assert.equal(blocked.IMAGES.objects.size, 0, "nothing stored");
  assert.equal(await blocked.DB.prepare("SELECT count(*) AS n FROM items WHERE name = 'Blocked'").first("n"), 0);
  const row = await blocked.DB.prepare("SELECT * FROM images").first();
  assert.equal(row.status, "rejected");
  assert.equal(row.reason, "ai_blocked");
  assert.equal(JSON.parse(row.check_result).sexual, 0.97);

  const doubtful = makeEnv({ ai: fakeAI({ scores: { violence: 0.55 } }) });
  await setJoined(doubtful, "seed-member-1", 60);
  cookie = await login(doubtful, "member1@example.com");
  const { id } = await addWithImage(doubtful, cookie, jpegFile());
  const image = await itemImage(doubtful, id);
  assert.equal(image.status, "pending");
  assert.equal(image.reason, "ai_doubtful");
});

test("if the AI check is unavailable, the image is held, not lost", async () => {
  for (const ai of [fakeAI({ fail: true }), undefined]) {
    const env = makeEnv({ ai });
    if (!ai) delete env.AI;
    await setJoined(env, "seed-member-1", 60);
    const cookie = await login(env, "member1@example.com");
    const { id } = await addWithImage(env, cookie, jpegFile());
    const image = await itemImage(env, id);
    assert.equal(image.status, "pending");
    assert.equal(image.reason, "ai_unavailable");
  }
});

test("non-images, SVGs, damaged and oversized files are refused", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  for (const [file, message] of [
    [new File(["just text"], "fake.jpg", { type: "image/jpeg" }), /Use a JPEG, PNG or WebP/],
    [new File(["<svg xmlns='http://www.w3.org/2000/svg'/>"], "x.svg", { type: "image/svg+xml" }), /Use a JPEG, PNG or WebP/],
    [jpegFile("broken.jpg", bytes([0xff, 0xd8, 0xff, 0xe1, 0x00])), /looks damaged/],
    [new File([new Uint8Array(MAX_BYTES + 1)], "big.jpg", { type: "image/jpeg" }), /too large/],
  ]) {
    const { res } = await addWithImage(env, cookie, file, "Refused");
    assert.equal(res.status, 400);
    assert.match(await res.text(), message);
  }
  assert.equal(env.IMAGES.objects.size, 0);
  assert.equal(env.AI.calls.length, 0, "the AI isn't asked about non-images");
});

test("replacing or removing an item's image deletes the old file", async () => {
  const env = makeEnv();
  await setJoined(env, "seed-member-1", 60);
  const cookie = await login(env, "member1@example.com");
  const { id } = await addWithImage(env, cookie, jpegFile());
  const first = await itemImage(env, id);

  await call(env, `/items/${id}/edit`, { method: "POST", multipart: [["name", "Photo place"], ["image", new File([PNG], "new.png", { type: "image/png" })]], cookie });
  const second = await itemImage(env, id);
  assert.notEqual(second.id, first.id);
  assert.equal(second.content_type, "image/png");
  assert.ok(!env.IMAGES.objects.has(first.r2_key));
  assert.equal(await env.DB.prepare("SELECT status FROM images WHERE id = ?").bind(first.id).first("status"), "removed");

  const form = await (await call(env, `/items/${id}/edit`, { cookie })).text();
  assert.match(form, /enctype="multipart\/form-data"/);
  assert.match(form, /Remove the current image/);

  await call(env, `/items/${id}/edit`, { method: "POST", multipart: [["name", "Photo place"], ["remove_image", "1"]], cookie });
  assert.equal(await env.DB.prepare("SELECT image_id FROM items WHERE id = ?").bind(id).first("image_id"), null);
  assert.equal(env.IMAGES.objects.size, 0);
});

test("members add, see and remove their profile photo", async () => {
  const env = makeEnv();
  await setJoined(env, "seed-member-1", 60);
  const cookie = await login(env, "member1@example.com");
  const up = await call(env, "/me/photo", { method: "POST", multipart: [["photo", new File([WEBP], "me.webp", { type: "image/webp" })]], cookie });
  assert.equal(up.headers.get("Location"), "/me?photo=approved");
  const me = await (await call(env, "/me?photo=approved", { cookie })).text();
  assert.match(me, /Photo updated/);
  assert.match(me, /<img src="\/images\/[\w-]+\.webp" alt="Photo of Sam"/);

  const bad = await call(env, "/me/photo", { method: "POST", multipart: [["photo", new File(["nope"], "x.jpg")]], cookie });
  assert.equal(bad.status, 400);
  assert.match(await bad.text(), /Use a JPEG, PNG or WebP/);

  await call(env, "/me/photo/remove", { method: "POST", cookie });
  assert.equal(await env.DB.prepare("SELECT photo_id FROM members WHERE id = 'seed-member-1'").first("photo_id"), null);
  assert.equal(env.IMAGES.objects.size, 0);
});

// A stand-in for Cloudflare's cache (caches.default) while `fn` runs.
async function withCache(fn) {
  const stored = new Map();
  globalThis.caches = {
    default: {
      match: async (key) => stored.get(key.url)?.clone(),
      put: async (key, res) => void stored.set(key.url, new Response(await res.arrayBuffer(), { headers: res.headers })),
    },
  };
  try {
    return await fn(stored);
  } finally {
    delete globalThis.caches;
  }
}

async function addPhoto(env, cookie, file = jpegFile()) {
  await call(env, "/me/photo", { method: "POST", cookie, multipart: [["photo", file]] });
  const id = await env.DB.prepare("SELECT photo_id FROM members WHERE id = 'seed-member-1'").first("photo_id");
  return `/images/${id}.jpg`;
}

test("a cached photo stops being served as soon as it's removed, replaced or its account deleted", async () => {
  const removals = {
    removed: (env, cookie) => call(env, "/me/photo/remove", { method: "POST", cookie, form: {} }),
    replaced: (env, cookie) => addPhoto(env, cookie),
    "account deleted": async (env, cookie) => {
      await call(env, "/me/delete", { method: "POST", cookie });
      return call(env, "/me/delete/confirm", { method: "POST", cookie, form: { code: lastCode(env) } });
    },
  };
  for (const [how, remove] of Object.entries(removals)) {
    await withCache(async (stored) => {
      const env = makeEnv();
      await setJoined(env, "seed-member-1", 60);
      const cookie = await login(env, "member1@example.com");
      const path = await addPhoto(env, cookie);
      assert.equal((await call(env, path)).status, 200);
      assert.equal(stored.size, 1, "in the cache");
      await remove(env, cookie);
      assert.equal(stored.size, 1, "still in the cache");
      assert.equal((await call(env, path)).status, 404, how);
      const etag = `"${path.match(/images\/(.+)\.jpg/)[1]}"`;
      assert.equal((await call(env, path, { headers: { "If-None-Match": etag } })).status, 404, `${how}: a browser asking again`);
    });
  }
});

test("a cached image is served without reading the store, and once whatever the query", async () => {
  await withCache(async (stored) => {
    const env = makeEnv();
    await setJoined(env, "seed-member-1", 60);
    const path = await addPhoto(env, await login(env, "member1@example.com"));
    const first = new Uint8Array(await (await call(env, path)).arrayBuffer());
    // A copy stored before December 2026 told browsers to keep it for a year.
    const [key] = stored.keys();
    stored.set(key, new Response(first, { headers: { "Cache-Control": "public, max-age=31536000, immutable" } }));
    env.IMAGES.get = async () => assert.fail("read the store");
    const again = await call(env, `${path}?x=1`);
    assert.deepEqual(new Uint8Array(await again.arrayBuffer()), first);
    assert.equal(again.headers.get("Content-Type"), "image/jpeg");
    assert.equal(again.headers.get("Cache-Control"), "public, max-age=3600");
    assert.equal(stored.size, 1);

    const unchanged = await call(env, path, { headers: { "If-None-Match": again.headers.get("ETag") } });
    assert.equal(unchanged.status, 304);
    assert.equal(await unchanged.text(), "");
  });
});

test("an image waiting for review is never put in the cache", async () => {
  await withCache(async (stored) => {
    const env = makeEnv();
    await setJoined(env, "seed-member-1", 1);
    const cookie = await login(env, "member1@example.com");
    const path = await addPhoto(env, cookie);
    const own = await call(env, path, { cookie });
    assert.equal(own.status, 200);
    assert.equal(own.headers.get("ETag"), null);
    assert.equal(stored.size, 0);
  });
});

test("only moderators and administrators see and act on the review queue", async () => {
  const env = makeEnv();
  await setJoined(env, "seed-member-2", 2);
  const robin = await login(env, "member2@example.com");
  const { id } = await addWithImage(env, robin, jpegFile());
  const image = await itemImage(env, id);
  assert.equal((await call(env, "/review/images", { cookie: robin })).status, 403);
  assert.equal((await call(env, `/review/images/${image.id}/approve`, { method: "POST", cookie: robin })).status, 403);
  assert.equal((await call(env, "/review/images")).headers.get("Location"), "/login");
  assert.equal((await itemImage(env, id)).status, "pending");

  const nav = await (await call(env, "/me", { cookie: robin })).text();
  assert.doesNotMatch(nav, /href="\/review\/flags"/);
  const mo = await login(env, "moderator@example.com");
  assert.match(await (await call(env, "/me", { cookie: mo })).text(), /href="\/review\/flags"/);
});

// ---- Small copies -------------------------------------------------------------

const small = (path) => path.replace(/images\/(.+)\.jpg/, "images/small/$1.webp");
const idOf = (path) => path.match(/images\/(.+)\.jpg/)[1];

async function withPhoto(joined = 60) {
  const env = makeEnv();
  await setJoined(env, "seed-member-1", joined);
  const cookie = await login(env, "member1@example.com");
  const path = await addPhoto(env, cookie);
  return { env, cookie, path, id: idOf(path) };
}

test("a small copy is made once, when first asked for, and kept", async () => {
  const { env, path, id } = await withPhoto();
  assert.equal(env.RESIZER.calls, 0);
  for (let i = 0; i < 3; i++) {
    const res = await call(env, small(path));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Content-Type"), "image/webp");
    assert.equal(res.headers.get("Cache-Control"), "public, max-age=3600");
    assert.match(res.headers.get("Content-Security-Policy"), /sandbox/);
    assert.equal(await res.text(), "small 600 scale-down image/webp");
  }
  assert.equal(env.RESIZER.calls, 1);
  assert.ok(env.IMAGES.objects.has(smallKey(id)));

  const etag = `"${id}-small"`;
  assert.equal((await call(env, small(path), { headers: { "If-None-Match": etag } })).status, 304);
  assert.equal((await call(env, path, { headers: { "If-None-Match": etag } })).status, 200, "not the full image's tag");
  assert.equal((await call(env, `/images/small/${id}.jpg`)).status, 404);
  assert.equal((await call(env, "/images/small/nope.webp")).status, 404);
});

test("the full image stands in when a small copy can't be made", async () => {
  await withCache(async (stored) => {
    const { env, path, id } = await withPhoto();
    env.RESIZER.fail = true;
    const { error } = console;
    console.error = () => {};
    try {
      for (let i = 0; i < 3; i++) {
        const res = await call(env, small(path));
        assert.equal(res.status, 200);
        assert.equal(res.headers.get("Content-Type"), "image/jpeg");
        assert.equal(res.headers.get("ETag"), `"${id}"`);
        assert.ok(has(new Uint8Array(await res.arrayBuffer()), "IMAGEDATA"));
      }
    } finally {
      console.error = error;
    }
    assert.equal(env.RESIZER.calls, 1, "the next try waits for the cache");
    assert.equal([...stored.values()][0].headers.get("Cache-Control"), "public, max-age=3600");
    assert.ok(!env.IMAGES.objects.has(smallKey(id)));

    stored.clear(); // an hour later
    env.RESIZER.fail = false;
    assert.equal((await call(env, small(path))).headers.get("Content-Type"), "image/webp");
    stored.clear();
    env.RESIZER = undefined;
    env.IMAGES.objects.delete(smallKey(id));
    assert.equal((await call(env, small(path))).headers.get("Content-Type"), "image/jpeg", "without the binding");
  });
});

test("the small copy goes with the image, even one being made at the time", async () => {
  await withCache(async () => {
    const { env, cookie, path } = await withPhoto();
    await call(env, small(path));
    assert.equal(env.IMAGES.objects.size, 2);
    await call(env, "/me/photo/remove", { method: "POST", cookie });
    assert.equal(env.IMAGES.objects.size, 0);
    assert.equal((await call(env, small(path))).status, 404, "though it's cached");
  });

  const { env, cookie, path } = await withPhoto();
  env.RESIZER.during = () => call(env, "/me/photo/remove", { method: "POST", cookie });
  assert.equal((await call(env, small(path))).status, 404);
  assert.equal(env.IMAGES.objects.size, 0);

  const other = await withPhoto();
  await call(other.env, small(other.path));
  await call(other.env, "/me/delete", { method: "POST", cookie: other.cookie });
  await call(other.env, "/me/delete/confirm", { method: "POST", cookie: other.cookie, form: { code: lastCode(other.env) } });
  assert.equal(other.env.IMAGES.objects.size, 0, "account deleted");
});

test("an image waiting for review has no small copy, for anyone", async () => {
  const { env, cookie, path } = await withPhoto(1);
  assert.equal((await call(env, small(path), { cookie })).status, 404);
  assert.equal((await call(env, small(path), { cookie: await login(env, "admin@example.com") })).status, 404);
  assert.equal(env.RESIZER.calls, 0);
  assert.match(await (await call(env, "/members/seed-member-1", { cookie })).text(), new RegExp(`class="profile-avatar" src="${path}"`));
});
