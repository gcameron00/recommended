import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { createTestDb } from "./d1.mjs";

const ASSETS = { fetch: async () => new Response("asset", { status: 200 }) };
const health = (env) => worker.fetch(new Request("https://example.com/api/health"), env);

test("/api/health reports the environment, database and member count", async () => {
  const res = await health({ ENVIRONMENT: "preview", ASSETS, DB: createTestDb({ seed: true }) });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    ok: true,
    environment: "preview",
    database: "ok",
    members: 5,
  });
});

test("/api/health does not report the member count in production", async () => {
  const body = await (await health({ ENVIRONMENT: "production", ASSETS, DB: createTestDb() })).json();
  assert.deepEqual(body, { ok: true, environment: "production", database: "ok" });
});

test("/api/health is not ok without a database", async () => {
  const body = await (await health({ ENVIRONMENT: "test", ASSETS })).json();
  assert.deepEqual(body, { ok: false, environment: "test", database: "unavailable" });
});

test("other paths fall through to static assets", async () => {
  const res = await worker.fetch(new Request("https://example.com/nope"), { ASSETS });
  assert.equal(await res.text(), "asset");
});
