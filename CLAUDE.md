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
- Tests: `npm test` (node:test). CI runs it on PRs; keep it green.
- Plain JavaScript by default. Never commit secrets or `.dev.vars`.
