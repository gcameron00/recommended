import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, call, login } from "./helpers.mjs";
import { loadCategory, checkValue, displayValue } from "../src/catalog.js";

const RESTAURANT = [
  ["name", "Chez Test"],
  ["url", "https://chez-test.example/"],
  ["a:place.location", "Teststrasse 5, 4051 Basel"],
  ["a:business.website", "https://chez-test.example/"],
  ["a:restaurant.cuisine", "cuisine-swiss"],
  ["a:restaurant.cuisine", "cuisine-french"],
  ["a:restaurant.booking", "1"],
];

async function addRestaurant(env, cookie, fields = RESTAURANT) {
  const res = await call(env, "/items/new/restaurant", { method: "POST", form: fields, cookie });
  const id = res.headers.get("Location")?.match(/^\/items\/([\w-]+)$/)?.[1];
  return { res, id };
}

const value = (env, item, attribute) =>
  env.DB.prepare("SELECT value FROM item_values WHERE item_id = ? AND attribute_id = ?").bind(item, attribute).first("value");

test("launch categories are made of groups plus their own attributes", async () => {
  const env = makeEnv();
  const restaurant = await loadCategory(env.DB, "restaurant");
  assert.deepEqual(
    restaurant.attributes.map((a) => a.id),
    [
      "place.location", "place.area", "place.town", "place.country",
      "business.website", "business.phone", "business.opening_hours",
      "restaurant.cuisine", "restaurant.dietary", "restaurant.booking",
    ],
  );
  assert.equal(restaurant.attributes.find((a) => a.id === "place.location").required, 1);
  assert.equal(restaurant.attributes.find((a) => a.id === "place.town").derived, 1);
  assert.ok(restaurant.choices["restaurant.cuisine"].some((c) => c.label === "Italian"));

  const tv = await loadCategory(env.DB, "tv-series");
  assert.deepEqual(tv.attributes.map((a) => a.id), ["screen.year", "screen.genres", "tv-series.seasons", "tv-series.status"]);
});

test("anyone can browse categories and items", async () => {
  const env = makeEnv();
  const browse = await (await call(env, "/categories")).text();
  assert.match(browse, /<strong>Restaurant<\/strong><span class="muted small">2 things<\/span><span class="tile-desc">Somewhere to eat\.<\/span>/);
  assert.match(browse, /<strong>TV Series<\/strong><span class="muted small">1 thing</);

  const list = await (await call(env, "/categories/restaurant")).text();
  assert.match(list, /Trattoria Esempio/);
  assert.doesNotMatch(list, /Add a restaurant/, "visitors can't add");

  const item = await (await call(env, "/items/seed-item-trattoria")).text();
  assert.match(item, /<dt>Location<\/dt><dd>Musterstrasse 1, 4051 Basel<\/dd>/);
  assert.match(item, /<dt>Cuisine<\/dt><dd>Italian, Pizza<\/dd>/);
  assert.match(item, /<dt>Booking advised<\/dt><dd>Yes<\/dd>/);
  assert.doesNotMatch(item, /<dt>Town<\/dt>/, "empty values aren't shown");
  assert.doesNotMatch(item, />Edit</);

  assert.equal((await call(env, "/items/nope")).status, 404);
  assert.equal((await call(env, "/categories/nope")).status, 404);
});

test("a member adds a restaurant, and its values are stored", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const form = await (await call(env, "/items/new/restaurant", { cookie })).text();
  assert.match(form, /name="a:place.location"[^>]*required/);
  assert.doesNotMatch(form, /a:place.town/, "derived attributes aren't on the form");

  const { res, id } = await addRestaurant(env, cookie);
  assert.equal(res.status, 303);
  assert.ok(id);
  assert.equal(await value(env, id, "place.location"), '{"address":"Teststrasse 5, 4051 Basel","lat":47.5546,"lon":7.5886}');
  assert.equal(await value(env, id, "place.town"), "Basel");
  assert.equal(await value(env, id, "restaurant.cuisine"), '["cuisine-swiss","cuisine-french"]', "kept in list order");
  assert.equal(await value(env, id, "restaurant.booking"), "1");
  assert.equal(await value(env, id, "restaurant.dietary"), null);

  const page = await (await call(env, `/items/${id}`, { cookie })).text();
  assert.match(page, /<dd>Swiss, French<\/dd>/);
  assert.match(page, /href="https:\/\/chez-test.example\/"/);
  assert.match(page, /Added by <a href="\/members\/seed-member-1">Sam<\/a>/);
  assert.match(page, />Edit</);
});

test("the item form checks required fields and each type", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const missing = await addRestaurant(env, cookie, [["name", "No address"]]);
  assert.equal(missing.res.status, 400);
  const text = await missing.res.text();
  assert.match(text, /This is required/);
  assert.match(text, /value="No address"/, "what was typed is kept");

  const bad = await addRestaurant(env, cookie, [
    ["name", "Bad values"],
    ["a:place.location", "Somewhere 1"],
    ["a:business.website", "javascript:alert(1)"],
    ["a:restaurant.cuisine", "not-a-cuisine"],
    ["a:restaurant.booking", "maybe"],
  ]);
  assert.equal(bad.res.status, 400);
  const errors = (await bad.res.text()).match(/class="field-error"/g);
  assert.equal(errors.length, 3);
  assert.equal(await env.DB.prepare("SELECT count(*) AS n FROM items WHERE name = 'Bad values'").first("n"), 0);
});

test("derived attributes can't be set from the form", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const { id } = await addRestaurant(env, cookie, [...RESTAURANT, ["a:place.town", "Hacked"]]);
  assert.equal(await value(env, id, "place.town"), "Basel", "from the lookup, not the form");
});

test("visitors can't add or edit items", async () => {
  const env = makeEnv();
  assert.equal((await call(env, "/items/new")).headers.get("Location"), "/login");
  const res = await call(env, "/items/new/restaurant", { method: "POST", form: RESTAURANT });
  assert.equal(res.headers.get("Location"), "/login");
  assert.equal((await call(env, "/items/seed-item-trattoria/edit")).headers.get("Location"), "/login");
});

test("the member who added an item, moderators and admins can edit it; others can't", async () => {
  const env = makeEnv();
  const sam = await login(env, "member1@example.com");
  const robin = await login(env, "member2@example.com");
  const mo = await login(env, "moderator@example.com");
  const { id } = await addRestaurant(env, sam);

  assert.equal((await call(env, `/items/${id}/edit`, { cookie: robin })).status, 403);
  const blocked = await call(env, `/items/${id}/edit`, { method: "POST", form: [["name", "Robin's"]], cookie: robin });
  assert.equal(blocked.status, 403);

  const edit = await (await call(env, `/items/${id}/edit`, { cookie: sam })).text();
  assert.match(edit, /value="cuisine-swiss" checked/);
  assert.match(edit, /value="Teststrasse 5, 4051 Basel"/);

  // Sam clears booking advised and drops French.
  const fields = RESTAURANT.filter(([k, v]) => k !== "a:restaurant.booking" && v !== "cuisine-french");
  const saved = await call(env, `/items/${id}/edit`, { method: "POST", form: fields, cookie: sam });
  assert.equal(saved.headers.get("Location"), `/items/${id}`);
  assert.equal(await value(env, id, "restaurant.booking"), null);
  assert.equal(await value(env, id, "restaurant.cuisine"), '["cuisine-swiss"]');

  const byMo = await call(env, `/items/${id}/edit`, { method: "POST", form: [...fields.filter(([k]) => k !== "name"), ["name", "Chez Test (renamed)"]], cookie: mo });
  assert.equal(byMo.status, 303);
  assert.equal(await env.DB.prepare("SELECT name FROM items WHERE id = ?").bind(id).first("name"), "Chez Test (renamed)");
});

test("item names and values are escaped", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const { id } = await addRestaurant(env, cookie, [
    ["name", "<img src=x onerror=alert(1)>"],
    ["a:place.location", "<b>bold</b> street"],
  ]);
  const page = await (await call(env, `/items/${id}`)).text();
  assert.doesNotMatch(page, /<img src=x/);
  assert.doesNotMatch(page, /<b>bold/);
  assert.match(page, /&lt;b&gt;bold&lt;\/b&gt; street/);
});

test("admins build a new category from groups and set what's required", async () => {
  const env = makeEnv();
  const admin = await login(env, "admin@example.com");
  const created = await call(env, "/admin/categories", { method: "POST", form: { name: "Bar" }, cookie: admin });
  assert.equal(created.headers.get("Location"), "/admin/categories/bar");

  await call(env, "/admin/categories/bar", { method: "POST", form: [["name", "Bar"], ["group", "place"], ["group", "business"]], cookie: admin });
  let bar = await loadCategory(env.DB, "bar");
  assert.deepEqual(bar.groups.map((g) => g.id), ["place", "business"]);
  assert.equal(bar.attributes.find((a) => a.id === "place.location").required, 0, "required is per category");

  await call(env, "/admin/categories/bar", {
    method: "POST",
    form: [["name", "Bar"], ["group", "place"], ["group", "business"], ["required", "place.location"], ["searchable", "place.town"], ["required", "place.town"]],
    cookie: admin,
  });
  bar = await loadCategory(env.DB, "bar");
  assert.equal(bar.attributes.find((a) => a.id === "place.location").required, 1);
  assert.equal(bar.attributes.find((a) => a.id === "place.town").required, 0, "derived attributes can't be required");
  assert.equal(bar.attributes.find((a) => a.id === "place.town").searchable, 1);
  assert.equal((await loadCategory(env.DB, "restaurant")).attributes.find((a) => a.id === "place.town").required, 0);

  await call(env, "/admin/categories/bar/attributes", { method: "POST", form: { label: "Happy hour", type: "text" }, cookie: admin });
  bar = await loadCategory(env.DB, "bar");
  assert.equal(bar.attributes.at(-1).id, "bar.happy-hour");
  assert.ok(!(await loadCategory(env.DB, "restaurant")).attributes.some((a) => a.id === "bar.happy-hour"));

  const browse = await (await call(env, "/categories")).text();
  assert.match(browse, /Bar<\/strong>/);
});

test("adding an attribute to a group reaches every category using it", async () => {
  const env = makeEnv();
  const admin = await login(env, "admin@example.com");
  await call(env, "/admin/groups/business/attributes", { method: "POST", form: { label: "Email", type: "text" }, cookie: admin });
  const restaurant = await loadCategory(env.DB, "restaurant");
  assert.ok(restaurant.attributes.some((a) => a.id === "business.email"));
  const form = await (await call(env, "/items/new/restaurant", { cookie: admin })).text();
  assert.match(form, /name="a:business.email"/);
});

test("hiding an attribute removes it from forms and pages but keeps its values", async () => {
  const env = makeEnv();
  const admin = await login(env, "admin@example.com");
  await call(env, "/admin/attributes/restaurant.booking/archive", { method: "POST", cookie: admin });
  assert.doesNotMatch(await (await call(env, "/items/new/restaurant", { cookie: admin })).text(), /a:restaurant.booking/);
  assert.doesNotMatch(await (await call(env, "/items/seed-item-trattoria")).text(), /Booking advised/);
  assert.equal(await value(env, "seed-item-trattoria", "restaurant.booking"), "1");

  await call(env, "/admin/attributes/place.town/archive", { method: "POST", cookie: admin });
  assert.equal(await env.DB.prepare("SELECT archived_at FROM attributes WHERE id = 'place.town'").first("archived_at"), null, "derived attributes stay");
});

test("admins manage pick-list values; hidden values stay on existing items", async () => {
  const env = makeEnv();
  const admin = await login(env, "admin@example.com");
  await call(env, "/admin/attributes/restaurant.cuisine/choices", { method: "POST", form: { label: "Peruvian" }, cookie: admin });
  await call(env, "/admin/attributes/restaurant.cuisine/choices", { method: "POST", form: { label: "peruvian" }, cookie: admin });
  assert.equal(await env.DB.prepare("SELECT count(*) AS n FROM choice_values WHERE label = 'Peruvian' COLLATE NOCASE").first("n"), 1);
  assert.match(await (await call(env, "/items/new/restaurant", { cookie: admin })).text(), />\s*Peruvian</);

  await call(env, "/admin/choices/cuisine-pizza/archive", { method: "POST", cookie: admin });
  assert.doesNotMatch(await (await call(env, "/items/new/restaurant", { cookie: admin })).text(), /value="cuisine-pizza"/);
  assert.match(await (await call(env, "/items/seed-item-trattoria")).text(), /<dd>Italian, Pizza<\/dd>/);

  await call(env, "/admin/choices/cuisine-pizza/restore", { method: "POST", cookie: admin });
  assert.match(await (await call(env, "/items/new/restaurant", { cookie: admin })).text(), /value="cuisine-pizza"/);
});

test("only administrators can change categories, groups and pick-lists", async () => {
  const env = makeEnv();
  const mo = await login(env, "moderator@example.com");
  for (const [method, path, form] of [
    ["GET", "/admin/categories"],
    ["POST", "/admin/categories", { name: "X" }],
    ["POST", "/admin/categories/restaurant", { name: "X" }],
    ["POST", "/admin/groups/place/attributes", { label: "X", type: "text" }],
    ["POST", "/admin/attributes/restaurant.cuisine/choices", { label: "X" }],
    ["POST", "/admin/choices/cuisine-pizza/archive"],
  ]) {
    assert.equal((await call(env, path, { method, form, cookie: mo })).status, 403, `${method} ${path}`);
  }
  assert.equal(await env.DB.prepare("SELECT name FROM categories WHERE id = 'restaurant'").first("name"), "Restaurant");
});

test("value checks and display for each type", () => {
  const a = (type, extra = {}) => ({ id: "x", type, ...extra });
  assert.deepEqual(checkValue(a("number"), ["2.50"]), { value: "2.5" });
  assert.ok(checkValue(a("number"), ["two"]).error);
  assert.deepEqual(checkValue(a("date"), ["2026-12-01"]), { value: "2026-12-01" });
  assert.ok(checkValue(a("date"), ["01.12.2026"]).error);
  assert.deepEqual(checkValue(a("datetime"), ["2026-12-01T19:30"]), { value: "2026-12-01T19:30" });
  assert.deepEqual(checkValue(a("duration"), ["95"]), { value: "95" });
  assert.ok(checkValue(a("duration"), ["1.5"]).error);
  assert.equal(displayValue(a("duration"), "95"), "1 h 35 min");
  assert.equal(displayValue(a("duration"), "40"), "40 min");
  assert.ok(checkValue(a("link"), ["ftp://x.example"]).error);
  assert.deepEqual(displayValue(a("link"), "https://x.example/"), { href: "https://x.example/", text: "x.example" });
  assert.ok(checkValue(a("text"), ["x".repeat(201)]).error);
  const one = a("choice", { multiple: 0 });
  assert.ok(checkValue(one, ["a", "b"], [{ id: "a" }, { id: "b" }]).error);
  assert.deepEqual(checkValue(one, ["b"], [{ id: "a" }, { id: "b" }]), { value: "b" });
  assert.deepEqual(checkValue(one, [""], [{ id: "a" }]), { value: null });
});

test("saving a category keeps its group order", async () => {
  const env = makeEnv();
  const admin = await login(env, "admin@example.com");
  const page = await (await call(env, "/admin/categories/restaurant", { cookie: admin })).text();
  const order = [...page.matchAll(/name="group" value="([\w-]+)"/g)].map((m) => m[1]);
  assert.deepEqual(order, ["place", "business", "screen"]);
  const checkedGroups = [...page.matchAll(/name="group" value="([\w-]+)" checked/g)].map((m) => ["group", m[1]]);
  await call(env, "/admin/categories/restaurant", { method: "POST", form: [["name", "Restaurant"], ...checkedGroups], cookie: admin });
  assert.deepEqual((await loadCategory(env.DB, "restaurant")).groups.map((g) => g.id), ["place", "business"]);
});
