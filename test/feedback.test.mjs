import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, previewEnv, call, login, codeOnScreen, lastCode, fakeQueue } from "./helpers.mjs";
import { senderRef } from "../src/feedback.js";

const get = (env, path, cookie, headers = {}) => call(env, path, { cookie, headers });
const text = async (env, path, cookie) => (await get(env, path, cookie)).text();
const send = (env, cookie, form, headers = {}) => call(env, "/feedback", { method: "POST", cookie, form, headers });
const sentRows = (env, id = "seed-member-1") =>
  env.DB.prepare("SELECT count(*) AS n FROM feedback_sent WHERE member_id = ?").bind(id).first("n");

test("feedback is for members: visitors are sent to log in and see no link", async () => {
  const env = makeEnv();
  const res = await get(env, "/feedback");
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("Location"), "/login");
  assert.equal((await send(env, null, { type: "bug", text: "x" })).status, 303);
  assert.doesNotMatch(await text(env, "/categories"), /Send feedback/);
  assert.equal(env.FEEDBACK_QUEUE.sent.length, 0);
});

test("members get the link in the footer, on their profile and on Not found pages", async () => {
  const env = makeEnv();
  const sam = await login(env, "member1@example.com");
  assert.match(
    await text(env, "/categories", sam),
    /<footer class="page-foot"><a href="\/privacy">Privacy<\/a> · <a href="\/feedback\?from=%2Fcategories">Send feedback<\/a> · No ads/,
  );
  assert.doesNotMatch(await text(env, "/feedback", sam), /<footer[^>]*>.*Send feedback/);
  assert.match(await text(env, "/me", sam), /<a href="\/feedback\?from=%2Fme">Send feedback<\/a>/);
  const missing = await get(env, "/items/no-such-item", sam);
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /href="\/feedback\?from=%2Fitems%2Fno-such-item">Expected something here\? Tell us/);
  assert.doesNotMatch(await text(env, "/items/no-such-item"), /Tell us/);
});

test("an error gives a page with a way to tell us, and is logged", async () => {
  const env = makeEnv();
  const sam = await login(env, "member1@example.com");
  const db = env.DB;
  env.DB = {
    prepare(sql) {
      if (sql.includes("FROM best_picks")) throw new Error("database hiccup");
      return db.prepare(sql);
    },
    batch: (s) => db.batch(s),
  };
  const logs = [];
  const { error } = console;
  console.error = (...a) => logs.push(a.join(" "));
  let res;
  try {
    res = await get(env, "/me/export", sam);
  } finally {
    console.error = error;
  }
  assert.equal(res.status, 500);
  const html = await res.text();
  assert.match(html, /Something went wrong/);
  assert.match(html, /href="\/feedback\?from=%2Fme%2Fexport">Tell us what happened/);
  assert.match(logs.join("\n"), /unhandled_error.*database hiccup/);
});

test("the form signposts reports and security, and says what is sent", async () => {
  const env = makeEnv();
  const sam = await login(env, "member1@example.com");
  const html = await text(env, "/feedback?from=/items/seed-item-trattoria?tab=x", sam);
  assert.match(html, /<h1>Send feedback<\/h1>/);
  assert.match(html, /<strong>Report<\/strong> link/);
  assert.match(html, /mailto:security@goodshout\.club/);
  assert.match(html, /don't reply individually/);
  assert.match(html, /public GitHub issue, never with your name/);
  assert.match(html, /name="from" value="\/items\/seed-item-trattoria"/);
  assert.match(html, /<script defer src="\/assets\/js\/feedback\.js"><\/script>/);
  for (const t of ["bug", "suggestion", "question", "other"]) assert.match(html, new RegExp(`value="${t}"`));
  // A from that isn't a path on this site is dropped.
  assert.match(await text(env, "/feedback?from=https://evil.example", sam), /name="from" value=""/);
  assert.match(await text(env, "/feedback?from=//evil.example", sam), /name="from" value=""/);
});

test("sending puts one message on the Queue in the agreed format, with no identity", async () => {
  const env = makeEnv();
  const sam = await login(env, "member1@example.com");
  const res = await send(env, sam,
    { type: "bug", text: "  The map stays grey.  ", from: "/items/new", viewport: "390x844" },
    { "User-Agent": "Mozilla/5.0 (test phone)", "Accept-Language": "de-CH,de;q=0.9,en;q=0.8" });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("Location"), "/feedback?sent=1&from=%2Fitems%2Fnew");

  assert.equal(env.FEEDBACK_QUEUE.sent.length, 1);
  const m = env.FEEDBACK_QUEUE.sent[0];
  assert.deepEqual(Object.keys(m).sort(),
    ["id", "lang", "page", "sender", "source", "submitted_at", "text", "type", "user_agent", "v", "viewport"]);
  assert.equal(m.v, 1);
  assert.match(m.id, /^[0-9a-f-]{36}$/);
  assert.equal(m.type, "bug");
  assert.equal(m.text, "The map stays grey.");
  assert.equal(m.page, "/items/new");
  assert.equal(m.viewport, "390x844");
  assert.equal(m.lang, "de-CH");
  assert.equal(m.user_agent, "Mozilla/5.0 (test phone)");
  assert.equal(m.source, "production");
  assert.ok(!Number.isNaN(Date.parse(m.submitted_at)));
  assert.match(m.sender, /^[a-f0-9]{64}$/);
  assert.equal(m.sender, await senderRef("test-feedback-sender-key", "seed-member-1"));
  const all = JSON.stringify(m);
  for (const secret of ["seed-member-1", "member1@example.com", "Sam"]) assert.ok(!all.includes(secret), secret);

  assert.equal(await sentRows(env), 1);
  const thanks = await text(env, res.headers.get("Location"), sam);
  assert.match(thanks, /<h1>Thank you<\/h1>/);
  assert.match(thanks, /<a href="\/items\/new">Back to where you were<\/a>/);
});

test("the same member always gets the same sender; others differ", async () => {
  const a1 = await senderRef("k", "member-a");
  assert.equal(a1, await senderRef("k", "member-a"));
  assert.notEqual(a1, await senderRef("k", "member-b"));
  assert.notEqual(a1, await senderRef("other-key", "member-a"));
});

test("Previews say so in the message", async () => {
  const env = previewEnv();
  const sam = await login(env, "member1@example.com");
  await send(env, sam, { type: "question", text: "How do I change my email?" });
  const m = env.FEEDBACK_QUEUE.sent[0];
  assert.equal(m.source, "preview");
  assert.equal(m.page, null);
  assert.equal(m.viewport, null);
  assert.equal(m.lang, null);
});

test("bad forms are refused, keep what was written, and send nothing", async () => {
  const env = makeEnv();
  const sam = await login(env, "member1@example.com");
  const noType = await send(env, sam, { text: "Hello <b>there</b>" });
  assert.equal(noType.status, 400);
  const html = await noType.text();
  assert.match(html, /Choose what your feedback is about/);
  assert.match(html, /Hello &lt;b&gt;there&lt;\/b&gt;/);
  assert.equal((await send(env, sam, { type: "bug", text: "   " })).status, 400);
  assert.equal((await send(env, sam, { type: "praise", text: "Nice" })).status, 400);
  const long = await send(env, sam, { type: "bug", text: "ü".repeat(2001) });
  assert.equal(long.status, 400);
  assert.match(await long.text(), /up to 2000 characters/);
  assert.equal((await send(env, sam, { type: "bug", text: "ü".repeat(2000) })).status, 303);
  assert.equal(env.FEEDBACK_QUEUE.sent.length, 1);
  // From another site: refused before anything else.
  const cross = await call(env, "/feedback", { method: "POST", cookie: sam, form: { type: "bug", text: "x" }, origin: "https://evil.example" });
  assert.equal(cross.status, 403);
  assert.equal(env.FEEDBACK_QUEUE.sent.length, 1);
});

test("five a day per member; older times are cleared", async () => {
  const env = makeEnv();
  const sam = await login(env, "member1@example.com");
  await env.DB.prepare("INSERT INTO feedback_sent (member_id, sent_at) VALUES ('seed-member-1', '2026-01-01T00:00:00.000Z')").run();
  for (let i = 0; i < 5; i++) assert.equal((await send(env, sam, { type: "other", text: `Note ${i}` })).status, 303);
  const sixth = await send(env, sam, { type: "other", text: "Note 6" });
  assert.equal(sixth.status, 429);
  assert.match(await sixth.text(), /5 times a day/);
  assert.equal(env.FEEDBACK_QUEUE.sent.length, 5);
  assert.equal(await sentRows(env), 5); // the old row was cleared
  // Someone else isn't affected.
  const robin = await login(env, "member2@example.com");
  assert.equal((await send(env, robin, { type: "other", text: "Mine" })).status, 303);
});

test("without the Queue or the secret, the form says feedback can't be sent", async () => {
  for (const missing of ["FEEDBACK_QUEUE", "FEEDBACK_SENDER_KEY"]) {
    const env = makeEnv();
    const queue = env.FEEDBACK_QUEUE;
    delete env[missing];
    const sam = await login(env, "member1@example.com");
    const html = await text(env, "/feedback", sam);
    assert.match(html, /can&#39;t be sent right now/);
    assert.match(html, /<button disabled>Send feedback<\/button>/);
    assert.equal((await send(env, sam, { type: "bug", text: "x" })).status, 503);
    assert.equal(queue.sent.length, 0);
    assert.equal(await sentRows(env), 0);
  }
});

test("if the Queue fails, the member is told and nothing is counted", async () => {
  const env = makeEnv();
  env.FEEDBACK_QUEUE = fakeQueue({ fail: true });
  const sam = await login(env, "member1@example.com");
  const { error } = console;
  console.error = () => {};
  let res;
  try {
    res = await send(env, sam, { type: "bug", text: "Broken" });
  } finally {
    console.error = error;
  }
  assert.equal(res.status, 503);
  assert.match(await res.text(), /couldn&#39;t be sent/);
  assert.equal(await sentRows(env), 0);
});

test("privacy: explained on the privacy page, in the download, and gone with the account", async () => {
  const env = makeEnv();
  const privacy = await text(env, "/privacy");
  assert.match(privacy, /<h2 id="feedback">Feedback<\/h2>/);
  assert.match(privacy, /doesn't carry your name or email address/);
  assert.match(privacy, /limit it to 5 a day/);
  assert.match(privacy, /deleted 5 weeks after we&#39;ve dealt with your feedback|deleted 5 weeks after we've dealt with your feedback/);
  assert.match(privacy, /up to 6 months/);
  assert.match(privacy, /gone from backups within 30 days/);

  const sam = await login(env, "member1@example.com");
  await send(env, sam, { type: "bug", text: "Broken" });
  const data = await (await get(env, "/me/export", sam)).json();
  assert.equal(data.feedback_sent_in_last_day.length, 1);
  assert.ok(!JSON.stringify(data).includes("Broken"));

  const asked = await call(env, "/me/delete", { method: "POST", cookie: sam });
  const code = codeOnScreen(await asked.text()) ?? lastCode(env);
  const deleted = await call(env, "/me/delete/confirm", { method: "POST", cookie: sam, form: { code } });
  assert.match(await deleted.text(), /Account deleted/);
  assert.equal(await sentRows(env), 0);
});
