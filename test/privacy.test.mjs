import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeEnv, previewEnv, call, login, lastCode, codeOnScreen } from "./helpers.mjs";
import { seedFile } from "./d1.mjs";

const get = (env, path, cookie) => call(env, path, { cookie });
const text = async (env, path, cookie) => (await get(env, path, cookie)).text();
const one = (env, sql, ...b) => env.DB.prepare(sql).bind(...b).first();

test("the privacy page is public and linked from every page", async () => {
  const env = makeEnv();
  const res = await get(env, "/privacy");
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<h1>Privacy<\/h1>/);
  assert.match(html, /__Host-session/);
  assert.match(html, /FDPIC/);
  assert.match(html, /run by Graham Cameron, in Switzerland/);
  assert.match(html, /<a href="mailto:privacy@goodshout\.club">/);
  assert.match(html, /<h2 id="security">[\s\S]*mailto:security@goodshout\.club/);
  assert.match(await text(env, "/categories"), /<footer class="page-foot"><a href="\/privacy">Privacy<\/a>/);
  assert.match(readFileSync(new URL("../public/index.html", import.meta.url), "utf8"), /href="\/privacy"/);
});

test("visitors get no cookies", async () => {
  const env = makeEnv();
  for (const path of ["/categories", "/privacy", "/items/seed-item-trattoria", "/members/seed-member-1", "/best/2026", "/login", "/search?q=pizza"]) {
    const res = await get(env, path);
    assert.equal(res.headers.get("Set-Cookie"), null, path);
  }
});

test("Your data: members only; counts and where to change each", async () => {
  const env = makeEnv();
  assert.equal((await get(env, "/me/data")).headers.get("Location"), "/login");
  const sam = await login(env, "member1@example.com");
  const html = await text(env, "/me/data", sam);
  assert.match(html, /member1@example\.com<\/span> <span class="muted">\(private\)<\/span>/);
  assert.match(html, /<th scope="row">Recommendations<\/th><td>2 recommendations<br>/);
  assert.match(html, /<td>2 people<br><span class="small"><a href="\/following">/);
  assert.match(html, /href="\/me\/export" download/);
  assert.match(await text(env, "/me", sam), /<a href="\/me\/data">Your data<\/a>/);
});

test("download: everything about the member, without secrets or reporters", async () => {
  const env = makeEnv();
  const sam = await login(env, "member1@example.com");
  const res = await get(env, "/me/export", sam);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("Content-Type"), /application\/json/);
  assert.match(res.headers.get("Content-Disposition"), /attachment; filename="good-shout-data-\d{4}-\d\d-\d\d\.json"/);
  const body = await res.text();
  const data = JSON.parse(body);
  assert.equal(data.profile.email, "member1@example.com");
  assert.equal(data.profile.invited_by, "Ada (admin)");
  assert.equal(data.recommendations.length, 2);
  assert.ok(data.recommendations.every((r) => r.link.startsWith("https://goodshout.example/items/")));
  assert.equal(data.comments.length, 1);
  assert.equal(data.saved_for_later.length, 1);
  assert.deepEqual(data.following.map((f) => f.member).sort(), ["Ada (admin)", "Robin"]);
  assert.equal(data.top_picks.length, 1);
  assert.equal(data.reports_made.length, 1);
  assert.equal(data.logins.length, 1);
  assert.doesNotMatch(body, /token_hash|code_hash|flagged_by/);
});

async function deleteWithCode(env, cookie) {
  const sent = await call(env, "/me/delete", { method: "POST", cookie });
  assert.equal(sent.status, 200);
  const page = await sent.text();
  const code = codeOnScreen(page) ?? lastCode(env);
  return call(env, "/me/delete/confirm", { method: "POST", cookie, form: { code } });
}

test("deleting an account needs an emailed code", async () => {
  const env = makeEnv();
  const sam = await login(env, "member1@example.com");
  assert.match(await text(env, "/me/delete", sam), /<button class="danger">Send me a code<\/button>/);
  await call(env, "/me/delete", { method: "POST", cookie: sam });
  const mail = env.EMAIL.sent.at(-1);
  assert.equal(mail.to, "member1@example.com");
  assert.match(mail.subject, /delete your Good Shout account/);
  assert.match(mail.text, /deletes your account for good/);
  const wrong = await call(env, "/me/delete/confirm", { method: "POST", cookie: sam, form: { code: "000000" } });
  assert.equal(wrong.status, 400);
  assert.equal((await one(env, "SELECT deleted_at FROM members WHERE id = 'seed-member-1'")).deleted_at, null);
  // The form can't be posted from another site.
  const cross = await call(env, "/me/delete/confirm", { method: "POST", cookie: sam, form: { code: lastCode(env) }, origin: "https://evil.example" });
  assert.equal(cross.status, 403);
});

test("deleting: own content goes, items stay credited to a former member", async () => {
  const env = makeEnv();
  const sam = await login(env, "member1@example.com");
  // Sam's profile photo, to check the file goes too.
  await env.DB.prepare("INSERT INTO images (id, r2_key, content_type, bytes, uploaded_by, status) VALUES ('img-sam', 'images/img-sam.png', 'image/png', 3, 'seed-member-1', 'approved')").run();
  await env.DB.prepare("UPDATE members SET photo_id = 'img-sam' WHERE id = 'seed-member-1'").run();
  await env.IMAGES.put("images/img-sam.png", new Uint8Array([1, 2, 3]));
  await env.DB.prepare("INSERT INTO invites (id, token_hash, created_by, note, expires_at) VALUES ('inv-1', 'h', 'seed-member-1', 'For Kim', '2099-01-01T00:00:00.000Z')").run();

  const res = await deleteWithCode(env, sam);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("Set-Cookie"), /__Host-session=; .*Max-Age=0/);
  assert.match(await res.text(), /Your account has been deleted/);

  const m = await one(env, "SELECT * FROM members WHERE id = 'seed-member-1'");
  assert.ok(m.deleted_at);
  assert.equal(m.display_name, "Former member");
  assert.equal(m.email, "deleted-seed-member-1@deleted.invalid");
  assert.equal(m.bio, null);
  assert.equal(m.photo_id, null);
  assert.equal(m.invited_by, null);
  for (const [table, col] of [["recommendations", "member_id"], ["comments", "member_id"], ["saves", "member_id"], ["best_picks", "member_id"], ["sessions", "member_id"], ["follows", "follower_id"], ["follows", "followed_id"]]) {
    assert.equal((await one(env, `SELECT count(*) AS n FROM ${table} WHERE ${col} = 'seed-member-1'`)).n, 0, `${table}.${col}`);
  }
  assert.equal((await one(env, "SELECT count(*) AS n FROM flags WHERE flagged_by = 'seed-member-1' AND status = 'open'")).n, 0);
  assert.equal((await one(env, "SELECT count(*) AS n FROM login_codes WHERE email = 'member1@example.com'")).n, 0);
  const invite = await one(env, "SELECT * FROM invites WHERE id = 'inv-1'");
  assert.ok(invite.revoked_at);
  assert.equal(invite.note, null);
  assert.equal(env.IMAGES.objects.has("images/img-sam.png"), false);
  assert.equal((await one(env, "SELECT status FROM images WHERE id = 'img-sam'")).status, "removed");

  // The item Sam added stays, now with nobody's name on it.
  const item = await text(env, "/items/seed-item-trattoria");
  assert.match(item, /Added by a former member/);
  assert.doesNotMatch(item, /Sam<|Heaters and blankets/);
  // No public page; can't log in; logged out.
  assert.equal((await get(env, "/members/seed-member-1")).status, 404);
  assert.equal((await get(env, "/me", sam)).headers.get("Location"), "/login");
  await call(env, "/login", { method: "POST", form: { email: "member1@example.com" } });
  assert.notEqual(env.EMAIL.sent.at(-1).subject, "Your Good Shout login code");
  // Gone from the admin's member list; the audit log records it.
  const ada = await login(env, "admin@example.com");
  const members = await text(env, "/admin/members", ada);
  assert.doesNotMatch(members, /member1@example\.com|deleted\.invalid/);
  assert.match(members, /Former member/, "as who invited Robin");
  assert.match(await text(env, "/admin/log", ada), /Deleted their own account/);
  // The same address can be invited again as a new member.
  assert.equal(await one(env, "SELECT id FROM members WHERE email = 'member1@example.com'"), null);
});

test("the last administrator can't delete their account", async () => {
  const env = makeEnv();
  await env.DB.prepare("UPDATE members SET role = 'member' WHERE id = 'seed-reviewer'").run();
  const ada = await login(env, "admin@example.com");
  assert.match(await text(env, "/me/delete", ada), /You&#39;re the only administrator/);
  const res = await call(env, "/me/delete", { method: "POST", cookie: ada });
  assert.equal(res.status, 400);
  assert.equal(env.EMAIL.sent.filter((m) => /delete/.test(m.subject)).length, 0);
});

test("Previews show the delete code on screen for seed members", async () => {
  const env = previewEnv();
  const robin = await login(env, "member2@example.com");
  const page = await (await call(env, "/me/delete", { method: "POST", cookie: robin })).text();
  assert.ok(codeOnScreen(page));
});

test("the preview seed brings back a seed member whose account was deleted", async () => {
  const env = makeEnv();
  const sam = await login(env, "member1@example.com");
  await deleteWithCode(env, sam);
  await env.DB.exec(readFileSync(seedFile, "utf8"));
  const m = await one(env, "SELECT * FROM members WHERE id = 'seed-member-1'");
  assert.equal(m.deleted_at, null);
  assert.equal(m.display_name, "Sam");
  assert.equal((await one(env, "SELECT count(*) AS n FROM recommendations WHERE member_id = 'seed-member-1'")).n, 2);
});

test("security.txt: contact, expiry within a year, canonical address", () => {
  const txt = readFileSync(new URL("../public/.well-known/security.txt", import.meta.url), "utf8");
  assert.match(txt, /^Contact: mailto:security@goodshout\.club$/m);
  assert.match(txt, /^Canonical: https:\/\/goodshout\.club\/\.well-known\/security\.txt$/m);
  const expires = Date.parse(txt.match(/^Expires: (.+)$/m)[1]);
  assert.ok(expires > Date.now(), "security.txt has expired: renew Expires (docs/plan.md)");
  assert.ok(expires < Date.now() + 400 * 24 * 60 * 60 * 1000, "Expires should be at most about a year away");
});
