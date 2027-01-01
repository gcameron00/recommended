# Plan

How we get from the holding page to the [first version](idea.md#first-version)
described in [idea.md](idea.md), and what comes after.

`idea.md` says **what** the site is. This file says **how and in what order**
we build it. Both are kept up to date as work happens (see
[How we work](#how-we-work)).

## How we work

- **Every change is a pull request.** Agents (and people) work on a branch and
  open a PR. Nothing is pushed straight to `main`.
- **Review happens in the Preview.** Every branch gets a Preview URL from
  Workers Builds. A human checks the change there, not just the diff.
- **A human approves and merges.** Agents do not approve or merge PRs unless
  the human explicitly asks them to.
- **Documentation stays current.** A PR that changes behaviour, setup or
  decisions also updates the docs it affects: `idea.md` for what the site
  does, this plan for progress and decisions, `README.md` for setup and
  status. Ticking off a step here is part of the PR that finishes it.
- **Tests stay green.** `npm test` runs on every PR. New behaviour comes with
  tests.

## Previews replicate production

A Preview should behave like production, with its own data, so that reviewing
in a Preview is meaningful and never touches real members' data.

- **Every binding has a preview twin.** Anything added at the top of
  `wrangler.toml` (D1 database, R2 bucket, vars, secrets) is repeated under
  `[previews]`, pointing at a separate preview resource. Previews inherit
  nothing.
- **Migrations run on both.** `npm run deploy` applies D1 migrations to the
  production database before deploying; `npm run preview` applies them to the
  preview database before creating the Preview (see README, D1).
- **Seed data for previews.** The preview database has a small, repeatable set
  of fake members, categories, items and recommendations, so a reviewer has
  something to look at. Never copy production data into it.
- **One preview database, shared by all branches.** Keep it simple: there is
  one preview database, not one per branch. So migrations must be additive and
  safe to apply while another branch's Preview is using the same database.
- **Scheduled jobs don't run in Previews.** Cron Triggers apply to production
  only. Anything scheduled (trending, archiving past events) must also be
  callable on demand, for example from an admin page, so it can be checked in
  a Preview.
- **Email in Previews.** Previews get their own email binding, restricted by
  Cloudflare (`allowed_destination_addresses`) to a reviewer address on the
  site's domain, which is forwarded to the reviewer's inbox. Any other address
  gets the login code shown on screen instead of an email. Personal addresses
  never go in `wrangler.toml`: the repository is public.
- **Queues in Previews.** Previews send feedback to their own Queue
  (`goodshout-feedback-preview`), never the production one. Nothing consumes
  it, as Worker Previews can't: check its messages in the dashboard. The
  feedback secret has its own preview value.
- **Previews are protected.** Preview URLs are public by default. Turn on
  Cloudflare Access for Previews before the first Preview with login or data
  in it.

## Technical shape

Kept deliberately small, all on Cloudflare:

| Need | Choice |
|---|---|
| Web app and API | This Worker; static files from `public/` |
| Data | D1 (production and preview databases) |
| Images | R2 (production and preview buckets) |
| Login | Email one-time code or link; sessions in D1 |
| Sending email | Cloudflare Email Service (`send_email` binding), from the site's domain |
| URL scanning | Page metadata, then Workers AI to fill gaps |
| Trending, archiving | Computed at query time, or a Cron Trigger plus an on-demand admin action |
| MCP server (later) | Served by this Worker, using the same permissions as the website |
| Feedback | A Cloudflare Queue to the separate feedback Worker ([recommended-feedback](https://github.com/gcameron00/recommended-feedback)) |

Plain JavaScript, no framework unless a need appears.

## Phases

Each phase is one or more PRs, each reviewed in its Preview. A phase is done
when its steps are merged and the docs reflect it.

### Phase 0: Foundations

- [x] Worker connected to Workers Builds, production and Previews building
- [x] Concept written up in `idea.md`
- [x] Holding page and project README
- [x] Turn on Cloudflare Access for Previews
- [x] Create production and preview D1 databases; wire migrations into
      `deploy` and `preview` scripts
- [x] Decide how tests run against D1 (see [Decisions](#decisions-to-make))
- [x] First migration: members, sessions, settings
- [x] Preview seed data script

### Phase 1: Members and login

- [x] Invites: an administrator creates single-use invite links (14 days);
      who invited whom is recorded. Members creating invites comes later.
- [x] Email login with a one-time code; sessions
- [x] Roles: member, moderator, administrator; administrators change roles
- [x] Profile: display name, bio and photo
- [x] New-member posting limit: length and daily posts set by an
      administrator (enforced from Phase 3)
- [x] Log out, and log out everywhere
- [x] First administrator added to the production database (one-off)

### Phase 2: Categories and items

- [x] Settle attribute types and how categories share attributes:
      attribute groups (see `idea.md`, Categories)
- [x] Administrators create and edit attribute groups, categories and
      pick-list values
- [x] Launch groups (Place, Business, Screen) and categories (**Restaurant**,
      **TV Series**)
- [x] Items: name, URL, attributes from the category's groups and its own;
      members add them, and the member who added one (or a moderator or
      administrator) edits it
- [x] Location: address lookup, pin to confirm on a map, derived area, town
      and country
- [x] Pick-list value suggestions from members, approved by administrators
- [x] Images in R2 (production and preview stores, both in the EU): one main
      image per item, and profile photos, with file checks, metadata removal,
      an AI check, and a review queue for moderators
- [x] Item page and browsing by category
- [x] OpenStreetMap map on item pages for Places

### Phase 3: Recommending and browsing

- [x] Recommend an item (the star), with an optional note; one per member per
      item; edit the note or withdraw; adding an item recommends it
- [x] New-member posting limit enforced (recommendations, including adding
      items)
- [x] Submitting an item checks for an existing match and offers to recommend
      that instead
- [x] Home page: most recommended and trending (members; visitors keep the
      holding page until launch)
- [x] Browse and search by category and attribute
- [x] Member profile page listing their recommendations

### Phase 4: People and conversation

- [x] Follow members; the home page mixes in recommendations from people you
      follow
- [x] Filter to only people you follow
- [x] Comments on items (flat list)
- [x] Save for later

### Phase 5: URL scanning

- [x] Read page metadata (title, description, image, structured data)
- [x] Workers AI fills gaps and suggests the category (part 2)
- [x] Pre-filled form that the member always confirms
- [ ] Good results for Google Maps and restaurant sites, IMDb and streaming
      services (part 1 covers sites with schema.org details and Google Maps
      links; part 2 tunes with real pages)
- [x] Book category (issue #41): migration 0014, book pages (schema.org
      `Book`, Open Graph `book`), Amazon links through Open Library,
      per-pick-list other names, duplicate check by author
- [x] Per-category scanning rules in `src/scan-rules.js`, so Film, Album and
      Wine (#42–#44) are each a small addition
- [x] Film category (issue #42): migration 0015, film pages (schema.org
      `Movie`, Open Graph `video.movie`), Letterboxd, director from pages and AI
- [ ] Film details for IMDb links (an outside film database), in its own PR
- [x] Album category (issue #43): migration 0016, album pages (schema.org
      `MusicAlbum`, Open Graph `music.album`), edition words, EPs, duplicate
      check by artist
- [x] Wine category (issue #44): migration 0017, shop pages (a `Product`
      that says it's wine), German and French names, name tidying, wine icon

### Phase 6: Moderation

In four parts, one PR each:

1. Flags and the audit log
2. Moderator assignments and the administrators' catch-all
3. Actions on content: hide, remove, move, merge
4. Actions on members: warn and suspend, and telling members

- [x] Flag items, recommendations and comments, with the reasons from
      `idea.md` (part 1)
- [ ] Assign moderators to categories (part 2)
- [ ] Moderator actions: edit, move, merge, hide, remove, warn, suspend
      (time-limited; administrators confirm or suspend for longer), dismiss
      with justification (part 1: dismiss with justification, and resolve)
- [ ] Administrators cover the gaps: all open flags, flags no moderator can
      handle, and a warning for categories with no moderator (part 2)
- [x] Audit log of all moderator actions, visible to administrators (part 1;
      each later part adds its actions to it)
- [ ] Tell members about actions on their content (settle the edge cases open
      in `idea.md`) (part 4)

### Redesign: Gallery

The "Gallery" direction from the design proposals (the `goodshout-design`
repo): picture-led and app-like, with one coral accent for the main
actions. It runs alongside Phase 6 and should be done before launch. In six
parts, one PR each:

- [x] Layout and styles (part 1): a sidebar on computers, an icon rail on
      tablets, and a top bar plus a bottom tab bar (with Recommend in the
      middle) on phones; Review and Admin by role; Log out on the profile
      page; every page restyled, light and dark
- [x] Cards and the home page (part 2): images and recommenders' faces in
      lists, category counts in the sidebar, the trending feature and
      shelves, an "Around …" shelf, "Everyone / People I follow", relative
      dates
- [x] Browse (part 3): filter chips, a filter drawer, sort, a picture grid
- [x] Item page (part 4): picture and facts side by side, note cards,
      directions, more from the category
- [x] Add from a link (part 5): three steps and a live card preview
- [x] Profile (part 6): a colour band, a picture grid, tabs by category
- [x] Collapsible sidebar (follow-up): a button folds the sidebar to icons
      on tablets and computers, remembered on the device

### Phase 7: Privacy and launch

Privacy first (part 1), then sharing previews and icons (part 2), then the
launch items.

- [x] Members can see and change what the site holds about them
- [x] Export my data; delete my account
- [x] Privacy page; no cookies beyond the session
- [x] Privacy page: name who runs the site and a contact address;
      `security.txt`
- [x] Sharing previews (Open Graph cards) and a home-screen icon (part 2)
- [ ] Final custom domain (the temporary one is `goodshout.club`);
      decide whether to keep `workers.dev` reachable. The holding page's
      sharing tags (`public/index.html`) and `security.txt` (Canonical,
      Policy) name the domain and must change too
- [ ] Invite the first members

That completes the first version.

### Feedback

Members send feedback about the site to the developers' feedback tool, a
separate Worker and repository
([recommended-feedback](https://github.com/gcameron00/recommended-feedback),
whose `docs/` hold its design and plan). This site's part:

- [x] "Send feedback" form, members only: type and text (2,000 characters),
      signposts to Report links and the security address, and what's sent
- [x] Links: footer (members), profile, "Not found" pages, and a new
      "Something went wrong" page for errors
- [x] The message (version 1 of the contract in recommended-feedback's
      `docs/idea.md`) on a Queue, with the page, browser, screen size,
      language and a pseudonymous sender; production and preview Queues
- [x] 5 a day per member; the times kept a day, in the download, deleted with
      the account
- [x] Privacy page section
- [x] Set the `FEEDBACK_SENDER_KEY` secret for production and Previews
- [x] First real message through production, then discarded in the feedback
      tool
- [x] Privacy page states how long feedback is kept (the feedback tool's
      retention rules, Phase 2 there)

## After the first version

Roughly in this order, each re-planned here when it starts:

1. Notifications and personal lists
2. Interest matching, with members able to see, edit and turn it off
3. More categories: Album, then Event with time-bound items (dates, archiving,
   repeats)
4. Member-proposed categories, approved by administrators
5. MCP server: members search, read, recommend and submit; moderators and
   administrators do their work; assistant content labelled and rate-limited
6. Opening public sign-up, with more anti-spam if needed
7. Regional editions, starting with Laax

## Decisions to make

| Decision | Needed by | Notes |
|---|---|---|
| When a member is not told about a moderation action | Phase 6 | Open in `idea.md`. |
| Final domain name | Phase 7 | `goodshout.club` is temporary. |

## Decisions made

| Decision | Made in | Outcome |
|---|---|---|
| How tests run against D1 | Phase 0 | `node:test` with Node's built-in SQLite. Tests apply the real `migrations/` files to an in-memory database through a small D1 stand-in (`test/d1.mjs`). No extra dependencies (until Phase 7, part 2: the card tests use resvg, so CI runs `npm ci`). |
| Database location | Phase 0 | Both D1 databases in Western Europe (`weur`). |
| Temporary domain | Phase 0, changed before Phase 1 | Production runs at `https://goodshout.club` until the final domain is chosen (it replaced `recommended.gcameron.com`); `workers.dev` stays on meanwhile. |
| Preview protection | Phase 0 | Cloudflare Access is on for Preview URLs. |
| Email provider | Before Phase 1 | Cloudflare Email Service (Workers Paid; 3,000 emails a month included). Sends from `goodshout.club`, which only this site sends from, so Cloudflare's strict DMARC policy is fine. Previews are limited to `review@goodshout.club`, forwarded by Email Routing. Trade-off: the service is in public beta and new accounts start with a low daily limit. |
| Login method | Phase 1 | A 6-digit code by email, valid 10 minutes, 5 wrong tries, 5 codes an hour per address. The limits hold for requests sent at the same moment, and a code works once. The log-in page answers the same for members and strangers, also when the hour's codes are used up or a code is refused, so it doesn't show who is a member. No login link for now: mail scanners can open links before the member does. |
| Sender address | Phase 1 | `noreply@goodshout.club` (no standard exists; Cloudflare uses `noreply@`). The binding may only send from it. Email Routing forwards `review@` and `postmaster@`; a catch-all rule drops everything else, including replies to `noreply@`. |
| Sessions | Phase 1 | Random token in a `__Host-` cookie (Secure, HttpOnly, SameSite=Lax), 30 days; only its hash is stored. Form posts must come from the site itself (Origin check). |
| Joining | Phase 1 | A new member is created only after entering the code sent to their address, so every member has a confirmed email. |
| First administrator | Phase 1 | Added directly to the production database once; after that, administrators invite and promote. |
| Brand name | After Phase 1 | **Good Shout**, matching the temporary domain: on every page, the holding page and as the email sender name. The repository, Worker and databases keep the name `recommended`. The name is set in one place (`SITE_NAME` in `src/email.js`) so it can change with the final domain. |
| Attribute model | Phase 2 | No fixed category classes. Reusable **attribute groups** (Place, Business, Screen) mixed into categories, plus a category's own attributes. Each category sets required/optional and searchable per attribute. Group changes reach every category using it. Only administrators manage groups. Some attributes are derived by the site (area, town, country from a location). |
| Address lookup and maps | Phase 2 | OpenStreetMap: its address search (Nominatim) and map tiles. Both are free but have usage policies (light use, identify the site, show attribution), which suit an invite-only site; switch to a paid provider if traffic grows. |
| Images | Phase 2 | One main image per item, plus profile photos, stored in R2. A photo attribute type and galleries wait. |
| Item values | Phase 2 | One row per item per attribute, stored as text (several choices as a JSON list of value ids, a location as JSON). Attributes and pick-list values are hidden, never deleted, so existing items keep their values. Derived attributes can't be set from forms. |
| Who edits items | Phase 2 | Any member adds items. The member who added one, moderators and administrators can edit it. Per-category moderators come with moderation (Phase 6). |
| Launch reference data | Phase 2 | The launch groups, categories and pick-list values are created by a migration (`0004`), so production and Previews start identical. After that, administrators change them from `/admin/categories`. |
| How addresses are looked up | Phase 2 | The browser asks the site (`/api/geocode`, members only); the site asks Nominatim with a `GoodShout/1.0` User-Agent and caches answers for 30 days. Visitors' details never reach OpenStreetMap. On save, the site looks up the pin (or, without one, the address) and fills area, town and country. A failed lookup never blocks saving: the address is kept as typed. An unchanged location isn't looked up again. |
| Area | Phase 2 | "Area" is the region (canton or state, e.g. Graubünden), which suits browsing and regional editions. |
| Map library | Phase 2 | Leaflet 1.9.4, served from `public/assets/vendor/` (checked against the npm package's integrity hash), so the CSP stays `script-src 'self'`. Only pages for categories with a location load it. Tiles come from `tile.openstreetmap.org` (allowed in `img-src`), with the referrer OpenStreetMap's tile policy asks for. |
| Agent environment | Phase 2, extended in Phase 5 | Cloud sessions for this repository use a personal environment, `recommended`, allowing `cdnjs.cloudflare.com`, `goodshout.club`, package registries, and (for checking URL scanning against real sites) `api.tvmaze.com`, `www.imdb.com`, `www.justwatch.com`, and for books `openlibrary.org`, `www.goodreads.com`, `www.exlibris.ch`, `www.orellfuessli.ch`, `www.amazon.de`, `covers.openlibrary.org`, `en.wikipedia.org`, `upload.wikimedia.org`, `m.media-amazon.com` and `amzn.eu`, for films `letterboxd.com`, `www.wikidata.org` and `query.wikidata.org`, for albums `music.apple.com`, `open.spotify.com` and `bandcamp.com`, and for wine `www.moevenpick-wein.com`, `www.flaschenpost.ch`, `www.denner.ch`, `www.coop.ch` and `www.globus.ch` (added with the owner's approval, Dec 2026; Open Library covers redirect to `archive.org`, which isn't allowed, so check those in the Preview). The shared Default environment is unchanged. |
| Image stores | Phase 2 | R2 `recommended-images` and `recommended-images-preview`, both in the **EU jurisdiction** (members' photos stay in the EU). Created in the dashboard: the Cloudflare connector can't choose a location. |
| Image checks | Phase 2 | JPEG, PNG or WebP only, recognised from the file's bytes (no SVG); up to 4 MB; hidden metadata (EXIF including GPS, XMP, text) removed on the server; the browser also shrinks photos to 1600 px. |
| Automatic image check | Phase 2 | Workers AI **Clef-flash** asks four yes/no questions (sexual, violence, hate, private information). Any answer at 90% or more: rejected at upload, nothing stored. 40% or more: held for a moderator. If the check is unavailable the image is held, never lost or waved through. Cost: about $0.00005 an image, within the free daily allowance (about 2,000 images a day). Cloudflare keeps none of the images (zero data retention). |
| New members' images | Phase 2 | Held for a moderator during the new-member period (set by administrators). Moderators and administrators are never held. Held images are visible only to the uploader and moderators. |
| Review queue | Phase 2 | `/review/images` for moderators and administrators: approve, or reject (deletes the file and takes it off the item or profile). Part of the wider moderation in Phase 6. |
| Serving images | Phase 2 | From the site at `/images/<id>.<ext>`; the stores stay private. The database is asked before every answer, so a removed image (or a deleted account's photo) **stops being served at once, everywhere**; only a browser that already had it may show it for up to an hour. (Until December 2026 images were cached for a year and could outlive their removal; purging the cache was considered, but a purge can fail or be rate-limited.) Browsers keep approved images for an hour, then check with a short "not changed" answer; Cloudflare's cache keeps the files for a day, so Cloudflare's CSAM Scanning Tool can check them if it's turned on (not yet: the owner is reviewing its terms). |
| Image copyright | Phase 2 | Members are asked to use their own photos or official promotional images. |
| Recommendations | Phase 3 | One per member per item. Adding an item recommends it (with an optional note). The note can be edited any time; withdrawing deletes the recommendation and it leaves the counts. |
| Trending | Phase 3 | Recommendations from the last 28 days, each weighted by how recent it is: weight = (28 − age in days) / 28, so today's counts 1, one from three weeks ago 0.25, and older ones nothing. |
| Home page before launch | Phase 3 | Visitors keep the holding page; logged-in members get the real home page (most recommended, trending). Browsing categories, items and member pages stays public. |
| Posting limit | Phase 3 | A "post" is a new recommendation (adding an item counts; editing a note doesn't), and from Phase 4 a new comment, counted over the last 24 hours. Moderators and administrators are never limited. |
| Member pages | Phase 3 | `/members/<id>` is public: display name, approved photo, bio, member since, recommendations. Never the email address or role. Suspended members' pages are hidden. |
| Duplicate check | Phase 3 | When adding, items in the same category match on the same link (ignoring https, www, trailing slash and query), a similar name (80%+ after removing accents, punctuation, bracketed text and filler words such as "the" or "restaurant"; allows typos, word order and one name inside the other), or, for places, a location within 60 m. Up to five are shown on an "Is it already here?" page before anything is saved: recommend one instead (the note comes along), or confirm it's new. A live hint on the add form shows name and link matches while typing. An image chosen first is kept for the new item, or removed if the member recommends an existing one instead. |
| Search and filters | Phase 3 | Search matches every word in an item's name. A category page filters on its searchable attributes: pick-lists and yes/no by value, text (such as the derived town) by the values items have, numbers by from/to. Any chosen value within one attribute; all chosen attributes together. Sort by most recommended (default), trending, newest or name. Filters live in the page address, so a filtered list can be shared. |
| Home page routing | Phase 3 | `run_worker_first = ["/"]` in `wrangler.toml` sends `/` to the Worker, which shows members the home page and passes visitors to the holding page (`public/index.html`). |
| Pick-list suggestions | Phase 3 | Under each pick-list on the item form: "Missing? Suggest it". A value that already exists is simply picked. A new one waits at Admin → Suggestions; approving adds it to the list and to the item it was suggested for. One pending suggestion per value. |
| Logging | Phase 3 | Workers Logs on in production and Previews: invocation logs plus `console` output, every request (`head_sampling_rate = 1`), kept 7 days. From 1 December 2026 Cloudflare bills logs by size, shared across the account (Paid: 50 GB ingested and 10 GB-month stored included each month, then $0.25/GB and $0.10/GB-month). At this site's traffic that stays well inside the allowance; lower the sampling rate if it doesn't. |
| Following | Phase 4 | Follow and unfollow from a member's page. Private: only the follower sees who they follow (`/following`); nobody is told, and there are no follower counts, since the site never rates people. Suspended members drop out of the list. |
| Following on the home page | Phase 4 | A "From people you follow" section at the top: their latest 10 recommendations, newest first, with notes. On item pages, recommendations from people you follow come first, marked "following". |
| Only people I follow | Phase 4 | `?following=1` on the home page, search and category pages (members only; ignored for visitors). Only recommendations from people you follow count: items none of them recommend drop out, and counts and trending use only theirs. Kept in the page address like other filters, not stored. |
| Comments | Phase 4 | Public, flat, oldest first, up to 1,000 characters. Members post; only the author edits (shown "edited") or deletes (deleted for good). Moderators hiding and removing comments, with the audit log, come in Phase 6. A new comment counts against the new-member posting limit (a "post" is now a new recommendation or a new comment). |
| Save for later | Phase 4 | A private bookmark (`/saved`), separate from recommending: saving doesn't recommend, and recommending doesn't remove it. Removed with its item. |
| URL scanning, part 1 | Phase 5 | "Start from a link" on the add page, and "Fill this in from it" on each add form (`POST /items/scan`, members only). The site reads the page's `<title>`, Open Graph and other `<meta>` tags, canonical link and schema.org JSON-LD, then shows the add form filled in. Nothing is saved until the member checks it and presses Add; the duplicate check and posting limit apply as usual. The category comes from the page's schema.org or Open Graph type (Restaurant and similar, TVSeries); a Google Maps link or an address points to the only category with a location; otherwise the member picks. Pick-list values are matched by name, and the first missing one is put in "Suggest it". |
| Fetching members' links | Phase 5 | Only `http`/`https` on the standard ports, public host names (no private or local addresses, internal names or passwords in the link). Redirects followed by hand, at most 5, each checked the same way. 8 seconds and 1.5 MB per page. Identifies itself as `GoodShout/1.0`. A page that can't be read still gives the form, with the link filled in and the reason shown. |
| Google Maps links | Phase 5 | Google usually answers automatic requests with a consent page, so the place is read from the link itself, after following short links (`maps.app.goo.gl`, `share.google`). Handled forms: `/maps/place/<name>/@lat,lon…!3d…!4d…`, `/maps/search/<text>`, `?api=1&query=`, `?q=`, and `google.com/search?q=<name, address>` (where `share.google` links lead). "Name, address" text is split at the first comma. A pin without an address gets the address from OpenStreetMap; an address without a pin gets the pin. The member's own link is kept as the item's link. |
| TV series details | Phase 5 | IMDb refuses automatic requests (confirmed in the Preview), so an IMDb link is looked up on **TVmaze** by its IMDb id (free, no key, CC BY-SA, 20 requests per 10 seconds; a scan makes at most two). It gives name, first year, genres, seasons that have started, status and poster. Other series pages keep their own details, and TVmaze fills only the blanks: by the IMDb id (from a link that redirects to IMDb, an IMDb link on the page, or a bare id if the page mentions exactly one, as JustWatch does), or else by exact name or the page's original title (and year, when known). When TVmaze confirms the original title, it replaces a translated one ("Slow Horses – Ein Fall für Jackson Lamb" → "Slow Horses"). Pick-list matching also knows common German names (Krimi, Komödie, Italienisch…), since sites serve Swiss visitors in German. Checked against the live JustWatch, IMDb and TVmaze from a cloud session. The form credits TVmaze when it was used. A film, or a series TVmaze doesn't know, falls back to reading the page. |
| Scan logging | Phase 5 | One log line per scan in Workers Logs: the hosts only (never the full link, including the hosts it redirected through), whether it worked, the problem, the page's type, and whether TVmaze found the show. Used to see which sites need work. |
| Images from scanned pages | Phase 5 | The page's `og:image` (or schema.org image) is fetched (JPEG, PNG or WebP, under 4 MB) and goes through exactly the same checks as an upload: metadata removal, the automatic check, and the new-member hold. The member sees it on the form and can tick "Don't use this image" or choose their own, which removes it. Images from forms that are never submitted stay stored but unused (as with the "is it already here?" page); the daily clean-up deletes them after 3 days. |
| URL scanning, part 2 (AI) | Phase 5 | When a page leaves gaps (it doesn't say what it is, its name comes only from the title, or a key field is blank: address, cuisine or hours for places; year or genres for films and series), Workers AI reads the page's visible text (up to 8,000 characters, scripts and menus removed) and answers in a fixed JSON shape. Model: **Llama 3.3 70B** (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`), zero data retention; only the public page's text is sent, never anything about the member. About 1,000–3,000 tokens a scan, roughly $0.001, within the free daily allowance at this site's size. AI only fills blanks and never overrides the page's own structured data or TVmaze; a fuller name replaces a title-only one ("Brasserie" → "Brasserie Les Trois Rois"). Its answer is checked (known category, four-digit year, http(s) links, short strings). It suggests the category after schema.org and Open Graph types. The form lists the fields AI filled, to check especially. If AI fails or isn't available, the scan carries on without it. A page with no `og:image` uses its first large `<img>` (not logos, icons or SVGs). Logged per scan: whether AI was used, and which fields it filled. |
| Book category | Issue #41, Dec 2026 | **Book** (`book`), made by migration 0014 rather than in Admin, so the ids are fixed (the scanner recognises `book.year` by its `.year` ending) and Previews get the same category; `INSERT OR IGNORE` in case it was made in Admin first. No attribute groups. Author (text, required, filterable), Year first published (number, filterable), Genres (several, filterable: Literary fiction, Crime and thriller, Science fiction, Fantasy, Historical, Biography and memoir, History, Science, Travel), Series (text). No ISBN, format or page count: they differ between editions. The name is the **original title**, not a translated edition's: taken from the page where it says so (schema.org `translationOfWork`) or from Open Library; otherwise the member corrects it. Sharing cards show the author after the category. |
| Scanning books | Issue #41 | Book pages are recognised by schema.org `Book` (preferred over a shop's `Product`) and Open Graph `book` or `books.book` (Goodreads). They give the name, author (not illustrators; Open Graph's `book:author` only if it is a name, not a link), year (`datePublished` or `book:release_date`: often the edition's, which the member checks), series (schema.org `isPartOf` a series) and cover. AI fills the author, year, genres and series from the text when they are missing (Goodreads keeps the year and genres only in its text). Checked live from a cloud session: Goodreads and Ex Libris answer; Orell Füssli (Cloudflare challenge) and Amazon (empty 202) refuse, so Ex Libris is the Swiss shop to suggest. |
| Amazon links: Open Library | Issue #41 | Amazon refuses automatic requests, but a print book's Amazon link carries its ISBN-10 (`/dp/<ISBN>`, `/gp/product/<ISBN>`, any Amazon shop, also through `amzn.eu` short links; the check digit is checked, so Kindle and other `B0…` ids are ignored). The ISBN is looked up on **Open Library** (free, no key, CC0; one search request, `search.json?isbn=`), which gives the work's title (the original title, even for a translation's ISBN), authors, first year, subjects and cover (`covers.openlibrary.org`). Only for links that can't be read: outside lookups don't add detail to pages that can. Open Library's year is sometimes wrong (it says 1800 for *A Tale of Two Cities*); the member checks. Its subjects are library headings: only those that match a genre are used, and on a novel "History", "Science", "Travel" and "Biography" are dropped (a historical novel is "History" to a library). If Open Library doesn't know the book, the form says so. The form credits Open Library when it was used; the privacy page names it. |
| Amazon pages and authors | Issue #41, found in the Preview | Amazon now sometimes serves its whole page, so an Amazon link is read first and then looked up on Open Library (IMDb links are still looked up first). The author comes from Amazon's byline, which gives each contributor's role: only authors are kept, not translators. Open Library's record can be wrong: for *The Martian*'s ISBN its only work has the author "Varios" ("various") and the year 2014. Placeholder authors (Varios, Various, Diverse, Unknown…) count as no author. Open Library still gives the original title, year, genres and a fallback cover. When Amazon refuses and Open Library fills the form, no "couldn't read that page" message is shown. If Open Library doesn't know the book, Amazon's title is tidied ("The Martian (Export): A Novel : Weir, Andy: Amazon.de" → "The Martian: A Novel"). |
| Images from scanned pages, fallbacks | Issue #41, found in the Preview | Up to three images are tried, best first: the page's own (`og:image` or schema.org), another source's (TVmaze, Open Library), then other photos on the page. Wikipedia's `og:image` is the full-size original, which can be too large; its page also has a small thumbnail. An image the automatic check refuses isn't replaced by another from the same page. Image sources that aren't addresses (pieces of a script's template, such as Amazon's `"+t.image+"`) are skipped, and a shop's main product image (Amazon's `landingImage`, its larger copy in `data-old-hires`) comes first. Amazon now sometimes serves its whole page: its edition's cover is used, and Open Library still gives the original title and author. One log line per scan says which image hosts answered (hosts only). |
| Film category | Issue #42, Dec 2026 | **Film** (`film`), made by migration 0015 (`INSERT OR IGNORE`, as for Book). The Screen group (year, genres: Horror, Family and War added to the shared list) plus **Director** (text, optional, filterable; several separated by commas). Not required: a member adding a film from memory may not know it, and the name and year usually tell which film is meant. The name is the **English title**, as for TV series, since members search in English. No running time, country or cast: they don't tell films apart better than the year and director. Sharing cards and Best of (Films) work as for other categories; Previews get a sample film. |
| Scanning films | Issue #42 | Film pages are recognised by schema.org `Movie` and Open Graph `video.movie`. They give the name, year, director (schema.org `director`, or a "Directed by" Twitter card, as on Letterboxd), genres and poster; JustWatch's German genres ("Kinder & Familie", "Krieg & Militär") have other names. Letterboxd keeps its structured data inside a CDATA comment, which is now read. When Letterboxd refuses (it always refused the Preview, with a Cloudflare challenge), the name and year come from its address (`/film/dune-2021/` → Dune, 2021), and the poster, director and year from **Wikipedia** (owner's choice, after the Preview showed no poster): its page summary (free, no key) is tried as "Name (year film)", "Name (film)", then "Name" (redirects followed, so "Amelie" gives "Amélie"), and only if none fits is its title search asked (one request, as it limits anonymous requests much more strictly). A page counts only if Wikipedia describes it as a film, with the same name and, when known, the same year ("Dune (1984 film)" isn't Dune 2021). Its title replaces the address's ("Amélie"); the director comes from the description ("1993 drama film directed by James Ivory"); a large original photo gives way to its thumbnail. The form credits Wikipedia; the privacy page names it. Wikipedia's "(film)" and "(2021 film)" are dropped from titles; AI fills the year, director and genres from its text. **No outside film lookup yet** (owner's choice): IMDb refuses automatic requests and TVmaze knows only series, so a film's IMDb link gives only the link, and the form says so; with no category chosen, an IMDb title TVmaze doesn't know opens the Film form (it is most likely a film). Wikidata was tried from a cloud session: its API rate-limited at once (429) and its query service took 1.5–110 seconds a query, sometimes failing, against the 8-second limit. TMDB (free key, fast) is the likely choice for a later PR. Checked live: JustWatch (Interstellar) and Letterboxd (The Remains of the Day, Dune) fill the form fully. |
| Per-category scanning rules | Issue #41 | Everything particular to a category is in `src/scan-rules.js`: the schema.org and Open Graph types that point to it, the key fields that call for the AI step, the AI's fields and prompt lines, each pick-list's other names and whether unmatched values may be suggested, and an outside lookup (TVmaze for series, Open Library for books). Film, Album and Wine (#42–#44) each add an entry. A category made in Admin with no entry is still scanned with the general rules. |
| Pick-list other names | Issue #41 | Other names (aliases) now belong to a pick-list, not to every category: "History" is "Historical" for screen genres, but books have a History genre of their own. A label that matches a value exactly always wins over another name. Book genres never offer a page's unmatched values ("Large type books", "Book Club") as suggestions; other pick-lists still offer the first one. |
| Album category | Issue #43, Dec 2026 | **Album** (`album`, matching Best of's Albums section and the disc icon), made by migration 0016 (`INSERT OR IGNORE`). No groups. Artist (text, required, filterable), Year (number, filterable: the **original release year**, not a remaster's or reissue's; the member corrects it), Genres (several, filterable: Rock, Pop, Indie, Jazz, Classical, Electronic, Hip-hop, Soul and R&B, Folk, Country, Blues, Metal, Punk, Reggae, World, Soundtrack). No length, label, catalogue number or track count: members recommend the album, not a release. Live albums count as albums; EPs and singles don't. Previews get a sample album. Forms now say "Add an album" (the article follows the category's name). |
| Scanning albums | Issue #43 | Album pages are recognised by schema.org `MusicAlbum` and Open Graph `music.album`. The artist comes from `byArtist` (Apple Music), Spotify's description ("Fleetwood Mac · Album · 1977 · 11 songs") or the title ("… Album by …", "… Album von …"); the year from `datePublished` or `music:release_date` (both services gave the original year for remasters checked: *Abbey Road* 1969); genres from Apple Music (its German and sub-genre names have other names, such as "Arena-Rock" → Rock; unmatched ones, and "Music" itself, are never suggested). Spotify gives no genres, so AI fills them. Edition words are dropped from the name: "(Remastered 2009)", "(Super Deluxe)", "[50th Anniversary Edition]", "- Remastered 2021", "(2019 Mix)", "- EP"; "(Live)" and "(Taylor's Version)" stay. The AI step is asked for the artist, and for the original year when a remaster's page mentions it. **EPs and singles** (Apple Music's "- EP" names and "EP ·" descriptions, Spotify's "· EP ·", schema.org `EPRelease`) aren't suggested as Album, even by AI; the form says why, and the member can still choose Album. No outside lookup: both services answer. Bandcamp refuses automatic requests (403 from a cloud session), and its albums are on each artist's own subdomain; its pages have `MusicAlbum` details, so they fill the form if the Worker is let in. Checked live: Apple Music (*Rumours* from the Swiss store in German, *Abbey Road (Remastered)*, *The Dark Side of the Moon*) and Spotify (*Rumours*, *Abbey Road (Remastered 2009)*). |
| Wine category | Issue #44, Dec 2026 | **Wine** (`wine`), made by migration 0017 (`INSERT OR IGNORE`). No groups: a product, not a place. Producer (text, required, filterable), Type (one, required, filterable: Red, White, Rosé, Sparkling, Sweet, Fortified, Orange), Country (one, filterable: Switzerland, France, Italy, Spain, Portugal, Germany, Austria, South Africa, Australia, New Zealand, USA, Argentina, Chile). **One item whatever the vintage**; grapes, region and vintage go in the note; no price or shop. No Best of section. Its own icon, a wine glass (`wine` in `src/icons.js`), which is also its illustration where an item has no picture. Previews get a sample wine. |
| Scanning wine | Issue #44 | Shops mark wines as a schema.org `Product`, which doesn't say it's wine; a page is suggested as Wine when it gives a **wine type**: a property ("Wine type", "Weintyp", "Type de vin": Denner), a filter in its breadcrumb links (`?winetype=Rotwein`: Flaschenpost) or the shop's category when it is a wine word (`product:category` "Rotweine": Mövenpick). Otherwise the AI step suggests Wine from the text. The producer is the product's **brand**, unless the brand is the shop itself (Denner lists its wines as "Denner"); the country comes from a property or the breadcrumb (`?country=Italien`). German, French and Italian names are matched for the type and country pick-lists only (Rotwein, vin rouge, rosso → Red; Schaumwein, mousseux, Prosecco → Sparkling; Süsswein, liquoreux → Sweet; Likörwein, Port → Fortified; Schweiz, Suisse → Switzerland…); unmatched values aren't suggested. The AI step is asked for the producer, the type (a fixed list) and the country in English. The name loses the **vintage, bottle size and producer** ("2022 Iconti Merlot Ticino DOC Riserva Tamborini" → "Iconti Merlot Ticino DOC Riserva"; "Barolo DOCG 2019 Pio Cesare 75cl" → "Barolo DOCG"), in `src/wine-name.js`. A shop's `Product` is now preferred to the shop's own `Organization` entry on any page (Mövenpick's page was read as "Mövenpick Wein Schweiz AG"). **Winery** no longer points to Restaurant, nor does a winery's address: a producer's page may be about its wine or a place to visit, so the AI step or the member decides. No outside source: there is no free wine database. Checked live: Mövenpick (German and French), Flaschenpost (German and French: every field from the page) and Denner (German and French: type and country; the producer from AI); Coop (403, DataDome) and Globus (Cloudflare challenge) refuse. |
| Duplicates by author | Issue #41, artists in #43 | For a category with an author or artist (an attribute ending `.author` or `.artist`), a similar name only counts as a possible duplicate when the authors may be the same: they share a name of three letters or more ("K. Ishiguro" and "Ishiguro, Kazuo" do; Ian McEwan and Ann Patchett don't). In doubt, the member is asked. The live hint on the add form sends the author too. Same link still counts whatever the author. |
| Administrators and moderation | Phase 6 | Administrators are moderators everywhere: they can do anything a moderator can, in any category or region, with the same audit log. They cover the gaps: flags in categories or regions with no moderator, content outside any category (profile photos, members themselves), and content by the moderator who would review it (no one acts on a flag about their own content). The admin pages list open flags no moderator can handle and warn about categories with no moderator. A flag follows its content when an item is moved or merged. No separate super-moderator role. |
| Suspensions | Phase 6 | A moderator's suspension is time-limited, up to a maximum administrators set (a site setting, like the new-member period). An administrator can confirm a moderator's suspension, which lifts the limit, or suspend directly for any length. |
| Moderator suspension limit | Phase 6 | Moderators can suspend for at most **7 days** by default (the administrators' setting comes with part 4). |
| Best of the year | Requested by Kris, Dec 2026; picks as a feature in a follow-up | `/best/<year>` (2026 to the current year; `/best` goes to this year), open to visitors like Browse, linked from Browse and the members' home page. Sections: TV shows, Books, Films, Albums; each finds its category by id or name (any case, singular or plural, e.g. `tv-series`, `Book`, `Movies`), and says so until an administrator adds it. **Every member's top 5**: each member enters up to 5 per section for the current year on "My top 5 of <year>" (`/my-top-5`, choosing from items on the site, linked from the profile, their public page and the Best of page), or with "Pick for Best of <year>" on an item's page (table `best_picks`, migration 0010). Their top 5 shows on their public page, in **their own order**: on "My top 5" they drag a row by its handle (mouse or touch, saved at once by a small script) or use the ↑ and ↓ buttons, which work without JavaScript (`position` on `best_picks`, migration 0011; picks not yet placed follow in the order picked, so a new pick goes to the end). The order is the member's own and doesn't change the Best of ranking. Ranking: most picked first (showing who picked), then recommendations made that year (UTC), then most recommended overall, then name. Top 5 each. The first version's hand-coded picks were replaced by this. |
| Flags (reporting) | Phase 6, part 1 | Members report an item, a recommendation or a comment from a "Report" link, choosing a reason (for recommendations and comments, "expired or closed" isn't offered) and optionally adding details (up to 500 characters). Not their own content; one open report per member per piece of content (reporting again just says it's already reported); at most 20 reports a member a day. The author isn't told who reported it. Staff see open reports at `/review/flags`, one card per piece of content with every report on it, beside the image queue. **Resolve** (dealt with, optional note) or **Dismiss** (no action needed, a written justification is required) closes every open report on that content at once. Reports about a staff member's own content are hidden from them and they can't close them. A report on content that has since been deleted or withdrawn says so and can still be closed. |
| Audit log | Phase 6, part 1 | One table (`moderation_log`), rows only ever added: who, what, on which content or member, the note given, and details (for example how many reports, or a role's old and new values). Logged in the same database batch as the action. Part 1 logs closing reports, approving and rejecting images, and role changes. Administrators read it at `/admin/log`, newest first, 100 at a time. |
| Your data | Phase 7, part 1 | "Your data" (`/me/data`, linked from the profile settings) lists everything held about the member with counts and where to change each. **Download** (`/me/export`) is one JSON file: profile (with email, who invited them, last login), recommendations, items added, comments, saved, following, top picks, images, logins (dates only), reports made, suggestions, invites sent, and moderation of them or their content (what and when, not who). Session and code hashes are left out, and so is who reported their content. The email address is changed by an administrator for now. |
| Deleting an account | Phase 7, part 1 | Immediate, after a fresh 6-digit code emailed to the member (stored as a login code, since the codes table only knows "login" and "join"; the email says it's for deleting). Deleted at once: recommendations and notes, comments, saved, follows both ways, top picks, logins and codes, open reports they made, the profile photo and images not on any item (files too). Unused invites are withdrawn and every invite note is cleared. **Items they added stay**, with their images, even those nobody else recommends, shown as "Added by a former member". The members row stays as an anonymous tombstone (`deleted_at`, migration 0012: name "Former member", no email, bio, photo or inviter), so closed reports, suggestions and the audit log keep pointing at something; the log gets an "account deleted" entry. A tombstone has no public page, can't log in, and is left out of the admin member list; the address can be invited again. The last administrator can't delete their account. The preview seed restores a seed member deleted in a Preview. |
| Feedback | Feedback | A form at `/feedback`, members only, linked from the footer (next to Privacy), the profile page, "Not found" pages and the new error page, carrying the page the member was on (path only). Not in the sidebar: it holds the main sections. Types: bug, suggestion, question, other; up to 2,000 characters. As members get no reply, "question" is offered as "Something's unclear or confusing" (the message type stays `question`). The choice of type uses a plain group (`fieldset.plain`: its heading sits like a field's label, with no box), as does the report form's "What's wrong?". Content reports and security problems are pointed to their own channels. The message goes on the Queue `goodshout-feedback` (EU jurisdiction; Previews: `goodshout-feedback-preview`) in the format agreed with [recommended-feedback](https://github.com/gcameron00/recommended-feedback) (version 1): type, text, page, time, browser, window size (from a small script), the browser's first language, `source` (production or preview) and `sender`, an HMAC-SHA256 of the member id with the secret `FEEDBACK_SENDER_KEY`, so no name, email or id leaves the site. Without the Queue or the secret, the form says feedback can't be sent. **5 a day per member** (staff too), counted in `feedback_sent` (times only, rows older than a day cleared on each send), in the member's download and deleted with their account. The general new-member posting limit doesn't apply: feedback isn't a post, and a new member hitting a bug is exactly who we want to hear from. Members aren't replied to. **Kept** (set in the feedback tool, stated on the privacy page): the member's words 5 weeks after the item is dealt with, up to 6 months if held, 3 months if never dealt with; the decision and a summary without their words stay; out of backups within 30 days more. Deleting an account doesn't remove feedback already sent, as it can't be traced to the account. The secret: `npx wrangler secret put FEEDBACK_SENDER_KEY` (production) and `npx wrangler preview base-config secret put FEEDBACK_SENDER_KEY` (Previews), each a long random value (for example `openssl rand -hex 32`); changing it later makes a member's old and new feedback look unrelated. |
| Daily limits on costly actions | Dec 2026 | Filling in the form from a link and uploading an image can each call AI, so each member can do each **50 times in any 24 hours** (`src/allowance.js`), whatever their role: far above normal use, against a runaway script or a stolen login. A scanned page's image counts with the scan, not as an upload; files refused before the AI check don't count. Over the limit, things can still be added by typing. Counted in D1 (`daily_actions`: only the kind and the time, kept a day) rather than with Cloudflare's rate limiter, which counts per location and over a minute at most. |
| Small copies of images | Dec 2026, [issue #26](https://github.com/gcameron00/recommended/issues/26) | Lists, cards and faces show a copy at most **600 px** wide (WebP), at `/images/small/<id>.webp`; item pages, the large picture on the home page and forms keep the full image. Made by **Cloudflare Images** through a binding (`RESIZER`), which needs no zone setting: chosen over a library in the Worker (a large photo can need more than its 128 MB of memory) and resizing in the browser (which would miss scanned pictures and existing ones). The copy is made **the first time it's asked for** and kept in R2 (`small/<id>.webp`), so existing images need no separate job and each is resized once. The first 5,000 a month are free; on the Images Free plan more are refused, not charged. If a copy can't be made, the full image is sent. Only approved images get one, and it is deleted with the image. |
| Fewer database trips | Dec 2026 | Each trip to D1 costs time, more so far from Western Europe, so pages ask for what they can **at the same time**: a category page went from 13 trips one after another to 4, an item page from 10 to 4 (as a member). A category and an item each load in one `batch`; the category list is loaded once per page (`categoriesFor` in `src/app.js`), for the sidebar and the page. `test/trips.test.mjs` sets a limit for each main page. |
| Daily clean-up | Dec 2026, [issue #17](https://github.com/gcameron00/recommended/issues/17) | A Cron Trigger (03:17 UTC, production only) deletes **login codes a day after they expire** (they hold email addresses, and names from joins never finished), **expired sessions**, **images on no item or profile after 3 days** (forms never sent), and the times kept for the daily limits. Administrators can run it from `/admin/settings`, as scheduled jobs don't run in Previews. If deleting an image's file fails, the next run tries again. Members and content are never touched. |
| Dependency updates | Dec 2026 | **Dependabot** opens pull requests once a month (`.github/dependabot.yml`) for npm packages and CI's actions: small updates grouped into one, major npm versions on their own, and only releases at least 7 days old. Reviewed and merged by a human like any other change. Wrangler isn't covered by the tests, so its Preview build is the check that matters. Alerts and security updates are switched on by the owner in the repository's settings. |
| Error page | Feedback | An error while answering a request now gives a "Something went wrong" page (500) with a link to send feedback, instead of Cloudflare's error. The error goes to the logs (path and stack, never form data). It covers every step, including looking up who is logged in; a broken address (such as a link cut off inside `%C3%A9`) gives "Not found". |
| Footer on phones | Feedback | The footer was hidden behind the phone tab bar: the space for the bar now goes below the footer instead of below the page's content. |
| Privacy page and cookies | Phase 7, part 1 | `/privacy`, public, linked from a small footer on every page, the login and join pages and the holding page. It covers visitors (no cookies or analytics; Cloudflare's 7-day request logs; map tiles from OpenStreetMap), members' data, the one cookie (`__Host-session`, only after logging in) and the sidebar's local storage, who handles data (Cloudflare, Workers AI, OpenStreetMap and TVmaze asked by the site), rights, and complaints to the FDPIC. A test checks visitors get no cookies. |
| Sharing previews | Phase 7, part 2 | Every page has Open Graph and Twitter card tags. **Items get a card drawn for them** (1200×630 PNG at `/og/items/<id>.png`): site name, category and town (or year), the item's name in large type (shrunk to fit four lines, then cut with "…"), "Recommended by N members", and its photo, or its category's illustration as on the site. Only approved JPEG and PNG photos are used: resvg can't read WebP, so those items get the illustration. Drawn as SVG in plain JavaScript (text wrapped using the fonts' character widths in `src/og/metrics.js`), then turned into PNG by **resvg** (`@resvg/resvg-wasm`, MPL-2.0), the project's first runtime dependency (adds about 1 MB gzipped to the Worker; about 0.15 s CPU per card). Font: **Inter** (SIL OFL), cut down to Latin characters; others may not show. The page links the card with `?v=` (a hash of what's on it), so a changed card gets a new address; cards are kept in Cloudflare's cache and browsers for a day. Any other version redirects to the current one, so made-up addresses can't make the site draw cards. Every other page uses the site card (`public/assets/og-card.png`). Both are drawn by the same code (`npm run make-images`). Previews are behind Access, so social sites can't fetch their cards; check the card's address directly. |
| Home-screen icon | Phase 7, part 2 | `apple-touch-icon.png` (180 px, coral to the edges, as iOS rounds the corners itself) and a web app manifest (`manifest.webmanifest`) with 192 and 512 px icons and a maskable one, all made from the logo by `npm run make-images`. The manifest asks for `standalone`: saved to the home screen, the site opens without the browser's bars. The status bar and theme colour follow light and dark mode. |
| Privacy contact and security.txt | Phase 7 | The privacy page names **Graham Cameron**, in Switzerland, as responsible for the site's data (Swiss data protection law and the GDPR ask for the controller's real name and contact details; an email address is enough, no postal address or Impressum for a non-commercial site, and no EU representative for small, occasional processing). Contact **privacy@goodshout.club**; security reports to **security@goodshout.club**, also in `/.well-known/security.txt` (RFC 9116, served from `public/`). Both are forwarded by Email Routing to the owner's inbox, whose spam filter handles spam; if one gets spammy, change the address (or turn on Cloudflare's Email Address Obfuscation). The names and addresses are set in `src/views-privacy.js`. **security.txt's `Expires` must be renewed every year** (by 1 December); a test fails once it has passed, so CI is the reminder. |
| Redesign | Dec 2026, before Phase 7 | The "Gallery" direction, chosen from three proposals. **System fonts** only (no web font to load). Lists showed full images at first; see "Small copies of images". Items **without a photo** show a drawn illustration for their category, with no prompt to add one. Of the optional extras, only the **"Around …" shelf** (towns the member recommends most) is in; Albums and Events aren't shown as "coming soon", and there is no Collections placeholder until personal lists exist. **Log out** moves from the header to the profile page. Part 2: every page now loads the category list for the sidebar (one small query). The **feature** is the top trending thing and the Trending shelf carries on from the second. The **"Around …" shelf** uses the town the member has recommended most things in, and is left off when there isn't one. **Faces** on cards put people the member follows first; in "People I follow" mode they show only those people. Lists show **approved pictures** only (a pending one still shows on the item's own page to its uploader and moderators). Dates read as **"3 days ago"** for about a month, then as a date; admin tables keep full dates. Part 3: a category's **quick filter chips** are links (they work without JavaScript), taken from each filter in turn, up to eight, with chosen ones first and tapped to remove. Everything is in a **Filters drawer** (an HTML popover; browsers without popovers show it below the results). Changing the **sort** reloads straight away with a small script, and a Sort button stands in without JavaScript. Results are a **grid of cards**; cross-category search keeps compact rows. Part 4: **Recommend** is one tap at the top of an item (a note can be added below); **Directions** open Google Maps (the most used on phones), with OpenStreetMap alongside; recommendations keep their order (people you follow, then notes) as **note cards**, and those without a note are smaller. Part 5: the three steps are one page after the link (the details, then the note), shown as a **step indicator** rather than separate screens, so nothing is lost going back. The **preview card** updates as the member types (a small script; without it, the card shows what the page was sent with). The add button reads **Add and recommend**, as adding counts as a recommendation. Editing has no steps or preview. Part 6: **Me** (and Profile, and your face in the top bar) now opens your own public page, which has **Edit profile** (the settings page at `/me`, where Log out is) and links to Saved, People you follow and your top 5. **Log out** was later added beside Edit profile, as it was hard to find at the foot of the settings page; Log out everywhere stays only there. Category **tabs** on a profile are links (`?c=`), shown only when someone recommends in more than one category. **Saved** becomes a picture grid too. Follow-up: the **sidebar folds to icons** with a button at its foot, on tablets and computers (phones have the tab bar). Folded, it shows only the icons, categories included, each exactly where it is when open; headings become short lines and the words show as tooltips. Tablets start folded and computers start open; a member's or visitor's choice is kept in the browser's **local storage** on that device, which is never sent to the server, so it isn't a cookie. Without JavaScript the sidebar stays open and the button is hidden. |
| Crawlers | Issue #62, Jan 2027 | 99% of requests were crawlers following every combination and order of the category filters. `public/robots.txt` closes filtered category pages and searches to all crawlers; the rest stays open to search engines and AI assistants. **AI training is refused**: a `Content-Signal` line (`ai-train=no`) and a list of known training crawlers that may fetch nothing (a request, not a block: Cloudflare's own AI crawler blocks stay off). The quick filter chips stay as links, so a chip can still be opened in a new tab, but their parameters are sorted and ones that change nothing left out, so each set of filters has one address. That alone leaves thousands of addresses per category: if crawlers that ignore `robots.txt` are still busy a week after this goes live, next are a Cloudflare security rule on filtered addresses, or chips as form buttons. Not a rate limit: the Free plan's counts per network address over 10 seconds, and crawlers stay under it. |
