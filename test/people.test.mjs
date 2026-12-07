import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, call, login } from "./helpers.mjs";

const follows = (env, a, b) => env.DB.prepare("SELECT 1 FROM follows WHERE follower_id = ? AND followed_id = ?").bind(a, b).first();
const daysAgo = (d) => new Date(Date.now() - d * 86400000).toISOString();
const section = (html, from, to) => html.slice(html.indexOf(from), to ? html.indexOf(to) : undefined);

// ---- Following ------------------------------------------------------------------

test("members follow and unfollow from member pages; not themselves", async () => {
  const env = makeEnv();
  const robin = await login(env, "member2@example.com");
  let page = await (await call(env, "/members/seed-member-1", { cookie: robin })).text();
  assert.match(page, /action="\/members\/seed-member-1\/follow"/);

  const res = await call(env, "/members/seed-member-1/follow", { method: "POST", cookie: robin });
  assert.equal(res.headers.get("Location"), "/members/seed-member-1");
  assert.ok(await follows(env, "seed-member-2", "seed-member-1"));
  await call(env, "/members/seed-member-1/follow", { method: "POST", cookie: robin }); // twice is fine
  page = await (await call(env, "/members/seed-member-1", { cookie: robin })).text();
  assert.match(page, /Following<\/span> <button class="link">Unfollow/);

  await call(env, "/members/seed-member-1/unfollow", { method: "POST", cookie: robin });
  assert.equal(await follows(env, "seed-member-2", "seed-member-1"), null);

  const self = await call(env, "/members/seed-member-2/follow", { method: "POST", cookie: robin });
  assert.equal(self.status, 400);
  assert.doesNotMatch(await (await call(env, "/members/seed-member-2", { cookie: robin })).text(), /\/follow"/, "no button on your own page");
  assert.equal((await call(env, "/members/nobody/follow", { method: "POST", cookie: robin })).status, 400);
});

test("visitors can't follow and don't see who follows whom", async () => {
  const env = makeEnv();
  const res = await call(env, "/members/seed-member-1/follow", { method: "POST" });
  assert.equal(res.headers.get("Location"), "/login");
  const page = await (await call(env, "/members/seed-member-2")).text();
  assert.doesNotMatch(page, /\/follow"/);
  assert.doesNotMatch(page, /follower/i, "no follower counts");
  assert.equal((await call(env, "/following")).headers.get("Location"), "/login");
});

test("the following page lists the people you follow and can unfollow", async () => {
  const env = makeEnv();
  const sam = await login(env, "member1@example.com");
  const page = await (await call(env, "/following", { cookie: sam })).text();
  assert.match(page, /Ada \(admin\)/);
  assert.match(page, /Robin/);
  assert.doesNotMatch(page, /Mo \(moderator\)/);
  const res = await call(env, "/members/seed-member-2/unfollow", { method: "POST", form: { back: "following" }, cookie: sam });
  assert.equal(res.headers.get("Location"), "/following");
  assert.doesNotMatch(await (await call(env, "/following", { cookie: sam })).text(), /Robin/);
});

test("the home page shows the latest recommendations from people you follow", async () => {
  const env = makeEnv();
  const sam = await login(env, "member1@example.com");
  const home = await (await call(env, "/", { cookie: sam })).text();
  const feed = section(home, "<h2>From people you follow", "<h2>Trending");
  // Sam follows Robin and Ada: Ada's trattoria note (25 Nov) before Robin's detective (15 Nov).
  assert.match(feed, /Ada \(admin\)<\/strong><\/a> recommends\s+<a href="\/items\/seed-item-trattoria">/);
  assert.match(feed, /Book ahead on Fridays\./);
  assert.ok(feed.indexOf("Book ahead") < feed.indexOf("Slow start"), "newest first");
  assert.doesNotMatch(feed, /Mo \(moderator\)/, "not from people Sam doesn't follow");

  const mo = await login(env, "moderator@example.com");
  const empty = section(await (await call(env, "/", { cookie: mo })).text(), "<h2>From people you follow", "<h2>Trending");
  assert.match(empty, /Follow members from their pages/);
});

test("only people I follow: home, search and category pages", async () => {
  const env = makeEnv();
  // Recent dates so trending has something.
  for (const [item, member, d] of [
    ["seed-item-trattoria", "seed-member-1", 5],
    ["seed-item-trattoria", "seed-admin", 4],
    ["seed-item-trattoria", "seed-moderator", 3],
    ["seed-item-stuebli", "seed-admin", 2],
    ["seed-item-detective", "seed-member-2", 2],
    ["seed-item-detective", "seed-member-1", 1],
  ]) {
    await env.DB.prepare("UPDATE recommendations SET created_at = ? WHERE item_id = ? AND member_id = ?").bind(daysAgo(d), item, member).run();
  }
  const mo = await login(env, "moderator@example.com");
  // Mo follows only Robin, who recommends just the detective series.
  await call(env, "/members/seed-member-2/follow", { method: "POST", cookie: mo });

  const all = await (await call(env, "/", { cookie: mo })).text();
  assert.match(section(all, "<h2>Most recommended", "<h2>Recently added"), /Trattoria Esempio/);

  const mine = await (await call(env, "/?following=1", { cookie: mo })).text();
  assert.match(mine, /<a href="\/\?following=1" aria-current="page">People I follow<\/a>/);
  const most = section(mine, "<h2>Most recommended", "<h2>Recently added");
  assert.match(most, /The Sample Detective \(sample\)<\/strong>/);
  assert.doesNotMatch(most, /Robin \+1/, "counts only followed people");
  assert.match(most, /<span class="who-text">Robin<\/span>/, "Robin first: Mo follows them");
  assert.doesNotMatch(most, /Trattoria/);
  assert.doesNotMatch(section(mine, "<h2>Trending", "<h2>Most recommended"), /Trattoria/);
  assert.match(mine, /href="\/categories\/restaurant\?following=1"/);

  const search = await (await call(env, "/search?q=sample&following=1", { cookie: mo })).text();
  assert.match(search, /The Sample Detective/);
  assert.doesNotMatch(search, /Trattoria Esempio/);
  assert.match(search, /name="following" value="1" checked/);

  const restaurants = await (await call(env, "/categories/restaurant?following=1", { cookie: mo })).text();
  assert.match(restaurants, /0 results/);
  assert.match(restaurants, /Nothing here from the people you follow/);

  // Visitors can't use the filter: the parameter is ignored.
  const visitor = await (await call(env, "/categories/restaurant?following=1")).text();
  assert.match(visitor, /Trattoria Esempio/);
  assert.doesNotMatch(visitor, /Only people I follow/);
});

test("item pages list recommendations from people you follow first", async () => {
  const env = makeEnv();
  const reviewer = await login(env, "review@goodshout.club");
  // The reviewer follows Sam and Mo. Trattoria: Sam, Ada, Mo (Mo has no note).
  const page = await (await call(env, "/items/seed-item-trattoria", { cookie: reviewer })).text();
  const recs = section(page, 'id="recommendations"', 'id="comments"');
  const [sam, mo, ada] = ["<strong>Sam</strong>", "<strong>Mo (moderator)</strong>", "<strong>Ada (admin)</strong>"].map((s) => recs.indexOf(s));
  assert.ok(sam > -1 && mo > sam && ada > mo, "followed people first, then others");
  assert.match(recs, /<strong>Sam<\/strong><\/a> <span class="badge">following<\/span>/);
});

// ---- Comments -------------------------------------------------------------------

test("anyone can read comments; members post them, oldest first", async () => {
  const env = makeEnv();
  const page = await (await call(env, "/items/seed-item-trattoria")).text();
  const comments = section(page, 'id="comments"');
  assert.match(comments, /<h2>2 comments<\/h2>/);
  assert.ok(comments.indexOf("Is the terrace open") < comments.indexOf("Heaters and blankets"));
  assert.match(comments, /<a href="\/login">Log in<\/a> to comment/);

  const robin = await login(env, "member2@example.com");
  const res = await call(env, "/items/seed-item-trattoria/comments", { method: "POST", form: { body: "  Thanks!\nWill try.  " }, cookie: robin });
  assert.equal(res.status, 303);
  const id = res.headers.get("Location").split("#comment-")[1];
  const row = await env.DB.prepare("SELECT * FROM comments WHERE id = ?").bind(id).first();
  assert.equal(row.body, "Thanks!\nWill try.");
  assert.equal(row.member_id, "seed-member-2");
  const after = section(await (await call(env, "/items/seed-item-trattoria")).text(), 'id="comments"');
  assert.match(after, /<h2>3 comments<\/h2>/);
  assert.ok(after.indexOf("Heaters") < after.indexOf("Will try."), "newest last");
});

test("comments are checked, escaped, and kept when there's an error", async () => {
  const env = makeEnv();
  const robin = await login(env, "member2@example.com");
  const empty = await call(env, "/items/seed-item-stuebli/comments", { method: "POST", form: { body: "   " }, cookie: robin });
  assert.equal(empty.status, 400);
  assert.match(await empty.text(), /Write something first/);
  const long = await call(env, "/items/seed-item-stuebli/comments", { method: "POST", form: { body: "y".repeat(1001) }, cookie: robin });
  assert.equal(long.status, 400);
  const text = await long.text();
  assert.match(text, /under 1000 characters/);
  assert.match(text, /y{1001}<\/textarea>/, "the draft isn't lost");
  await call(env, "/items/seed-item-stuebli/comments", { method: "POST", form: { body: "<img src=x onerror=alert(1)>" }, cookie: robin });
  const page = await (await call(env, "/items/seed-item-stuebli")).text();
  assert.doesNotMatch(page, /<img src=x/);
  assert.match(page, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.equal((await call(env, "/items/nope/comments", { method: "POST", form: { body: "x" }, cookie: robin })).status, 404);
  assert.equal((await call(env, "/items/seed-item-stuebli/comments", { method: "POST", form: { body: "x" } })).headers.get("Location"), "/login");
});

test("only the author edits or deletes a comment", async () => {
  const env = makeEnv();
  const robin = await login(env, "member2@example.com");
  const sam = await login(env, "member1@example.com");
  const admin = await login(env, "admin@example.com");

  const page = await (await call(env, "/items/seed-item-trattoria", { cookie: robin })).text();
  assert.match(page, /href="\/comments\/seed-comment-1\/edit"/);
  assert.doesNotMatch(page, /href="\/comments\/seed-comment-2\/edit"/, "not someone else's");

  for (const cookie of [sam, admin]) {
    assert.equal((await call(env, "/comments/seed-comment-1/edit", { cookie })).status, 403);
    assert.equal((await call(env, "/comments/seed-comment-1/edit", { method: "POST", form: { body: "hacked" }, cookie })).status, 403);
    assert.equal((await call(env, "/comments/seed-comment-1/delete", { method: "POST", cookie })).status, 403);
  }

  assert.match(await (await call(env, "/comments/seed-comment-1/edit", { cookie: robin })).text(), />Is the terrace open in winter\?<\/textarea>/);
  const res = await call(env, "/comments/seed-comment-1/edit", { method: "POST", form: { body: "Is the terrace heated?" }, cookie: robin });
  assert.equal(res.headers.get("Location"), "/items/seed-item-trattoria#comment-seed-comment-1");
  const edited = await (await call(env, "/items/seed-item-trattoria")).text();
  assert.match(edited, /Is the terrace heated\?<\/p>/);
  assert.match(edited, /\(edited\)/);
  assert.equal((await call(env, "/comments/seed-comment-1/edit", { method: "POST", form: { body: "" }, cookie: robin })).status, 400);

  const del = await call(env, "/comments/seed-comment-1/delete", { method: "POST", cookie: robin });
  assert.equal(del.headers.get("Location"), "/items/seed-item-trattoria#comments");
  assert.equal(await env.DB.prepare("SELECT 1 FROM comments WHERE id = 'seed-comment-1'").first(), null);
  assert.equal((await call(env, "/comments/seed-comment-1/edit", { cookie: robin })).status, 404);
});

test("comments count towards the new-member posting limit", async () => {
  const env = makeEnv();
  await env.DB.prepare("UPDATE settings SET value = '2' WHERE key = 'new_member_daily_posts'").run();
  await env.DB.prepare("UPDATE members SET created_at = ? WHERE id = 'seed-member-2'").bind(daysAgo(2)).run();
  const robin = await login(env, "member2@example.com");
  assert.equal((await call(env, "/items/seed-item-stuebli/recommend", { method: "POST", form: {}, cookie: robin })).status, 303);
  assert.equal((await call(env, "/items/seed-item-stuebli/comments", { method: "POST", form: { body: "one" }, cookie: robin })).status, 303);
  const third = await call(env, "/items/seed-item-stuebli/comments", { method: "POST", form: { body: "two" }, cookie: robin });
  assert.equal(third.status, 400);
  assert.match(await third.text(), /post 2 times a day/);
  // Editing a comment isn't a new post.
  const id = await env.DB.prepare("SELECT id FROM comments WHERE member_id = 'seed-member-2' AND body = 'one'").first("id");
  assert.equal((await call(env, `/comments/${id}/edit`, { method: "POST", form: { body: "one, edited" }, cookie: robin })).status, 303);
});

// ---- Save for later -----------------------------------------------------------

test("members save items for later, privately, and remove them", async () => {
  const env = makeEnv();
  const robin = await login(env, "member2@example.com");
  let page = await (await call(env, "/items/seed-item-trattoria", { cookie: robin })).text();
  assert.match(page, /action="\/items\/seed-item-trattoria\/save"/);
  assert.equal((await call(env, "/items/seed-item-trattoria/save", { method: "POST", cookie: robin })).headers.get("Location"), "/items/seed-item-trattoria");
  await call(env, "/items/seed-item-trattoria/save", { method: "POST", cookie: robin }); // twice is fine
  page = await (await call(env, "/items/seed-item-trattoria", { cookie: robin })).text();
  assert.match(page, /Saved for later<\/span> <button class="link">Remove/);
  assert.equal(await env.DB.prepare("SELECT count(*) AS n FROM recommendations WHERE item_id = 'seed-item-trattoria'").first("n"), 3, "saving isn't recommending");

  const saved = await (await call(env, "/saved", { cookie: robin })).text();
  assert.match(saved, /Trattoria Esempio \(sample\)/);
  assert.doesNotMatch(saved, /Bergstübli/);

  // Sam's saved list is his own.
  const sam = await login(env, "member1@example.com");
  const samSaved = await (await call(env, "/saved", { cookie: sam })).text();
  assert.match(samSaved, /Bergstübli Muster/);
  assert.doesNotMatch(samSaved, /Trattoria Esempio/);

  const res = await call(env, "/items/seed-item-trattoria/unsave", { method: "POST", form: { back: "saved" }, cookie: robin });
  assert.equal(res.headers.get("Location"), "/saved");
  assert.match(await (await call(env, "/saved", { cookie: robin })).text(), /Nothing saved yet/);
});

test("visitors can't save, and see no save button", async () => {
  const env = makeEnv();
  assert.doesNotMatch(await (await call(env, "/items/seed-item-trattoria")).text(), /Save for later/);
  assert.equal((await call(env, "/items/seed-item-trattoria/save", { method: "POST" })).headers.get("Location"), "/login");
  assert.equal((await call(env, "/saved")).headers.get("Location"), "/login");
  const robin = await login(env, "member2@example.com");
  assert.equal((await call(env, "/items/nope/save", { method: "POST", cookie: robin })).status, 404);
});

test("comments and saves go with their item; follows go with the member", async () => {
  const env = makeEnv();
  await env.DB.prepare("DELETE FROM items WHERE id = 'seed-item-stuebli'").run();
  assert.equal(await env.DB.prepare("SELECT count(*) AS n FROM saves WHERE item_id = 'seed-item-stuebli'").first("n"), 0);
  await env.DB.prepare("DELETE FROM items WHERE id = 'seed-item-detective'").run();
  assert.equal(await env.DB.prepare("SELECT count(*) AS n FROM comments WHERE item_id = 'seed-item-detective'").first("n"), 0);
  await assert.rejects(env.DB.prepare("INSERT INTO follows (follower_id, followed_id) VALUES ('seed-admin', 'seed-admin')").run());
});
