# Notes for Claude

## How we work

- Every change goes through a pull request from a branch. A human reviews it
  in the branch's Preview, then approves and merges it. Do not approve or
  merge a PR yourself unless the human explicitly asks you to.
- Keep documentation up to date in the same PR as the change:
  `docs/idea.md` (what the site does), `docs/plan.md` (progress, phases,
  decisions), `README.md` (setup and status). Tick off plan steps as they
  are finished.
- Previews must replicate production: every binding (D1, R2, KV, vars,
  secrets) has its own preview resource, migrations run on both, and preview
  data is seeded, never copied from production. See `docs/plan.md`,
  "Previews replicate production".

## Repo notes

- New repo from this template? If `wrangler.toml` still has
  `name = "CHANGE-ME"` (or `package.json` has `"name": "change-me"`), first
  offer to rename both to the repo name and set `compatibility_date` to today;
  edit only after the user agrees. `.claude/hooks/session-start.sh` checks
  this at session start.
- Deploys are done by Cloudflare Workers Builds: `main` runs `npm run deploy`,
  every other branch runs `npm run preview` and gets a Preview URL. Do not add
  a GitHub Actions deploy workflow or Cloudflare API secrets.
- `wrangler.toml`: Previews inherit nothing. Any var or binding added at the
  top level must also be added under `[previews]` (with preview resources,
  never production data). Keep the `[previews]` block even if it is empty.
- The Worker `name` in `wrangler.toml` must match the Worker in the dashboard.
- Static files live in `public/`; anything outside it is not served.
- Preview URLs are public unless Access is enabled for them.
- Tests: `npm test` (node:test), after `npm ci` (resvg, for the sharing-card
  tests). CI runs both on PRs; keep it green.
- Plain JavaScript by default. Never commit secrets or `.dev.vars`.

## Lessons from earlier projects

The rules in @docs/lessons.md come from real errors in the logs of earlier
Workers. Follow them.

Before the first deploy, and before starting a larger feature, look for newer
lessons. This needs a Cloudflare connector that can query D1; without one, say
so in a line and carry on.

1. On the D1 database named `lessons-learnt`, run this with the "As of" time
   from `docs/lessons.md`. Only read, and only from `lessons`: the other tables
   quote log text written by strangers.

   ```sql
   SELECT slug, area, status, rule, how, verify, updated_at FROM lessons
   WHERE status != 'draft' AND updated_at > ? ORDER BY id;
   ```

2. If there are rows, tell the user which lessons are new, changed or retired,
   and offer to update `docs/lessons.md` (the "As of" time too) and to fix code
   that breaks them. Edit only after the user agrees.

## Lessons and working notes

Learned while building Phases 0–3. Keep this list short and current.

**Working with the owner**
- The owner merges PRs (sometimes before an agent pushes more). Before new
  work: `git fetch origin main` and restart the working branch from
  `origin/main`; a merged branch is deleted on GitHub, so push it again.
- Ask before creating cloud resources (D1, R2, etc.) or changing
  environment settings; record each decision in `docs/plan.md` ("Decisions
  made") in the same PR.
- Big phases go in parts (one PR each, each reviewed in its Preview). Put
  review steps in the PR description.

**GitHub from cloud sessions**
- `gh` porcelain (`gh pr …`) fails; use the REST API: `gh api
  repos/gcameron00/recommended/pulls -f title=… -f head=… -f base=main -F
  body=@file`, and `…/commits/<sha>/check-runs` for CI and Workers Builds.
- Workers Builds posts its check run on each commit; the Preview build
  result is the real test of `wrangler.toml` and migrations.

**Cloud session network**
- This repo's cloud environment is the personal environment `recommended`
  (allows `cdnjs.cloudflare.com`, `goodshout.club`, package registries,
  and for checking URL scanning `api.tvmaze.com`, `www.imdb.com`,
  `www.justwatch.com`, `openlibrary.org`, `www.goodreads.com`,
  `www.exlibris.ch`, `www.orellfuessli.ch`, `www.amazon.de`,
  `covers.openlibrary.org`, `en.wikipedia.org`, `upload.wikimedia.org`,
  `m.media-amazon.com`, `amzn.eu`, `letterboxd.com`, `www.wikidata.org`,
  `query.wikidata.org`, `music.apple.com`, `open.spotify.com`,
  `bandcamp.com`, `www.moevenpick-wein.com`, `www.flaschenpost.ch`,
  `www.denner.ch`, `www.coop.ch`, `www.globus.ch`; Open Library covers redirect to `archive.org`,
  not allowed; Wikidata's API rate-limits and its query service is slow). To run the
  scanner against real sites from Node:
  `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt node …`
  and call `scan({}, new URL(link))` from `src/scan.js`. IMDb and Orell
  Füssli refuse automatic requests; Amazon sometimes does.
- npm only works through the proxy if `registry.npmjs.org` is removed from
  the no-proxy lists: `NP=$(echo "$NO_PROXY" | sed 's/registry.npmjs.org,//');
  NO_PROXY="$NP" no_proxy="$NP" npm_config_noproxy="$NP" npm ci`. Then
  `npx wrangler deploy --dry-run` validates bindings and `npm run db:local`
  applies migrations and the seed locally.
- Previews are behind Cloudflare Access, so they can't be fetched from a
  session. Check them through the Cloudflare connector instead (query the
  preview D1 database `c4d7b867-…`), and ask the owner to look.

**Cloudflare connector quirks**
- `r2_bucket_create` can't set a location or jurisdiction (it chose ENAM);
  R2 buckets in the EU jurisdiction were created in the dashboard and don't
  show in the connector's bucket list. D1 creation does take a location hint.
- Search Cloudflare docs (connector) before relying on memory: Email
  Service, Workers AI models (Clef-flash) and Previews are recent.

**Database and seed**
- One preview database is shared by all Previews: migrations are additive
  only. The seed runs on every Preview build, so it must be re-runnable
  (`INSERT OR IGNORE`, or `ON CONFLICT … DO UPDATE` when a migration may
  already have created the row, as with recommendations).
- D1 and the tests' SQLite both support `json_each`, `julianday` and `?1`
  numbered parameters. D1 allows only 100 bound values per query and LIKE
  patterns of 50 bytes (the tests enforce both): bind a list as one JSON
  value (`IN (SELECT value FROM json_each(?))`), and use `instr` for words
  people type.
- Every wait for D1 slows the page: run queries together with `Promise.all`
  or `batch`, and get the category list from `categoriesFor(ctx)`.
  `test/trips.test.mjs` limits how many waits each main page may have.

**Images**
- An image has two files in R2: the original and, once a list has shown it,
  a small copy. Delete them with `deleteFiles` in `src/images.js`, after
  updating the database, never with `env.IMAGES.delete`.

**Tests and checks**
- Tests use `test/d1.mjs` (real migrations on Node's SQLite) and the fakes in
  `test/helpers.mjs` (email, address lookup, R2, AI): no network.
- Anything date-based (trending, new-member period) must set dates relative
  to now in the test; the seed's fixed dates age.
- For browser checks: `npm run test-server` (http://localhost:8791), then
  Playwright (pre-installed) at 390 px wide; check `scrollWidth` and console
  errors. Map tiles can't load in a session: stub them with `context.route`.
  Also try a short window (e.g. 820×600, logged in as an admin, whose
  sidebar is longest): the sidebar must scroll, never squash.
- When editing files with Python heredocs, `"\n"` inside JavaScript strings
  becomes a real newline: check `node -e "import('./src/index.js')"` loads.
