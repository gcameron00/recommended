import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, previewEnv, call, sessionFrom, lastCode, codeOnScreen, login } from "./helpers.mjs";

async function createInvite(env, cookie, note = "For Alex") {
  const page = await (await call(env, "/admin/invites", { method: "POST", form: { note }, cookie })).text();
  const link = page.match(/value="https:\/\/[^"]+(\/join\/[\w-]+)"/)?.[1];
  assert.ok(link, "invite link shown once");
  return link;
}

test("an admin invites someone, who joins after confirming their email", async () => {
  const env = makeEnv();
  const admin = await login(env, "admin@example.com");
  const link = await createInvite(env, admin);

  const joinPage = await (await call(env, link)).text();
  assert.match(joinPage, /Ada \(admin\) has invited you/);

  const res = await call(env, link, { method: "POST", form: { display_name: "Alex", email: "Alex@Example.org" } });
  assert.equal(res.status, 200);
  assert.equal(env.EMAIL.sent.at(-1).to, "alex@example.org");
  assert.match(env.EMAIL.sent.at(-1).subject, /sign-up code/);
  assert.equal(await env.DB.prepare("SELECT count(*) AS n FROM members WHERE email = 'alex@example.org'").first("n"), 0, "not a member until the code is entered");

  const verified = await call(env, "/login/verify", { method: "POST", form: { email: "alex@example.org", code: lastCode(env) } });
  assert.equal(verified.headers.get("Location"), "/me?welcome=1");
  const cookie = sessionFrom(verified);
  assert.match(await (await call(env, "/me?welcome=1", { cookie })).text(), /Welcome, Alex/);

  const alex = await env.DB.prepare("SELECT * FROM members WHERE email = 'alex@example.org'").first();
  assert.equal(alex.invited_by, "seed-admin");
  assert.equal(alex.role, "member");
  const invite = await env.DB.prepare("SELECT * FROM invites").first();
  assert.equal(invite.used_by, alex.id);

  const reuse = await call(env, link);
  assert.equal(reuse.status, 404);
});

test("preview: joining with a sample address shows the code on screen", async () => {
  const env = previewEnv();
  const admin = await login(env, "admin@example.com");
  const link = await createInvite(env, admin);
  const page = await (await call(env, link, { method: "POST", form: { display_name: "Pat", email: "pat@example.com" } })).text();
  assert.ok(codeOnScreen(page));
  assert.equal(env.EMAIL.sent.length, 0);
});

test("an invite can't create two members, even if two people start joining", async () => {
  const env = makeEnv();
  const admin = await login(env, "admin@example.com");
  const link = await createInvite(env, admin);
  await call(env, link, { method: "POST", form: { display_name: "One", email: "one@example.org" } });
  const codeOne = lastCode(env);
  await call(env, link, { method: "POST", form: { display_name: "Two", email: "two@example.org" } });
  const codeTwo = lastCode(env);

  assert.ok(sessionFrom(await call(env, "/login/verify", { method: "POST", form: { email: "one@example.org", code: codeOne } })));
  const second = await call(env, "/login/verify", { method: "POST", form: { email: "two@example.org", code: codeTwo } });
  assert.equal(sessionFrom(second), null);
  assert.equal(second.status, 404);
  assert.equal(await env.DB.prepare("SELECT count(*) AS n FROM members WHERE email LIKE '%@example.org'").first("n"), 1);
});

test("joining with an address that's already a member points to log in", async () => {
  const env = makeEnv();
  const admin = await login(env, "admin@example.com");
  const link = await createInvite(env, admin);
  const page = await (await call(env, link, { method: "POST", form: { display_name: "Sam again", email: "member1@example.com" } })).text();
  assert.match(page, /already have an account/);
  assert.equal(env.EMAIL.sent.length, 1, "only the admin's login code");
});

test("revoked and expired invites stop working", async () => {
  const env = makeEnv();
  const admin = await login(env, "admin@example.com");
  const link = await createInvite(env, admin);
  const { id } = await env.DB.prepare("SELECT id FROM invites").first();
  await call(env, `/admin/invites/${id}/revoke`, { method: "POST", cookie: admin });
  assert.equal((await call(env, link)).status, 404);

  const link2 = await createInvite(env, admin);
  await env.DB.prepare("UPDATE invites SET expires_at = '2000-01-01T00:00:00.000Z' WHERE revoked_at IS NULL").run();
  assert.equal((await call(env, link2)).status, 404);
});

test("only administrators can use the admin pages", async () => {
  const env = makeEnv();
  assert.equal((await call(env, "/admin/invites")).headers.get("Location"), "/login");
  const member = await login(env, "member1@example.com");
  const moderator = await login(env, "moderator@example.com");
  for (const cookie of [member, moderator]) {
    assert.equal((await call(env, "/admin/invites", { cookie })).status, 403);
    assert.equal((await call(env, "/admin/invites", { method: "POST", form: {}, cookie })).status, 403);
    assert.equal((await call(env, "/admin/members/seed-member-2/role", { method: "POST", form: { role: "admin" }, cookie })).status, 403);
  }
  assert.equal(await env.DB.prepare("SELECT count(*) AS n FROM invites").first("n"), 0);
  assert.equal(await env.DB.prepare("SELECT role FROM members WHERE id = 'seed-member-2'").first("role"), "member");
});

test("admins change other members' roles, but not their own", async () => {
  const env = makeEnv();
  const admin = await login(env, "admin@example.com");
  await call(env, "/admin/members/seed-member-1/role", { method: "POST", form: { role: "moderator" }, cookie: admin });
  assert.equal(await env.DB.prepare("SELECT role FROM members WHERE id = 'seed-member-1'").first("role"), "moderator");

  const own = await call(env, "/admin/members/seed-admin/role", { method: "POST", form: { role: "member" }, cookie: admin });
  assert.equal(own.status, 400);
  const bogus = await call(env, "/admin/members/seed-member-1/role", { method: "POST", form: { role: "owner" }, cookie: admin });
  assert.equal(bogus.status, 400);
  assert.equal(await env.DB.prepare("SELECT role FROM members WHERE id = 'seed-admin'").first("role"), "admin");
});

test("admins set the new-member limit, within range", async () => {
  const env = makeEnv();
  const admin = await login(env, "admin@example.com");
  const ok = await call(env, "/admin/settings", { method: "POST", form: { new_member_period_days: "30", new_member_daily_posts: "3" }, cookie: admin });
  assert.equal(ok.headers.get("Location"), "/admin/settings?saved=1");
  assert.equal(await env.DB.prepare("SELECT value FROM settings WHERE key = 'new_member_period_days'").first("value"), "30");

  const bad = await call(env, "/admin/settings", { method: "POST", form: { new_member_period_days: "-1", new_member_daily_posts: "3" }, cookie: admin });
  assert.equal(bad.status, 400);
  assert.equal(await env.DB.prepare("SELECT value FROM settings WHERE key = 'new_member_period_days'").first("value"), "30");
});

test("members edit their profile, and names are escaped on every page", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const res = await call(env, "/me", { method: "POST", form: { display_name: "<script>alert(1)</script>", bio: "Likes TV & films" }, cookie });
  assert.equal(res.headers.get("Location"), "/me?saved=1");
  const page = await (await call(env, "/me?saved=1", { cookie })).text();
  assert.doesNotMatch(page, /<script>alert/);
  assert.match(page, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(page, /Likes TV &amp; films/);

  const empty = await call(env, "/me", { method: "POST", form: { display_name: "   " }, cookie });
  assert.equal(empty.status, 400);
});

test("pages are served with security headers", async () => {
  const env = makeEnv();
  const res = await call(env, "/login");
  assert.match(res.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
  assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(res.headers.get("Cache-Control"), "no-store");
});
