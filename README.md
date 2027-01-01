# Good Shout

_Working name, matching the temporary domain goodshout.club. The repository
and the Cloudflare Worker are called `recommended`._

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

Phases 1 (members and login), 2 (categories and items), 3 (recommending
and browsing) and 4 (people and conversation) are done: members recommend
things with notes, see what's trending and most recommended, search and
filter, suggest pick-list values, follow each other (and filter to only
people they follow), comment on items and save things for later. A **Best of 2026** page
(`/best/2026`) ranks the year's top 5 TV shows, books, films and albums from
every member's own top 5 (entered and put in order at `/my-top-5`). Phase 5
(URL scanning) is under way: members can fill in the add form from a link,
with AI filling gaps from the page's text; tuning for more sites comes next.
**Books** are a category (issue #41): book pages fill in the form, and
Amazon links are looked up on Open Library by their ISBN. **Films** are a
category too (issue #42): JustWatch, Letterboxd and other film pages fill in
the form. So are **Albums** (issue #43), from Apple Music and Spotify links, and
**Wine** (issue #44), from Swiss wine shops' links.
Phase 6 (moderation) has started: members report content, moderators and
administrators resolve or dismiss reports, and every action goes into an audit
log. Phase 7's privacy part is in: a public privacy page (`/privacy`), and
"Your data" (`/me/data`), where members see what the site holds about them,
download all of it as JSON, and delete their account (after an emailed code).
It names who runs the site and gives privacy@ and security@ addresses, also
in `/.well-known/security.txt` (renew its `Expires` every December).
`public/robots.txt` closes filtered category pages and searches to crawlers, and
refuses AI training.
Shared links show a preview card: each item gets one drawn with its name,
category, town or year, recommendation count and photo; other pages use the
site's card. Saved to a phone's home screen, the site has its own icon and
opens like an app.
The "Gallery" redesign is done, in six parts:
part 1 gives every page a new layout (a sidebar on computers, a tab bar on
phones) and new styles in light and dark; part 2 brings picture cards with
recommenders' faces, a home page of shelves (trending, people you follow,
"Around …" your town), category counts in the sidebar, and dates like "3 days
ago"; part 3 turns Browse into category tiles, and each category into a
picture grid with filter chips, a filter drawer and sort; part 4 puts an
item's picture beside its facts, with one-tap Recommend, note cards, a map
with directions and more from the category; part 5 makes adding a link-first
three-step flow with a live preview of the card; part 6, the last, gives
profiles a colour band and a picture grid with tabs by category. The sidebar
also folds to icons on tablets and computers, and remembers the choice. Members can **send feedback** about the site (footer, profile, "Not found"
and error pages): it goes through a Cloudflare Queue to the developers'
feedback tool ([recommended-feedback](https://github.com/gcameron00/recommended-feedback)),
without their name. Visitors still see a holding page at
<https://goodshout.club> (a temporary domain; it will move before launch);
members log in at `/login`. Email is sent with Cloudflare Email Service (see
the plan's [decisions](docs/plan.md#decisions-made)).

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
docs/lessons.md    rules learnt from errors in earlier projects
migrations/        D1 migrations, applied to production and preview databases
public/            static files, served directly by Workers Assets
seeds/preview.sql  fake data loaded into the preview database on every Preview build
src/index.js       Worker entry point and routes (runs for paths that aren't files)
src/auth.js        sessions and one-time login codes
src/email.js       sending email; Previews show the code when sending isn't allowed
src/app.js         page rendering shared by route modules
src/catalog.js     categories, attribute groups, items: loading, checking, saving
src/geo.js         address lookup (OpenStreetMap Nominatim)
src/images.js      image uploads: checks, metadata removal, AI check, review
src/allowance.js   daily limits on reading links and uploading images
src/cleanup.js     the daily clean-up (Cron Trigger, 03:17 UTC; on demand from /admin/settings)
src/recommendations.js  recommendations and the new-member posting limit
src/duplicates.js  "is it already here?" matching
src/browse.js      trending, most recommended, search and filters
src/suggestions.js members' pick-list suggestions
src/people.js      following, comments and save for later
src/scan.js        filling in the add form from a link (URL scanning)
src/ai-fill.js     URL scanning's AI step (reads a page's text to fill gaps)
src/scan-rules.js  what scanning knows about each category (types, AI fields, aliases, lookups)
src/tvmaze.js      TV series details from TVmaze (for IMDb links and gaps)
src/openlibrary.js book details from Open Library (for Amazon links)
src/wikipedia.js   film details from Wikipedia (for Letterboxd links)
src/wine-name.js   tidying wine names (vintage, bottle size, producer)
src/lib/fetch.js   fetching members' links safely
src/routes/        route modules (catalog.js: browsing, items, catalogue admin)
src/views.js       server-rendered pages (layout, login, profile, admin)
src/views-catalog.js  pages for categories, items and catalogue admin
src/privacy.js     a member's own data: summary, download, deleting an account
src/og.js          sharing previews: page tags and what goes on an item's card
src/og/            drawing cards (SVG) and turning them into PNG (resvg); fonts
scripts/make-images.mjs   makes the site card and home-screen icons in public/
test/              node:test tests; test/d1.mjs is a D1 stand-in
wrangler.toml      Worker config: production at the top, Previews in [previews]
wrangler.preview-migrations.toml   used by npm run preview to migrate the preview database
.github/workflows/ci.yml   runs npm test on PRs and pushes to main
```

## Deployment

Deployed by **Cloudflare Workers Builds**, with no GitHub Actions deploy.
`main` deploys to production with `npm run deploy`; every other branch gets a
Preview URL with `npm run preview`. `/api/health` reports
`"environment":"production"` or `"preview"`.

**Logs**: Workers Logs is on for production and Previews (`[observability.logs]`
in `wrangler.toml`): one invocation log per request that reaches the Worker,
plus any `console` output, kept 7 days. See them in the dashboard under the
Worker's **Observability** tab (each Preview has its own). Static files are
served without the Worker, so they aren't logged.

## Previews

Previews do **not** inherit production settings. Every var and binding in the
top of `wrangler.toml` needs a counterpart under `[previews]`, pointing at
preview resources (a separate D1 database, KV namespace, R2 bucket).
Secrets are set separately for Previews: `npx wrangler preview base-config
secret put NAME` sets one for every new Preview (existing Previews keep
theirs; use `npx wrangler preview secret put NAME --name <branch>` for one). Routes and Cron Triggers apply to production
only. Previews need Wrangler 4.135.0 or later, pinned in `package.json`.

Dependabot proposes dependency updates once a month (`.github/dependabot.yml`).
Before merging one that updates Wrangler, check that its Preview build passed
and the Preview opens.

Preview URLs are protected by Cloudflare Access: only allowed reviewers can
open them.

## Members and login

- **Log in** at `/login`: a 6-digit code is emailed from
  `noreply@goodshout.club` (Cloudflare Email Service, `EMAIL` binding).
- **Join** from an invite link (`/join/…`) that an administrator creates at
  `/admin/invites`. The account is created once the emailed code is entered.
- **Profile** at `/me`; **admin** pages for invites, members and roles,
  categories and settings at `/admin`.

## Categories and items

- **Browse** at `/categories` (anyone); **add** at `/items/new` (members).
- A category is made of **attribute groups** (Place, Business, Screen) plus
  attributes of its own; administrators manage both, and pick-list values, at
  `/admin/categories`. See `docs/idea.md`, Categories.
- The launch groups, categories and pick-list values come from
  `migrations/0004_launch_categories.sql`, Book from
  `migrations/0014_book_category.sql`, Film from
  `migrations/0015_film_category.sql`, Album from
  `migrations/0016_album_category.sql` and Wine from
  `migrations/0017_wine_category.sql`; Previews also get seven sample items
  from `seeds/preview.sql`.
- **Recommendations**: one per member per item, with an optional note
  (`src/recommendations.js`); adding an item recommends it. New members'
  recommendations are limited per day. Member pages are at `/members/<id>`.
  Adding something that may already exist asks first (`src/duplicates.js`).
- **Home, search and filters** (`src/browse.js`): members' home page at `/`
  (trending, most recommended, recently added; visitors get the holding
  page), `/search`, and filters on category pages.
- **Images** (item images, profile photos) are checked, cleaned and stored
  in R2 (`IMAGES`, EU jurisdiction; `src/images.js`), checked by Workers AI
  (`AI`, Clef-flash), and served at `/images/…`. Lists show small copies
  (`/images/small/…`), made once by Cloudflare Images (`RESIZER`) and kept in
  R2. Held images wait at
  `/review/images` for moderators. Tests use a fake store and a fake AI.
- **Locations** are looked up through the site (`/api/geocode`, which asks
  OpenStreetMap's Nominatim, `src/geo.js`) and shown with Leaflet
  (`public/assets/vendor/leaflet-1.9.4/`, `public/assets/js/map.js`).
  Tests use a fake lookup (`test/helpers.mjs`), so they never reach
  OpenStreetMap.
- **In Previews** the `EMAIL` binding may only send to
  `review@goodshout.club` (forwarded by Email Routing to the reviewer). Log
  in as `review@goodshout.club` to get a real email; log in as any sample
  member (for example `admin@example.com`) and the code is shown on screen.
- **First administrator in production** is added once, directly in the
  database:
  `npx wrangler d1 execute DB --remote --command "INSERT INTO members (id, email, display_name, role) VALUES (lower(hex(randomblob(16))), '<your email>', '<your name>', 'admin')"`

## Database

D1 (SQLite), with two databases in Western Europe:

| Database | Used by | Binding |
|---|---|---|
| `recommended` | production (`main`) | `DB` at the top of `wrangler.toml` |
| `recommended-preview` | every Preview, shared | `DB` under `[previews]` |

- **Migrations** live in `migrations/`, numbered `0001_…sql`. `npm run deploy`
  applies them to production before deploying; `npm run preview` applies
  them to the preview database (via `wrangler.preview-migrations.toml`,
  which must only ever point at the preview database). Keep migrations
  additive: all Previews share one database.
- **Preview seed data** in `seeds/preview.sql` is loaded after migrations on
  every Preview build. Fake data only, `example.com` addresses, `INSERT OR
  IGNORE` so it can run again. Never copy production data into it.
- **Checking a Preview**: `/api/health` shows `"database":"ok"` and, outside
  production, the number of members.
- **Tests** run the real migrations against Node's built-in SQLite
  (`test/d1.mjs`), so `npm test` needs no database or network.

## Optional pieces

**Custom domain.** Production is on `goodshout.club` for now, set in
`routes` in `wrangler.toml` and in the dashboard (keep the two in step). When
it moves, change both, and consider `workers_dev = false` so the workers.dev
URL isn't reachable.

**Cloudflare Access.** If the Worker verifies the `Cf-Access-Jwt-Assertion`
token, uncomment `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` in **both** `[vars]`
and `[previews.vars]`. Production and Preview are separate Access apps with
different AUD tags; you can list both, comma-separated. Fail closed when
either is empty. The `curl` and `albums` repos have working examples.

**Secrets.** Production: `npx wrangler secret put NAME`. Previews: see
above. Local dev: a `.dev.vars` file (git-ignored).

## Local development

```
npm install
npm run db:local   # create a local database: migrations + preview seed
npm run dev        # http://localhost:8787
npm test           # Node 22.5+; needs npm install (for resvg, used by the card tests)
npm run make-images   # redraw public/assets/og-card.png and the icons
npm run test-server   # http://localhost:8791 with test data and fakes, no Cloudflare
```

## Licence

See [LICENSE](LICENSE).
