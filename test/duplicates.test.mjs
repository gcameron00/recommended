import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, call, login } from "./helpers.mjs";
import { normaliseName, nameSimilarity, normaliseUrl, distanceMetres } from "../src/duplicates.js";

test("names are compared without accents, filler words and brackets", () => {
  assert.equal(normaliseName("Ristorante Da Gianni (Basel)"), "da gianni");
  assert.equal(normaliseName("The Café Zürich"), "zurich");
  assert.equal(nameSimilarity("Trattoria Esempio (sample)", "Esempio"), 1);
  assert.equal(nameSimilarity("Bergstübli Muster", "Bergstubli Muster"), 1);
  assert.ok(nameSimilarity("The Sample Detective", "Sample Detectve") >= 0.8, "typo");
  assert.ok(nameSimilarity("Kronenhalle", "Kronenhalle Zurich") >= 0.8, "contained");
  assert.ok(nameSimilarity("Detective Sample", "Sample Detective") >= 0.8, "word order");
  assert.ok(nameSimilarity("Breaking Bad", "Better Call Saul") < 0.8);
  assert.ok(nameSimilarity("M1", "M2") < 0.8, "short names aren't confused");
  assert.equal(nameSimilarity("The", "Restaurant"), 0, "nothing left to compare");
});

test("links are compared without scheme, www, trailing slash or query", () => {
  assert.equal(normaliseUrl("https://www.IMDb.com/title/tt0903747/?ref_=nv"), "imdb.com/title/tt0903747");
  assert.equal(normaliseUrl("http://imdb.com/title/tt0903747"), "imdb.com/title/tt0903747");
  assert.equal(normaliseUrl("not a url"), null);
});

test("distances in metres", () => {
  const basel = { lat: 47.5546, lon: 7.5886 };
  assert.ok(distanceMetres(basel, { lat: 47.5549, lon: 7.5886 }) < 40);
  assert.ok(distanceMetres(basel, { lat: 46.8065, lon: 9.258 }) > 100000);
});

const add = (env, cookie, category, fields) => call(env, `/items/new/${category}`, { method: "POST", form: fields, cookie });

test("adding something with a similar name asks first, and nothing is saved yet", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member2@example.com");
  const res = await add(env, cookie, "restaurant", [
    ["name", "Ristorante Esempio"],
    ["a:place.location", "Somewhere 1"],
    ["a:restaurant.cuisine", "cuisine-italian"],
    ["note", "Lovely pasta"],
  ]);
  assert.equal(res.status, 200);
  const page = await res.text();
  assert.match(page, /Is it already here\?/);
  assert.match(page, /Trattoria Esempio \(sample\)/);
  assert.match(page, /Same name/);
  assert.match(page, /action="\/items\/seed-item-trattoria\/recommend"/);
  assert.match(page, /name="note" value="Lovely pasta"/);
  assert.match(page, /name="a:restaurant.cuisine" value="cuisine-italian"/, "the form is carried");
  assert.match(page, /name="confirm_new" value="1"/);
  assert.equal(await env.DB.prepare("SELECT count(*) AS n FROM items WHERE name = 'Ristorante Esempio'").first("n"), 0);
});

test("recommending the existing item instead carries the note", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member2@example.com");
  const res = await call(env, "/items/seed-item-trattoria/recommend", { method: "POST", form: { note: "Lovely pasta" }, cookie });
  assert.equal(res.headers.get("Location"), "/items/seed-item-trattoria#recommendations");
  assert.equal(
    await env.DB.prepare("SELECT note FROM recommendations WHERE item_id = 'seed-item-trattoria' AND member_id = 'seed-member-2'").first("note"),
    "Lovely pasta",
  );
});

test("confirming it's new adds it, with everything from the form", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member2@example.com");
  const res = await add(env, cookie, "restaurant", [
    ["name", "Ristorante Esempio"],
    ["a:place.location", "Somewhere 1"],
    ["a:restaurant.cuisine", "cuisine-italian"],
    ["a:restaurant.cuisine", "cuisine-pizza"],
    ["note", "Lovely pasta"],
    ["confirm_new", "1"],
  ]);
  assert.equal(res.status, 303);
  const id = res.headers.get("Location").split("/").pop();
  assert.equal(
    await env.DB.prepare("SELECT value FROM item_values WHERE item_id = ? AND attribute_id = 'restaurant.cuisine'").bind(id).first("value"),
    '["cuisine-italian","cuisine-pizza"]',
  );
  assert.equal(await env.DB.prepare("SELECT note FROM recommendations WHERE item_id = ?").bind(id).first("note"), "Lovely pasta");
});

test("the same link, or the same place, is spotted even with a different name", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const first = await add(env, cookie, "tv-series", [["name", "Show One"], ["url", "https://www.imdb.com/title/tt0000001/"]]);
  assert.equal(first.status, 303);
  const sameLink = await (await add(env, cookie, "tv-series", [["name", "Completely Different"], ["url", "http://imdb.com/title/tt0000001?ref=x"]])).text();
  assert.match(sameLink, /Same link/);

  const placed = await add(env, cookie, "restaurant", [["name", "Corner Place"], ["a:place.location", "Teststrasse 5, 4051 Basel"]]);
  assert.equal(placed.status, 303);
  const samePlace = await (await add(env, cookie, "restaurant", [
    ["name", "New Owners Bistro"],
    ["a:place.location", "Teststrasse 5"],
    ["a:place.location:lat", "47.55465"],
    ["a:place.location:lon", "7.58862"],
  ])).text();
  assert.match(samePlace, /Same place/);
  assert.match(samePlace, /Corner Place/);
});

test("only the same category is checked", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const res = await add(env, cookie, "tv-series", [["name", "Trattoria Esempio"]]);
  assert.equal(res.status, 303, "a series named like a restaurant is fine");
});

test("an image chosen before the question is kept, or discarded if recommending instead", async () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46, 0xff, 0xda, 0x00, 0x02, 0x01, 0xff, 0xd9]);
  const env = makeEnv();
  await env.DB.prepare("UPDATE members SET created_at = '2026-01-01T00:00:00.000Z' WHERE id = 'seed-member-1'").run();
  const cookie = await login(env, "member1@example.com");
  const ask = async () => {
    const res = await call(env, "/items/new/tv-series", {
      method: "POST",
      multipart: [["name", "Sample Detective"], ["image", new File([jpeg], "a.jpg", { type: "image/jpeg" })]],
      cookie,
    });
    return (await res.text()).match(/name="uploaded_image" value="([\w-]+)"/)[1];
  };

  const keep = await ask();
  const added = await call(env, "/items/new/tv-series", {
    method: "POST",
    form: [["name", "Sample Detective"], ["uploaded_image", keep], ["confirm_new", "1"]],
    cookie,
  });
  const id = added.headers.get("Location").split("/").pop();
  assert.equal(await env.DB.prepare("SELECT image_id FROM items WHERE id = ?").bind(id).first("image_id"), keep);

  const drop = await ask();
  await call(env, "/items/seed-item-detective/recommend", { method: "POST", form: { note: "", discard_image: drop }, cookie });
  assert.equal(await env.DB.prepare("SELECT status FROM images WHERE id = ?").bind(drop).first("status"), "removed");
  assert.equal(await env.DB.prepare("SELECT status FROM images WHERE id = ?").bind(keep).first("status"), "approved", "attached images can't be discarded");
  await call(env, "/items/seed-item-detective/recommend", { method: "POST", form: { note: "", discard_image: keep }, cookie });
  assert.equal(await env.DB.prepare("SELECT status FROM images WHERE id = ?").bind(keep).first("status"), "approved");
});

test("someone else's image can't be carried or discarded", async () => {
  const env = makeEnv();
  await env.DB.prepare(
    "INSERT INTO images (id, r2_key, content_type, bytes, uploaded_by, status) VALUES ('img-ada', 'images/img-ada.jpg', 'image/jpeg', 10, 'seed-admin', 'approved')",
  ).run();
  const cookie = await login(env, "member1@example.com");
  const res = await call(env, "/items/new/tv-series", { method: "POST", form: [["name", "Unrelated Show"], ["uploaded_image", "img-ada"], ["confirm_new", "1"]], cookie });
  const id = res.headers.get("Location").split("/").pop();
  assert.equal(await env.DB.prepare("SELECT image_id FROM items WHERE id = ?").bind(id).first("image_id"), null);
  await call(env, "/items/seed-item-detective/recommend", { method: "POST", form: { discard_image: "img-ada" }, cookie });
  assert.equal(await env.DB.prepare("SELECT status FROM images WHERE id = 'img-ada'").first("status"), "approved");
});

test("the live hint API: members only, name and link", async () => {
  const env = makeEnv();
  assert.equal((await call(env, "/api/similar?category=restaurant&name=Esempio")).status, 401);
  const cookie = await login(env, "member1@example.com");
  const { results } = await (await call(env, "/api/similar?category=restaurant&name=Esempio", { cookie })).json();
  assert.deepEqual(results, [{ id: "seed-item-trattoria", name: "Trattoria Esempio (sample)", reasons: ["same name"], rec_count: 3 }]);
  assert.deepEqual((await (await call(env, "/api/similar?category=nope&name=Esempio", { cookie })).json()).results, []);
  assert.deepEqual((await (await call(env, "/api/similar?category=restaurant&name=Es", { cookie })).json()).results, []);
});
