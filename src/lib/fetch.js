// Fetching members' links and the services the site asks about them
// (URL scanning, docs/plan.md decisions): only public http(s) hosts on the
// usual ports, redirects followed by hand and checked, a time limit and a
// size limit.

const USER_AGENT = "Mozilla/5.0 (compatible; GoodShout/1.0; +https://goodshout.club)";
const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 5;
export const MAX_HTML_BYTES = 1_500_000;
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

// The fetch to use: tests set env.SCAN_FETCH to a fake.
const fetcher = (env) => env.SCAN_FETCH ?? fetch;

// ---- Which addresses may be fetched -----------------------------------------------

function privateIPv4(host) {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19))
  );
}

// A link the site may fetch: http or https, the standard port, and a public
// host name (no internal names, no private or local IP addresses, no user
// name or password). Returns a URL, or null.
export function fetchableUrl(raw) {
  let url;
  try {
    url = new URL(String(raw ?? "").trim());
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol) || url.port || url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host.includes(".") || host.startsWith("[")) return null; // single-label names and IPv6 literals
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|invalid|example)$/.test(host)) return null;
  if (privateIPv4(host)) return null;
  if (/^[\d.]+$/.test(host) && !/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null; // odd numeric forms
  return url;
}

// ---- Fetching ---------------------------------------------------------------------

// Follows redirects by hand so every hop is checked. Returns
// { response, url, chain } or { error, chain }; chain lists every address
// visited, which matters for short links (maps.app.goo.gl).
export async function safeFetch(env, start, { accept, signal }) {
  const chain = [];
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    chain.push(url.toString());
    let response;
    try {
      response = await fetcher(env)(url.toString(), {
        redirect: "manual",
        signal,
        headers: { "User-Agent": USER_AGENT, Accept: accept, "Accept-Language": "en,de;q=0.8,fr;q=0.6,it;q=0.5" },
      });
    } catch (err) {
      return { error: err?.name === "TimeoutError" || err?.name === "AbortError" ? "The page took too long to answer." : "The page couldn't be reached.", chain };
    }
    if (response.status >= 300 && response.status < 400 && response.headers.get("Location")) {
      const next = fetchableUrl(new URL(response.headers.get("Location"), url).toString());
      if (!next) return { error: "The link redirects somewhere the site can't follow.", chain };
      url = next;
      continue;
    }
    return { response, url, chain };
  }
  return { error: "The link redirects too many times.", chain };
}

// Reads at most `max` bytes of a body. Returns bytes, or null if larger.
async function readLimited(response, max) {
  const declared = Number(response.headers.get("Content-Length"));
  if (declared > max) return null;
  if (!response.body) return new Uint8Array(await response.arrayBuffer()).slice(0, max);
  const reader = response.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return parts.length ? concat(parts, size - value.length) : null;
    }
    parts.push(value);
  }
  return concat(parts, size);
}

function concat(parts, size) {
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p.subarray(0, size - at), at);
    at += p.length;
    if (at >= size) break;
  }
  return out;
}

function decode(bytes, contentType) {
  const charset = /charset=["']?([\w-]+)/i.exec(contentType ?? "")?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

// Fetches a page's HTML. Returns { html, url, chain } or { error, chain }.
export async function fetchPage(env, url) {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const got = await safeFetch(env, url, { accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", signal });
  if (got.error) return got;
  const { response, chain } = got;
  if (!response.ok) return { error: `The page answered with an error (${response.status}).`, chain };
  const type = response.headers.get("Content-Type") ?? "";
  if (!/text\/html|application\/xhtml\+xml/i.test(type)) return { error: "That link isn't a web page.", chain };
  try {
    // Pages bigger than the limit are read up to it: the details are at the top.
    const bytes = await readLimited(response, MAX_HTML_BYTES);
    return { html: decode(bytes ?? new Uint8Array(), type), url: got.url, chain };
  } catch {
    return { error: "The page couldn't be read.", chain };
  }
}

// Fetches an image found on a page. Returns a File, or null.
export async function fetchImage(env, rawUrl) {
  const url = fetchableUrl(rawUrl);
  if (!url) return null;
  const got = await safeFetch(env, url, { accept: "image/webp,image/png,image/jpeg;q=0.9", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (got.error || !got.response.ok) return null;
  const type = (got.response.headers.get("Content-Type") ?? "").split(";")[0].trim().toLowerCase();
  if (!["image/jpeg", "image/png", "image/webp"].includes(type)) return null;
  try {
    const bytes = await readLimited(got.response, MAX_IMAGE_BYTES);
    if (!bytes || bytes.length === 0 || bytes.length >= MAX_IMAGE_BYTES) return null;
    return new File([bytes], "scanned", { type });
  } catch {
    return null;
  }
}

// Fetches JSON from a service (such as TVmaze). Returns the parsed body,
// or null for "not found" and any failure.
export async function fetchJson(env, rawUrl) {
  const url = fetchableUrl(rawUrl);
  if (!url) return null;
  const got = await safeFetch(env, url, { accept: "application/json", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (got.error || !got.response.ok) return null;
  try {
    const bytes = await readLimited(got.response, MAX_HTML_BYTES);
    return bytes ? JSON.parse(new TextDecoder().decode(bytes)) : null;
  } catch {
    return null;
  }
}
