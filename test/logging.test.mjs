// Every logged error says why it happened. Workers Logs keeps the stack trace
// of an Error passed to console.error, but not its message, so the message
// must be in the text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aiCheck, smallCopy } from "../src/images.js";
import { call, fakeAI, fakeGeo, fakeResizer, login, makeEnv } from "./helpers.mjs";

// Runs fn and gives the text (first argument) of everything it logs as an error.
async function errorsFrom(fn) {
  const { error } = console;
  const texts = [];
  console.error = (text) => texts.push(String(text));
  try {
    await fn();
  } finally {
    console.error = error;
  }
  return texts;
}

test("a failed address search logs the reason, not the address", async () => {
  const env = makeEnv({ geo: fakeGeo({ fail: true }) });
  const cookie = await login(env, "member1@example.com");
  const texts = await errorsFrom(() => call(env, "/api/geocode?q=Teststrasse%205", { cookie }));
  assert.deepEqual(texts, ["Address search failed: Nominatim 503"]);
});

test("a failed location lookup logs the reason, not the address", async () => {
  const env = makeEnv({ geo: fakeGeo({ fail: true }) });
  const cookie = await login(env, "member1@example.com");
  const form = [["name", "Somewhere"], ["a:place.location", "Teststrasse 5, 4051 Basel"]];
  const texts = await errorsFrom(() => call(env, "/items/new/restaurant", { method: "POST", form, cookie }));
  assert.ok(texts.includes("Location lookup failed: Nominatim 503"), texts.join("\n"));
  assert.ok(!texts.join().includes("Teststrasse"));
});

test("a failed image check logs the reason", async () => {
  const env = makeEnv({ ai: fakeAI({ fail: true }) });
  const texts = await errorsFrom(() => aiCheck(env, new Uint8Array([1, 2, 3]), "image/jpeg"));
  assert.deepEqual(texts, ["AI image check failed: AI unavailable"]);
});

test("a failed small copy logs the image and the reason", async () => {
  const env = { IMAGES: { get: async (key) => (key === "original.jpg" ? { body: "bytes" } : null) }, RESIZER: fakeResizer({ fail: true }) };
  const texts = await errorsFrom(() => smallCopy(env, { id: "img1", r2_key: "original.jpg" }));
  assert.deepEqual(texts, ["Small copy failed for img1: IMAGES_TRANSFORM_ERROR 9422"]);
});
