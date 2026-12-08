import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, call, login } from "./helpers.mjs";

const page = async (env, path, cookie) => (await call(env, path, { cookie })).text();

test("adding starts from a link, with category tiles to start from scratch", async () => {
  const env = makeEnv();
  const html = await page(env, "/items/new", await login(env, "member1@example.com"));
  assert.match(html, /<ol class="steps" aria-label="Steps"><li aria-current="step"><span>1<\/span>Link<\/li><li><span>2<\/span>Check the details<\/li>/);
  assert.match(html, /<form method="post" action="\/items\/scan" class="scan-form hero">/);
  assert.match(html, /<a class="tile hue-\d" href="\/items\/new\/restaurant">/);
  assert.doesNotMatch(html.slice(html.indexOf('<nav class="tiles')), /things<\/span>/, "no counts here");
});

test("the add form: step 2, sections, a preview card, Add and recommend", async () => {
  const env = makeEnv();
  const html = await page(env, "/items/new/restaurant", await login(env, "member1@example.com"));
  assert.match(html, /<li class="done"><span>1<\/span>Link<\/li><li aria-current="step"><span>2<\/span>Check the details<\/li>/);
  assert.match(html, /<h2 class="form-step">Check the details<\/h2>/);
  assert.match(html, /<h2 class="form-step">Recommend it<\/h2>/);
  assert.match(html, /<form method="post" action="\/items\/new\/restaurant" class="stack" enctype="multipart\/form-data" data-add-form>/);
  assert.match(html, /<div class="card preview" data-preview>/);
  assert.match(html, /<strong data-preview-name>Your restaurant<\/strong>/);
  assert.match(html, /<span class="card-note" data-preview-note hidden>/);
  assert.match(html, /Add and recommend<\/button>/);
  assert.match(html, /<script defer src="\/assets\/js\/add-preview.js"><\/script>/);
});

test("the preview shows what was sent back, such as after an error", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  // A bad link brings the form back with what was typed.
  const res = await call(env, "/items/new/restaurant", { method: "POST", form: [["name", "Chez Test"], ["url", "not a link"], ["note", "Lovely <b>soup</b>"]], cookie });
  const html = await res.text();
  assert.match(html, /<strong data-preview-name>Chez Test<\/strong>/);
  assert.match(html, /<span class="card-note" data-preview-note>“Lovely &lt;b&gt;soup&lt;\/b&gt;”<\/span>/);
});

test("editing has no steps or preview", async () => {
  const env = makeEnv();
  const html = await page(env, "/items/seed-item-trattoria/edit", await login(env, "member1@example.com"));
  assert.doesNotMatch(html, /class="steps"/);
  assert.doesNotMatch(html, /data-preview/);
  assert.match(html, /<button>Save<\/button>/);
});
