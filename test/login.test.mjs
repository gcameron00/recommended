import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, previewEnv, call, sessionFrom, lastCode, codeOnScreen, login } from "./helpers.mjs";

test("production: a member gets a code by email and can log in with it", async () => {
  const env = makeEnv();
  const res = await call(env, "/login", { method: "POST", form: { email: "Member1@Example.com" } });
  const page = await res.text();
  assert.equal(res.status, 200);
  assert.equal(codeOnScreen(page), null, "production never shows the code");
  assert.equal(env.EMAIL.sent.length, 1);
  const msg = env.EMAIL.sent[0];
  assert.equal(msg.to, "member1@example.com");
  assert.deepEqual(msg.from, { email: "noreply@goodshout.club", name: "Good Shout" });

  const verified = await call(env, "/login/verify", { method: "POST", form: { email: "member1@example.com", code: lastCode(env) } });
  assert.equal(verified.status, 303);
  assert.equal(verified.headers.get("Location"), "/me");
  const cookie = sessionFrom(verified);
  assert.match(verified.headers.get("Set-Cookie"), /HttpOnly; SameSite=Lax/);
  assert.match(verified.headers.get("Set-Cookie"), /Secure/);

  const me = await (await call(env, "/me", { cookie })).text();
  assert.match(me, /Your profile/);
  assert.match(me, /value="Sam"/);
});

test("an unknown address gets the same page and no email", async () => {
  const env = makeEnv();
  const known = await (await call(env, "/login", { method: "POST", form: { email: "member1@example.com" } })).text();
  const unknown = await (await call(env, "/login", { method: "POST", form: { email: "nobody@example.com" } })).text();
  assert.equal(env.EMAIL.sent.length, 1);
  assert.equal(unknown.replaceAll("nobody@example.com", "X"), known.replaceAll("member1@example.com", "X"));
});

test("preview: sample members see the code on screen, nobody is emailed", async () => {
  const env = previewEnv();
  const page = await (await call(env, "/login", { method: "POST", form: { email: "member1@example.com" } })).text();
  assert.match(page, /Preview: no email was sent/);
  assert.ok(codeOnScreen(page));
  assert.equal(env.EMAIL.sent.length, 0);
  assert.match(page, /preview: test data only/);
});

test("preview: the reviewer address gets a real email and no code on screen", async () => {
  const env = previewEnv();
  const page = await (await call(env, "/login", { method: "POST", form: { email: "review@goodshout.club" } })).text();
  assert.equal(codeOnScreen(page), null);
  assert.equal(env.EMAIL.sent.length, 1);
  assert.equal(env.EMAIL.sent[0].to, "review@goodshout.club");
});

test("production does not fall back to showing the code when sending fails", async () => {
  const env = makeEnv({ allowed: ["someone-else@example.com"] });
  const { error } = console;
  console.error = () => {};
  let res;
  try {
    res = await call(env, "/login", { method: "POST", form: { email: "member1@example.com" } });
  } finally {
    console.error = error;
  }
  assert.equal(res.status, 500);
  const html = await res.text();
  assert.match(html, /Something went wrong/);
  assert.equal(codeOnScreen(html), null);
  assert.doesNotMatch(html, /\b\d{6}\b/);
});

test("wrong codes are counted and lock the code after five", async () => {
  const env = makeEnv();
  await call(env, "/login", { method: "POST", form: { email: "member1@example.com" } });
  const good = lastCode(env);
  const bad = good === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) {
    const res = await call(env, "/login/verify", { method: "POST", form: { email: "member1@example.com", code: bad } });
    assert.equal(res.status, 400);
    assert.match(await res.text(), /didn&#39;t work/);
  }
  const locked = await call(env, "/login/verify", { method: "POST", form: { email: "member1@example.com", code: good } });
  assert.equal(sessionFrom(locked), null);
  assert.match(await locked.text(), /didn&#39;t work/);
});

test("a code works once and expires", async () => {
  const env = makeEnv();
  await call(env, "/login", { method: "POST", form: { email: "member1@example.com" } });
  const code = lastCode(env);
  const first = await call(env, "/login/verify", { method: "POST", form: { email: "member1@example.com", code } });
  assert.ok(sessionFrom(first));
  const again = await call(env, "/login/verify", { method: "POST", form: { email: "member1@example.com", code } });
  assert.equal(sessionFrom(again), null);

  await call(env, "/login", { method: "POST", form: { email: "member1@example.com" } });
  await env.DB.prepare("UPDATE login_codes SET expires_at = '2000-01-01T00:00:00.000Z'").run();
  const expired = await call(env, "/login/verify", { method: "POST", form: { email: "member1@example.com", code: lastCode(env) } });
  assert.match(await expired.text(), /didn&#39;t work/);
});

test("a new code replaces the previous one", async () => {
  const env = makeEnv();
  await call(env, "/login", { method: "POST", form: { email: "member1@example.com" } });
  const old = lastCode(env);
  await call(env, "/login", { method: "POST", form: { email: "member1@example.com" } });
  if (old !== lastCode(env)) {
    const res = await call(env, "/login/verify", { method: "POST", form: { email: "member1@example.com", code: old } });
    assert.equal(sessionFrom(res), null);
  }
});

test("at most five codes an hour per address", async () => {
  const env = makeEnv();
  for (let i = 0; i < 5; i++) {
    assert.equal((await call(env, "/login", { method: "POST", form: { email: "member1@example.com" } })).status, 200);
  }
  const sixth = await call(env, "/login", { method: "POST", form: { email: "member1@example.com" } });
  assert.equal(sixth.status, 200, "the same answer as any other address");
  assert.equal(env.EMAIL.sent.length, 5);
  // The fifth code still works: the refused request didn't replace it.
  const verified = await call(env, "/login/verify", { method: "POST", form: { email: "member1@example.com", code: lastCode(env) } });
  assert.ok(sessionFrom(verified));
});

test("the hourly limit holds for requests sent at the same moment", async () => {
  const env = makeEnv();
  await Promise.all(Array.from({ length: 12 }, () => call(env, "/login", { method: "POST", form: { email: "member1@example.com" } })));
  assert.equal(env.EMAIL.sent.length, 5);
});

test("the five-try limit holds for guesses sent at the same moment", async () => {
  const env = makeEnv();
  await call(env, "/login", { method: "POST", form: { email: "member1@example.com" } });
  const good = lastCode(env);
  const guesses = Array.from({ length: 40 }, (_, i) => String((Number(good) + 1 + i) % 1_000_000).padStart(6, "0"));
  const all = await Promise.all(
    [...guesses, good].map((code) => call(env, "/login/verify", { method: "POST", form: { email: "member1@example.com", code } })),
  );
  assert.ok(all.every((res) => !sessionFrom(res)), "the right code came after the limit");
  assert.equal(await env.DB.prepare("SELECT max(attempts) AS n FROM login_codes").first("n"), 5);
});

test("the right code on the fifth try works", async () => {
  const env = makeEnv();
  await call(env, "/login", { method: "POST", form: { email: "member1@example.com" } });
  const good = lastCode(env);
  const verify = (code) => call(env, "/login/verify", { method: "POST", form: { email: "member1@example.com", code } });
  for (let i = 0; i < 4; i++) await verify(good === "000000" ? "111111" : "000000");
  assert.ok(sessionFrom(await verify(good)));
});

test("a code used twice at the same moment logs in once", async () => {
  const env = makeEnv();
  await call(env, "/login", { method: "POST", form: { email: "member1@example.com" } });
  const form = { email: "member1@example.com", code: lastCode(env) };
  const both = await Promise.all([1, 2].map(() => call(env, "/login/verify", { method: "POST", form })));
  assert.equal(both.filter(sessionFrom).length, 1);
});

test("log-in answers are the same for members and strangers", async () => {
  const env = makeEnv();
  const answers = async (email) => {
    const out = [];
    const add = async (path, form) => {
      const res = await call(env, path, { method: "POST", form });
      out.push(`${res.status} ${(await res.text()).replaceAll(email, "X")}`);
    };
    for (let i = 0; i < 6; i++) await add("/login", { email }); // past the hourly limit
    const bad = lastCode(env) === "000000" ? "111111" : "000000";
    for (let i = 0; i < 6; i++) await add("/login/verify", { email, code: bad }); // past the tries
    return out;
  };
  assert.deepEqual(await answers("member1@example.com"), await answers("nobody@example.com"));
});

test("suspended members can't log in, and their sessions stop working", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  await env.DB.prepare("UPDATE members SET status = 'suspended' WHERE id = 'seed-member-1'").run();
  assert.equal((await call(env, "/me", { cookie })).status, 303);
  await call(env, "/login", { method: "POST", form: { email: "member1@example.com" } });
  assert.equal(env.EMAIL.sent.length, 1, "only the code from before the suspension");
});

test("form posts from another site are refused", async () => {
  const env = makeEnv();
  const res = await call(env, "/login", { method: "POST", form: { email: "member1@example.com" }, origin: "https://evil.example" });
  assert.equal(res.status, 403);
  const none = await call(env, "/login", { method: "POST", form: { email: "member1@example.com" }, origin: null });
  assert.equal(none.status, 403);
  assert.equal(env.EMAIL.sent.length, 0);
});

test("log out ends this session; log out everywhere ends them all", async () => {
  const env = makeEnv();
  const a = await login(env, "member1@example.com");
  const b = await login(env, "member1@example.com");
  const out = await call(env, "/logout", { method: "POST", cookie: a });
  assert.match(out.headers.get("Set-Cookie"), /Max-Age=0/);
  assert.equal((await call(env, "/me", { cookie: a })).status, 303);
  assert.equal((await call(env, "/me", { cookie: b })).status, 200);

  const c = await login(env, "member1@example.com");
  await call(env, "/logout/all", { method: "POST", cookie: c });
  assert.equal((await call(env, "/me", { cookie: b })).status, 303);
  assert.equal((await call(env, "/me", { cookie: c })).status, 303);
});

test("pages that need a login redirect to it", async () => {
  const env = makeEnv();
  const res = await call(env, "/me");
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("Location"), "/login");
});

test("pages and emails carry the Good Shout brand", async () => {
  const env = makeEnv();
  const page = await (await call(env, "/login")).text();
  assert.match(page, /<title>Log in · Good Shout<\/title>/);
  await call(env, "/login", { method: "POST", form: { email: "member1@example.com" } });
  assert.equal(env.EMAIL.sent[0].subject, "Your Good Shout login code");
  assert.equal(env.EMAIL.sent[0].from.name, "Good Shout");
});
