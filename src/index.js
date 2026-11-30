// Worker entry point. Static files in ./public are served before this runs,
// so it only sees requests that don't match a file.

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return Response.json(await health(env));
    }

    // Anything else: let the assets binding answer (404 if nothing matches).
    return env.ASSETS.fetch(request);
  },
};

// Reports the environment and whether the database answers. Outside
// production it also reports how many members there are, so a reviewer can
// see in a Preview that migrations and seed data were applied.
async function health(env) {
  const environment = env.ENVIRONMENT ?? "unknown";
  const body = { ok: true, environment, database: "unavailable" };
  if (!env.DB) return { ...body, ok: false };

  try {
    const row = await env.DB.prepare("SELECT count(*) AS members FROM members").first();
    body.database = "ok";
    if (environment !== "production") body.members = row.members;
  } catch {
    body.ok = false;
  }
  return body;
}
