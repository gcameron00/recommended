// Worker entry point. Static files in ./public are served before this runs,
// so it only sees requests that don't match a file.

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return Response.json({ ok: true, environment: env.ENVIRONMENT ?? "unknown" });
    }

    // Anything else: let the assets binding answer (404 if nothing matches).
    return env.ASSETS.fetch(request);
  },
};
