// A local server for checking pages in a browser (for example with
// Playwright) without Wrangler or Cloudflare: it runs the Worker with the
// test stand-ins from test/helpers.mjs (in-memory database with the preview
// seed, fake email, address lookup, image store and AI), as a Preview would.
//
//   npm run test-server        # http://localhost:8791
//
// Log in as any sample member (e.g. admin@example.com): the login code is
// shown on the page. Data lasts until the server stops.
//
// Browsers won't keep a "__Host-" Secure cookie on plain http, so the
// session cookie is renamed on the way out and back in. Form posts get the
// site's own Origin so the same-origin check passes.

import http from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.PORT ?? 8791);
const ORIGIN = `https://localhost:${PORT}`;
const repo = fileURLToPath(new URL("..", import.meta.url));

const { default: worker } = await import(join(repo, "src/index.js"));
const { previewEnv } = await import(join(repo, "test/helpers.mjs"));

const env = previewEnv();
// Draw sharing cards for real (the tests' stand-in only records them).
env.RESIZER = null; // no small copies here: lists show the full images
env.OG_RENDER = (await import(join(repo, "test/og-node.mjs"))).renderNode;
const TYPES = {
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".js": "text/javascript",
  ".html": "text/html",
  ".png": "image/png",
  ".txt": "text/plain",
};

// Static files from public/, like the ASSETS binding ("/" is index.html).
env.ASSETS = {
  fetch: async (request) => {
    let path = new URL(request.url).pathname;
    if (path === "/") path = "/index.html";
    try {
      const body = await readFile(join(repo, "public", path));
      return new Response(body, { headers: { "Content-Type": TYPES[extname(path)] ?? "application/octet-stream" } });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  },
};

http
  .createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const headers = { ...req.headers, origin: ORIGIN };
    if (headers.cookie) headers.cookie = headers.cookie.replace(/(^|; )session=/, "$1__Host-session=");
    const response = await worker.fetch(
      new Request(ORIGIN + req.url, { method: req.method, headers, body: req.method === "POST" ? Buffer.concat(chunks) : undefined }),
      env,
    );
    const out = Object.fromEntries(response.headers);
    if (out["set-cookie"]) out["set-cookie"] = out["set-cookie"].replace("__Host-", "").replace("; Secure", "");
    res.writeHead(response.status, out);
    res.end(Buffer.from(await response.arrayBuffer()));
  })
  .listen(PORT, () => console.log(`Test server on http://localhost:${PORT}`));
