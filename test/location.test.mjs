import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, fakeGeo, call, login } from "./helpers.mjs";

const value = (env, item, attribute) =>
  env.DB.prepare("SELECT value FROM item_values WHERE item_id = ? AND attribute_id = ?").bind(item, attribute).first("value");

async function add(env, cookie, fields) {
  const res = await call(env, "/items/new/restaurant", { method: "POST", form: [["name", "Somewhere"], ...fields], cookie });
  return res.headers.get("Location")?.match(/^\/items\/([\w-]+)$/)?.[1];
}

test("an address alone is looked up on save: map point, area, town and country", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const id = await add(env, cookie, [["a:place.location", "Via Principala 1, 7032 Laax"]]);
  assert.deepEqual(JSON.parse(await value(env, id, "place.location")), { address: "Via Principala 1, 7032 Laax", lat: 46.8065, lon: 9.258 });
  assert.equal(await value(env, id, "place.town"), "Laax");
  assert.equal(await value(env, id, "place.area"), "Graubünden");
  assert.equal(await value(env, id, "place.country"), "Switzerland");

  const page = await (await call(env, `/items/${id}`)).text();
  assert.match(page, /class="map" data-map data-lat="46.8065" data-lon="9.258"/);
  assert.match(page, /<dt>Town<\/dt><dd>Laax<\/dd>/);
  assert.match(page, /openstreetmap.org\/\?mlat=46.8065&amp;mlon=9.258/);
  assert.match(page, /\/assets\/vendor\/leaflet-1.9.4\/leaflet.js/);
});

test("a pin from the form is kept, and the place is looked up from it", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const id = await add(env, cookie, [
    ["a:place.location", "Teststrasse 5, 4051 Basel"],
    ["a:place.location:lat", "47.55471234"],
    ["a:place.location:lon", "7.58855555"],
  ]);
  assert.deepEqual(JSON.parse(await value(env, id, "place.location")), { address: "Teststrasse 5, 4051 Basel", lat: 47.554712, lon: 7.588556 });
  assert.equal(await value(env, id, "place.town"), "Basel");
  assert.ok(env.GEO_FETCH.calls.some((u) => u.includes("/reverse")));
});

test("a bad map point is refused", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const res = await call(env, "/items/new/restaurant", {
    method: "POST",
    form: [["name", "Nowhere"], ["a:place.location", "Somewhere 1"], ["a:place.location:lat", "123"], ["a:place.location:lon", "7"]],
    cookie,
  });
  assert.equal(res.status, 400);
  assert.match(await res.text(), /map point isn&#39;t valid/);
});

test("an address that can't be found is saved as typed, with no map", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const id = await add(env, cookie, [["a:place.location", "Nowhere Lane 99"]]);
  assert.deepEqual(JSON.parse(await value(env, id, "place.location")), { address: "Nowhere Lane 99" });
  assert.equal(await value(env, id, "place.town"), null);
  assert.doesNotMatch(await (await call(env, `/items/${id}`)).text(), /data-map/);
});

test("if the lookup service is down, the item still saves", async () => {
  const env = makeEnv({ geo: fakeGeo({ fail: true }) });
  const cookie = await login(env, "member1@example.com");
  const id = await add(env, cookie, [["a:place.location", "Teststrasse 5, 4051 Basel"]]);
  assert.ok(id);
  assert.deepEqual(JSON.parse(await value(env, id, "place.location")), { address: "Teststrasse 5, 4051 Basel" });
});

test("editing: an unchanged location isn't looked up again; a new one replaces the derived values", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const id = await add(env, cookie, [["a:place.location", "Teststrasse 5, 4051 Basel"]]);
  const before = env.GEO_FETCH.calls.length;

  const form = await (await call(env, `/items/${id}/edit`, { cookie })).text();
  assert.match(form, /name="a:place.location:lat" value="47.5546"/);
  await call(env, `/items/${id}/edit`, {
    method: "POST",
    form: [["name", "Somewhere"], ["a:place.location", "Teststrasse 5, 4051 Basel"], ["a:place.location:lat", "47.5546"], ["a:place.location:lon", "7.5886"]],
    cookie,
  });
  assert.equal(env.GEO_FETCH.calls.length, before, "no new lookup");

  await call(env, `/items/${id}/edit`, { method: "POST", form: [["name", "Somewhere"], ["a:place.location", "Via Principala 1, 7032 Laax"]], cookie });
  assert.equal(await value(env, id, "place.town"), "Laax");
  assert.equal(await value(env, id, "place.area"), "Graubünden");
});

test("the address search is for members only and returns places", async () => {
  const env = makeEnv();
  const anon = await call(env, "/api/geocode?q=Teststrasse%205,%204051%20Basel");
  assert.equal(anon.status, 401);

  const cookie = await login(env, "member1@example.com");
  const res = await call(env, "/api/geocode?q=Teststrasse%205,%204051%20Basel", { cookie });
  assert.deepEqual(await res.json(), {
    results: [{ label: "Teststrasse 5, 4051 Basel, Switzerland", lat: 47.5546, lon: 7.5886, town: "Basel", area: "Basel-Stadt", country: "Switzerland" }],
  });
  const url = new URL(env.GEO_FETCH.calls.at(-1));
  assert.equal(url.host, "nominatim.openstreetmap.org");
  assert.equal(url.searchParams.get("format"), "jsonv2");

  assert.deepEqual(await (await call(env, "/api/geocode?q=ab", { cookie })).json(), { results: [] }, "too short: no lookup");

  const down = makeEnv({ geo: fakeGeo({ fail: true }) });
  const c2 = await login(down, "member1@example.com");
  assert.equal((await call(down, "/api/geocode?q=Teststrasse", { cookie: c2 })).status, 502);
});

test("the site identifies itself to Nominatim", async () => {
  let headers;
  const env = makeEnv({
    geo: async (url, init) => {
      headers = init.headers;
      return Response.json([]);
    },
  });
  const cookie = await login(env, "member1@example.com");
  await call(env, "/api/geocode?q=Somewhere", { cookie });
  assert.match(headers["User-Agent"], /^GoodShout\/1.0 \(\+https:\/\/goodshout.club\)$/);
});

test("maps are only loaded on pages with a location, and tiles are allowed by the CSP", async () => {
  const env = makeEnv();
  const tv = await call(env, "/items/seed-item-detective");
  assert.doesNotMatch(await tv.text(), /leaflet/);
  assert.match(tv.headers.get("Content-Security-Policy"), /img-src 'self' data: blob: https:\/\/tile.openstreetmap.org/);
});

test("lookups use the Workers cache when there is one, and survive cache errors", async () => {
  const store = new Map();
  globalThis.caches = {
    default: {
      match: async (req) => store.get(req.url)?.clone(),
      put: async (req, res) => {
        assert.match(req.url, /^https:\/\/goodshout.club\/__geo-cache\/search\?/);
        store.set(req.url, res);
      },
    },
  };
  try {
    const env = makeEnv();
    const cookie = await login(env, "member1@example.com");
    await call(env, "/api/geocode?q=Teststrasse%205,%204051%20Basel", { cookie });
    await call(env, "/api/geocode?q=Teststrasse%205,%204051%20Basel", { cookie });
    assert.equal(env.GEO_FETCH.calls.length, 1, "second lookup served from cache");

    globalThis.caches = { default: { match: async () => { throw new Error("cache down"); }, put: async () => { throw new Error("cache down"); } } };
    const res = await call(env, "/api/geocode?q=Teststrasse%205,%204051%20Basel", { cookie });
    assert.equal((await res.json()).results.length, 1);
  } finally {
    delete globalThis.caches;
  }
});
