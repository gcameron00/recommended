// Test helpers: a fake env (database, email, assets) and request helpers.

import worker from "../src/index.js";
import { createTestDb } from "./d1.mjs";

export const ORIGIN = "https://goodshout.example";

// A stand-in for the send_email binding. With `allowed`, it refuses other
// recipients the way Cloudflare does for a restricted Preview binding.
export function fakeEmail({ allowed = null } = {}) {
  const sent = [];
  return {
    sent,
    async send(message) {
      if (allowed && !allowed.includes(message.to)) {
        const err = new Error("E_RECIPIENT_NOT_ALLOWED: Recipient not allowed");
        err.code = "E_RECIPIENT_NOT_ALLOWED";
        throw err;
      }
      sent.push(message);
      return { messageId: `msg-${sent.length}` };
    },
  };
}

// A stand-in for OpenStreetMap's Nominatim. Knows a few addresses; anything
// else has no match. Records every URL asked for in `calls`.
export const PLACES = {
  "teststrasse 5, 4051 basel": { lat: "47.5546", lon: "7.5886", display_name: "Teststrasse 5, 4051 Basel, Switzerland",
    address: { road: "Teststrasse", city: "Basel", state: "Basel-Stadt", country: "Switzerland" } },
  "via principala 1, 7032 laax": { lat: "46.8065", lon: "9.2580", display_name: "Via Principala 1, 7032 Laax, Switzerland",
    address: { road: "Via Principala", village: "Laax", state: "Graubünden", country: "Switzerland" } },
};

export function fakeGeo({ fail = false } = {}) {
  const calls = [];
  const geoFetch = async (url) => {
    calls.push(url);
    if (fail) return new Response("busy", { status: 503 });
    const u = new URL(url);
    if (u.pathname === "/search") {
      const hit = PLACES[u.searchParams.get("q").toLowerCase()];
      return Response.json(hit ? [hit] : []);
    }
    if (u.pathname === "/reverse") {
      const lat = Number(u.searchParams.get("lat"));
      const hit = Object.values(PLACES).find((p) => Math.abs(Number(p.lat) - lat) < 0.01);
      return Response.json(hit ?? { error: "Unable to geocode" });
    }
    return new Response("not found", { status: 404 });
  };
  geoFetch.calls = calls;
  return geoFetch;
}

// A stand-in for the R2 image store.
export function fakeR2() {
  const objects = new Map();
  return {
    objects,
    async put(key, bytes, options) {
      objects.set(key, { bytes: new Uint8Array(bytes), contentType: options?.httpMetadata?.contentType });
    },
    async get(key) {
      const o = objects.get(key);
      return o ? { body: o.bytes, httpMetadata: { contentType: o.contentType }, arrayBuffer: async () => o.bytes.slice().buffer } : null;
    },
    async delete(keys) {
      for (const key of [keys].flat()) objects.delete(key);
    },
  };
}

// A stand-in for the Cloudflare Images binding: "resizes" to a short text
// naming the options. `calls` counts; `fail` makes it throw; `during` runs
// while an image is being resized.
export function fakeResizer({ fail = false } = {}) {
  const resizer = {
    calls: 0,
    fail,
    during: null,
    input: () => ({
      transform: (t) => ({
        output: async (o) => {
          resizer.calls++;
          await resizer.during?.();
          if (resizer.fail) throw new Error("IMAGES_TRANSFORM_ERROR 9422");
          return { response: () => new Response(`small ${t.width} ${t.fit} ${o.format}`) };
        },
      }),
    }),
  };
  return resizer;
}

// A stand-in for Workers AI's Clef-flash. `scores` sets the probability for
// each question (default all low); `fail` makes it throw.
// Workers AI: answers image checks (Clef-flash `questions`) with `scores`,
// and text-model calls (`messages`, the scan's AI step) with `extract`, a
// partial answer whose other fields are empty.
export function fakeAI({ scores = {}, fail = false, extract = {}, extractFail = false } = {}) {
  const calls = [];
  return {
    calls,
    async run(model, input) {
      calls.push({ model, input });
      if (fail) throw new Error("AI unavailable");
      if (input.messages) {
        if (extractFail) throw new Error("JSON Mode couldn't be met");
        const empty = { category: "none", name: "", address: "", phone: "", website: "", opening_hours: "", cuisine: [], dietary: [],
          booking_advised: "unknown", year: "", seasons: "", status: "unknown", genres: [] };
        return { response: { ...empty, ...extract } };
      }
      const answers = {};
      for (const key of Object.keys(input.questions)) answers[key] = { noul: scores[key] ?? 0.01 };
      return { model: "clef-flash", answers };
    },
  };
}

// A stand-in for a Queue producer binding: records what was sent; `fail`
// makes sending throw.
export function fakeQueue({ fail = false } = {}) {
  const sent = [];
  return {
    sent,
    async send(body) {
      if (fail) throw new Error("Queue unavailable");
      sent.push(structuredClone(body));
    },
  };
}

export function makeEnv({ environment = "production", seed = true, allowed = null, geo = fakeGeo(), ai = fakeAI() } = {}) {
  return {
    GEO_FETCH: geo,
    IMAGES: fakeR2(),
    RESIZER: fakeResizer(),
    AI: ai,
    ENVIRONMENT: environment,
    MAIL_FROM: "noreply@goodshout.club",
    DB: createTestDb({ seed }),
    EMAIL: fakeEmail({ allowed }),
    ASSETS: { fetch: async () => new Response("asset", { status: 200 }) },
    // Sharing cards: a stand-in that records the SVG (test/og.test.mjs also
    // renders for real with test/og-node.mjs).
    OG_RENDER: fakeRender(),
    FEEDBACK_QUEUE: fakeQueue(),
    FEEDBACK_SENDER_KEY: "test-feedback-sender-key",
  };
}

export function previewEnv() {
  return makeEnv({ environment: "preview", allowed: ["review@goodshout.club"] });
}

export async function call(env, path, { method = "GET", form, multipart, cookie, origin = ORIGIN, headers: extra = {} } = {}) {
  const headers = { ...extra };
  if (cookie) headers.Cookie = cookie;
  if (method === "POST" && origin) headers.Origin = origin;
  let body;
  if (form) {
    body = new URLSearchParams(form);
    headers["Content-Type"] = "application/x-www-form-urlencoded";
  }
  if (multipart) {
    // [[name, value]] where value is a string or a File.
    body = new FormData();
    for (const [k, v] of multipart) body.append(k, v);
  }
  return worker.fetch(new Request(ORIGIN + path, { method, headers, body }), env);
}

export function sessionFrom(res) {
  const match = (res.headers.get("Set-Cookie") ?? "").match(/__Host-session=([^;]*)/);
  return match && match[1] ? `__Host-session=${match[1]}` : null;
}

export function lastCode(env) {
  const msg = env.EMAIL.sent.at(-1);
  return msg?.text.match(/\b(\d{6})\b/)?.[1] ?? null;
}

export function codeOnScreen(html) {
  return html.match(/class="code">(\d{6})</)?.[1] ?? null;
}

// Logs in through the real flow and returns the session cookie.
export async function login(env, email) {
  const res = await call(env, "/login", { method: "POST", form: { email } });
  const page = await res.text();
  const code = codeOnScreen(page) ?? lastCode(env);
  if (!code) throw new Error(`no code for ${email}`);
  const verified = await call(env, "/login/verify", { method: "POST", form: { email, code } });
  const cookie = sessionFrom(verified);
  if (!cookie) throw new Error(`login failed for ${email}: ${verified.status}`);
  return cookie;
}

export function fakeRender() {
  const svgs = [];
  const render = async (svg) => {
    svgs.push(svg);
    return new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  };
  render.svgs = svgs;
  return render;
}
