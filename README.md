# template-worker

Starting point for a Cloudflare Worker with static files, deployed by
**Workers Builds** (Cloudflare's GitHub integration) with **Worker Previews**
for every non-production branch. There is no GitHub Actions deploy.

## Layout

```
public/            static files, served directly by Workers Assets
  index.html
  assets/css/styles.css
  assets/js/main.js
  assets/favicon.svg
src/index.js       Worker entry point (runs for paths that aren't files, e.g. /api/*)
test/              node:test tests (no dependencies)
wrangler.toml      Worker config: production at the top, Previews in [previews]
.claude/           SessionStart hook: offers the rename in a new repo
.github/workflows/ci.yml   runs npm test on PRs and pushes to main
```

## New project checklist

1. **Create the repo** from this template.
2. **Rename before connecting.** Set `name` in `wrangler.toml` to the Worker
   name you'll use in the dashboard (it defaults to the repo name), and
   `name` in `package.json`. If you connect first, the build fails with a
   Worker name error and Cloudflare does not open a fix-up PR: fix the name
   and push again. Opening a Claude Code session on the new repo does this
   for you: a SessionStart hook (`.claude/hooks/session-start.sh`) spots the
   placeholders and Claude offers the rename.
3. **Connect the Worker** in the Cloudflare dashboard: Workers & Pages →
   Create → Import a repository → pick the new repo.
   - Production branch: `main`
   - Build command: empty
   - Deploy command: `npm run deploy`
   - **Builds for non-production branches: on**, Preview command:
     `npm run preview`. This is its own field (Settings → Build → Previews
     Base). Previews created before you change it keep their old command.
4. **Check you're on Worker Previews.** Open Settings → Build. If it shows a
   **Set up Worker Previews** banner, the Worker is on the old preview model:
   branch builds are plain version uploads and the PR comment has no Preview
   URL. Select **Set up** and switch (it can't be undone); the next push to a
   branch builds a real Preview.
5. **Push and check.** `main` deploys to production; any other branch gets a
   Preview URL, posted as a comment on its pull request. `/api/health` should
   return `"environment":"production"` on production and `"preview"` on a
   Preview URL, and the home page shows it.
6. **Protect Previews if needed.** Preview URLs are public by default. Turn
   on Access in Worker → Settings → Domains & Routes → Preview URLs. That
   Access app has its own AUD tag (see Access below).
7. **Tidy up.** Set `compatibility_date` in `wrangler.toml` to today, update
   the LICENSE year if needed, and replace this README with the project's own.

## Previews

Previews do **not** inherit production settings. Every var and binding in the
top of `wrangler.toml` needs a counterpart under `[previews]`, pointing at
preview resources (a separate D1 database, KV namespace, R2 bucket).
Secrets are set separately for Previews: `npx wrangler preview base-config
secret put NAME` sets one for every new Preview (existing Previews keep
theirs; use `npx wrangler preview secret put NAME --name <branch>` for one). Routes and Cron Triggers apply to production
only. Previews need Wrangler 4.135.0 or later, pinned in `package.json`.

## Optional pieces

**Custom domain.** Uncomment `routes` in `wrangler.toml`, and set
`workers_dev = false` if the workers.dev URL shouldn't stay reachable (it isn't
covered by an Access app on the custom domain).

**Cloudflare Access.** If the Worker verifies the `Cf-Access-Jwt-Assertion`
token, uncomment `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` in **both** `[vars]`
and `[previews.vars]`. Production and Preview are separate Access apps with
different AUD tags; you can list both, comma-separated. Fail closed when
either is empty. The `curl` and `albums` repos have working examples.

**D1.** Uncomment the `[[d1_databases]]` and `[[previews.d1_databases]]`
blocks, create both databases (`npx wrangler d1 create <name>` and
`<name>-preview`), and paste the ids. To run migrations before every deploy:

```json
"deploy":  "wrangler d1 migrations apply DB --remote && wrangler deploy",
"preview": "wrangler d1 migrations apply PREVIEW_DB --remote --config wrangler.preview-migrations.toml && wrangler preview"
```

`wrangler.preview-migrations.toml` holds a single `[[d1_databases]]` with
`binding = "PREVIEW_DB"`, the preview database's name and id, and
`migrations_dir = "migrations"`. Never point it at production. See `albums`.

**Secrets.** Production: `npx wrangler secret put NAME`. Previews: see
above. Local dev: a `.dev.vars` file (git-ignored).

## Local development

```
npm install
npm run dev     # http://localhost:8787
npm test        # Node 22+, no install needed
```

## Licence

See [LICENSE](LICENSE).
