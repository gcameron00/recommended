# Recommended

A community website for sharing recommendations: albums, restaurants, TV
series and more, from people you know and trust. No scores, no ads, no
negative reviews: you either recommend something or you don't.

The full concept is in **[docs/idea.md](docs/idea.md)**; how and in what
order we're building it is in **[docs/plan.md](docs/plan.md)**.

## Where we're heading

- **Items and recommendations.** Each thing (a restaurant, a TV series)
  exists once on the site. Members recommend it, with a note on why. See
  [Recommendations](docs/idea.md#recommendations).
- **Categories with their own attributes.** A restaurant has a location; an
  event has dates. Members propose new categories and administrators approve
  them. See [Categories](docs/idea.md#categories).
- **Trusted people.** Members follow each other and can filter the site to
  the people they follow. See [Community](docs/idea.md#community).
- **Easy submission.** Paste a link and the site proposes what it is; the
  member checks it before saving. See [URL scanning](docs/idea.md#url-scanning).
- **Privacy first.** Interests come from what members say and do, not what
  they view; visitors are not tracked. See
  [Interests and privacy](docs/idea.md#interests-and-privacy).
- **Moderation** per category or region, with an audit log. See
  [Moderation](docs/idea.md#moderation).
- **AI-agent friendly.** An MCP server so members' assistants can search and
  contribute. See [MCP access](docs/idea.md#mcp-access).

What the site will never do is listed under
[Non-goals](docs/idea.md#non-goals).

## Status

Concept stage. The site currently shows a holding page.

The [first version](docs/idea.md#first-version) will launch invite-only with
two categories, **Restaurant** and **TV Series**. Interest matching, MCP
access and member-proposed categories follow later. Progress is tracked in
the [plan's phases](docs/plan.md#phases).

## How we work

Every change is a pull request. A human reviews it in the branch's Preview,
then approves and merges it. Docs are updated in the same PR as the change,
and Previews replicate production with their own data. Details in
[docs/plan.md](docs/plan.md#how-we-work).

## Layout

```
docs/idea.md       the concept: what the site is and the decisions made so far
docs/plan.md       how we build it: working practices, phases, open decisions
public/            static files, served directly by Workers Assets
src/index.js       Worker entry point (runs for paths that aren't files, e.g. /api/*)
test/              node:test tests (no dependencies)
wrangler.toml      Worker config: production at the top, Previews in [previews]
.github/workflows/ci.yml   runs npm test on PRs and pushes to main
```

## Deployment

Deployed by **Cloudflare Workers Builds**, with no GitHub Actions deploy.
`main` deploys to production with `npm run deploy`; every other branch gets a
Preview URL with `npm run preview`. `/api/health` reports
`"environment":"production"` or `"preview"`.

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
