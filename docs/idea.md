# Recommended

_Branded **Good Shout** for now, matching the temporary domain goodshout.club._

## Overall

Community driven website that allows members to share recommendations. Recommendations exist in categories (Album, Restaurant, TV Series, …). Each category has attributes (length, address, artist). Members recommend items and can comment on them.

## What makes it different

- **Many categories in one place**: albums, restaurants, TV series and more, rather than one site per category.
- **Trusted people**: recommendations come from people you know or choose to trust. Members can filter the site to only the people they follow, but this is optional, not forced.
- **No ads or paid placement**: nothing can be promoted for money, and businesses cannot buy visibility.
- **AI-agent friendly**: full MCP access, so members' assistants can search and contribute (see MCP access).

## Community

The site is open to everyone. It is expected to start with friends and invitees and grow from there.

Members can follow other members. Recommendations from people a member follows carry more weight in what that member sees: they appear first on the home page and on item pages. Who a member follows is private to them, and there are no follower counts.

Later (not in the first version): regional editions, for example a Laax subdomain, focused on local restaurants and events.

## People

- **Visitors** are users of the site who are either not a member or not logged in.
- **Members** are a subset of Visitors who have registered on the site. They have more functionality when logged in.
- **Moderators** are Members who are looking after some aspect of the content of the site.
- **Administrators** have control over the site, for example creating or approving new categories. They can also do everything a moderator can, anywhere on the site, and cover whatever no moderator does (see Moderation).

## Membership

Joining is invite-only at first. An administrator can open public sign-up later.

Members log in with a one-time code sent by email (no passwords). Other login methods, such as a login link or passkeys, may be added over time.

Anti-spam starts simple:

- New members have a posting limit for an initial period. An administrator sets how long that period lasts.
- The site records who invited whom.
- Further measures (a bot check at sign-up, removing the right to invite from members whose invitees misbehave) can be added if needed.

A member's public profile shows a display name of their choice, an optional short bio and photo, and their recommendations. A real name or email address is not shown or required.

## Categories

Members can propose a new category, with its attributes. An administrator approves or edits it before it goes live.

Every item has a name (what it is) and can have a URL. Beyond that, a category's attributes come from **attribute groups** plus attributes of its own.

### Attribute groups

An attribute group is a reusable bundle of attributes, mixed into any category that needs it. A category is made of one or more groups plus its own extra attributes. For example:

- **Restaurant** = Place + Business + cuisine
- a future **Bar** or **Hotel** could reuse Place + Business without redefining them.

There are no fixed classes of category: groups are combined freely.

- Each category decides, for every attribute it gets from a group, whether it is **required or optional** and whether it is **searchable/filterable**. For example, address can be required for Restaurant but optional for a Walk.
- Groups are shared. When an administrator changes a group (say, adds phone to Business), every category using it gets the change. Existing items show the new attribute blank until someone fills it in.
- Only administrators create and change groups and their attributes.

When a category's attributes change, existing items are kept. New attributes stay blank until someone fills them in; removed attributes are hidden, not deleted.

### Attribute types

- **Text**, **long text**, **number**, **yes/no**
- **Date**, **date and time**, **duration**
- **Location**: an address plus a map point, so maps and "near me" can work later
- **Pick-list**, one value or several (cuisine, genre, where to watch, price range)
- **Link / URL** (website, streaming page)
- **Image / photo**: later. For now every item has one main image (see below).
- Later: **track** (for example a GPX route for a hike, walk or ride)

Some attributes are **derived** by the site rather than entered: for example, area, town and country come from a Place's location. Members never type them, but they can be shown and used for browsing and filtering.

### Launch groups and categories

| Group | Attributes |
|---|---|
| **Place** | location (address + map point); area, town and country derived from it |
| **Business** | website, phone, opening hours (free text at first) |
| **Screen** | year (first aired or released), genres (several) |

| Category | Made of |
|---|---|
| **Restaurant** | Place + Business + cuisine (several), dietary options (several: vegetarian, vegan, gluten-free), booking advised (yes/no) |
| **TV Series** | Screen + seasons (number), status (ongoing or ended) |
| **Film** | Screen + director |
| **Album** | artist (required), year (the original release, not a remaster's), genres (several). Live albums count; EPs and singles don't. |
| **Wine** | producer (required), type (required: red, white, rosé, sparkling, sweet, fortified, orange), country. No groups: a product, not a place. |
| **Book** | author (required), year first published, genres (several), series. No groups: Screen is for things to watch. |

Screen is a group so that TV Series and Film share the year and genres (Horror, Family and War were added with Film).

Fields are there to tell which thing is meant, or to filter by; anything else belongs in the member's note. A book's ISBN, format and page count are left out: they differ between editions, and members recommend the book, not a copy. A book's name is its original title, not a translated edition's. A film's name is its English title ("Amélie", not "Die fabelhafte Welt der Amélie"), as with TV series. An album's name leaves out edition words ("Abbey Road", not "Abbey Road (Remastered 2009)"), so the same album from two links is one item; its length, label and track count are left out. A wine is one item whatever the vintage, so recommendations of the same wine collect together: grapes, region and vintage go in the member's note, and its name leaves out the vintage, bottle size and producer ("Iconti Merlot Ticino DOC Riserva", producer Tamborini). Price and where to buy are left out: they differ from shop to shop and change.

### Pick-lists

Administrators maintain the values of each pick-list (cuisines, genres, dietary options). When entering an item, a member can suggest a missing value; an administrator approves or rejects it.

### Locations and maps

A member types an address and selects "Find on map". The site looks it up (OpenStreetMap address search) and shows a pin on a map, which the member confirms or drags into place. Area (the region, such as a canton), town and country are derived from the result. If the member doesn't use the map, the site looks the address up when the item is saved. Item pages show the location on an OpenStreetMap map.

### Images

Every item has one main image (cover art, a restaurant photo), uploaded by a member, or taken from a scanned page once URL scanning exists. Members can also add a profile photo. Members are asked to use their own photos, or official promotional images.

To keep unsuitable images off the site:

- only real JPEG, PNG and WebP images are accepted, up to 4 MB, and hidden details such as where a photo was taken are removed;
- an automatic check rejects clearly unsuitable images (sexual, violent, hateful, or showing private information) and holds doubtful ones for a moderator;
- images from new members wait for a moderator's approval;
- moderators approve or reject waiting images; rejecting removes the image.

## Recommendations

The site separates the thing being recommended from the people recommending it:

- An **item** is the thing itself (an album, a restaurant, a TV series). It belongs to one category and holds that category's attributes. Each item exists once on the site.
- A **recommendation** is a member's endorsement of an item, with their own note on why. Many members can recommend the same item; each member recommends an item at most once.

There are no scores or ratings. Recommending is the only signal: a member either recommends an item (for example by starring it) or does not. There is no negative rating.

Comments belong to the item and are a flat list, with no replies. Anyone can read them; members write them, and can edit or delete their own.

Visitors can view items as:

- **Most recommended**: the items with the most recommendations;
- **Trending**: items gaining recommendations recently;
- **Best of the year** (`/best/<year>`, from 2026): each member enters their own top 5 TV shows, books, films and albums from items on the site (on "My top 5" or from an item's page) and puts them in their own order by dragging (or with ↑ and ↓), shown on their public page; the page ranks the most picked, then the most recommended that year.

A recommendation is member submitted. Either manually entered, or via a submitted URL which the site attempts to scan to propose what is being recommended. Adding an item counts as recommending it. A member can edit their note at any time, or withdraw their recommendation.

### URL scanning

The scan reads the page's built-in metadata first, then uses AI to fill gaps and suggest the category. It pre-fills the submission form; the member always checks and corrects it before it is saved. Members can start from a link on the "Add" page, or fill in a category's form from a link. Google Maps links work from the link itself, as Google rarely lets sites read its pages. IMDb doesn't let sites read its pages either, so TV series details come from TVmaze, an open TV database, which also fills gaps left by other pages. Book pages (Swiss shops such as Ex Libris, Goodreads, publishers) give the title, author, cover and often the year; Amazon doesn't always let sites read its pages, so a book's Amazon link is also looked up on Open Library, an open book database, by the ISBN in the link; the authors come from Amazon's own page when it can be read. Film pages (JustWatch, Letterboxd, streaming services) give the title, year, director, genres and poster; when Letterboxd won't let the site read its page, the name and year come from its link and the poster and director from Wikipedia. Album pages (Apple Music, Spotify) give the title, artist, year and cover, and Apple Music the genres; AI fills the genres for Spotify. An EP or single isn't suggested as an album, and the form says why. Bandcamp refuses automatic requests. Wine pages in Swiss shops (Mövenpick Wein, Flaschenpost, Denner, in German or French) give the name, producer and often the type and country, which AI completes from the page's text; Coop and Globus refuse automatic requests, so the member fills those in. A film's IMDb link can't be read yet: the Film form opens for the member to fill in (a film database lookup may come later). When a page has no built-in details (many restaurant and hotel sites), AI reads its text; the form says which fields came from AI so the member checks them especially.

Sources to handle well, eventually:

- Apple Music and Spotify (title, artist, year, cover, length);
- Google Maps and restaurant websites (name, address, location, website);
- TV and film (IMDb, streaming services, JustWatch, Letterboxd, Wikipedia);
- books (Swiss shops, Goodreads, Amazon, publishers);
- event pages (ticket sites, venue pages: date, time, place).

The first version may support only some of these, matching the categories it launches with.

Items can have an image (cover art, a restaurant photo), taken from the scanned page where allowed, or uploaded by the member.

When a member submits something that may already exist (the same link, a similar name — for books, by the same author — or for places the same spot), the site shows the likely matches and offers to add their recommendation to one of them instead of creating a duplicate. The member can still add theirs if it's different.

### Time-bound items

Some items are only of interest for a time:

- **one-off events**: a concert, a festival, a talk;
- **seasonal things**: a ski-season pop-up bar, a summer terrace, a Christmas market.

A time-bound item has a start date and time, and optionally an end date and time.

Once it has passed, it is archived: it drops out of feeds and default search, but stays on the site marked "past", with its recommendations and comments.

Something that repeats (a yearly festival, a seasonal bar) stays the same item and gets its next dates; its recommendations carry over.

## Interests and privacy

The site learns a member's interests from what they state, plus their own activity: what they recommend and who they follow. It does not track what they merely view.

Members can:

- see and edit what the site thinks they are interested in;
- turn personalisation off and use the general feed;
- see everything the site holds about them, download it, and delete their account, in line with Swiss data protection law and GDPR. Deleting removes their profile and everything personal (recommendations, comments, lists, follows); things they added stay on the site credited to "a former member", so other members' recommendations of them aren't lost.

A public privacy page says, in plain words, what the site keeps, why, where and who else handles it.

Visitors (not logged in) see the general feed (most recommended and trending) with no tracking and no cookies beyond what the site needs to work.

Recommendations are public and named: anyone can see who recommended what. This is what makes "trusted people" work.

## Usage

When a visitor comes to the site it displays the most recommended and trending items (until launch, visitors see a holding page instead). For a logged-in member it mixes these with recommendations from people they follow and items that match their interests (see Interests and privacy).

Visitors may search by name, and filter a category by its searchable attributes (for example cuisine and town for restaurants, or genre and year for TV series), sorting by most recommended, trending, newest or name.

Search engines and AI assistants may read the public pages, except filtered category pages and searches, which only repeat them. Using what members write to train AI models is refused (`robots.txt`).

Members may flag (report) an item, recommendation or comment for moderation, selecting from a list of reasons and optionally adding details (see Moderation). They can't report their own content, and the author isn't told who reported it.

## Moderation

Moderators are assigned a category, a region (once regional editions exist, e.g. Laax), or both, and look after the content within it.

Flag reasons:

- spam or self-promotion;
- wrong details or a duplicate;
- offensive or inappropriate;
- expired or closed (restaurant closed, event over, link dead).

Moderators can:

- edit items, move them to another category, and merge duplicates;
- hide content pending review, or remove it;
- warn a member, or suspend them for a time;
- resolve a flag once they've dealt with it, or dismiss it, but only with a written justification.

A moderator's suspension is limited in time: up to a maximum length that administrators set. An administrator can confirm it, which lifts that limit, or suspend a member directly for any length.

Administrators can do everything moderators can, across all categories and regions, so nothing falls through the gaps. In particular they handle:

- flags in a category or region that has no moderator (the admin pages warn about these);
- flags on content that belongs to no category, such as profile photos;
- flags on content by a moderator who would otherwise review it: no one acts on a flag about their own content.

A flag belongs to the flagged content, not to a category: if an item is moved or merged, its open flags go with it to the moderators of its new category.

Every moderator and administrator action is recorded in the same audit log, visible to administrators.

In general a member is told when their content is hidden or removed, or when they are warned or suspended, with the reason. There may be edge cases where they are not (to be decided).

## MCP access

The site is accessible as an MCP server, so members' AI assistants can use it. It is for logged-in members, moderators and administrators only; each acts with exactly their own permissions, no more.

Members can, through MCP:

- search and read items, recommendations and comments;
- recommend existing items and submit new ones (including from a URL).

Commenting, flagging, following and profile changes stay on the website.

Moderators and administrators can do all of their work through MCP: reviewing flags, editing, merging and hiding content, approving categories. These actions go into the same audit log as actions on the website.

Content added through an assistant is labelled as such ("added via assistant"), and assistants are rate-limited in how much they can submit.

## Other features

- **Save for later**: bookmark an item you want to try, without recommending it. Only you see what you've saved.
- **Personal lists**: a member's own shareable lists, for example "My Laax restaurants".
- **Notifications**: when someone you follow recommends something, or someone comments on an item you recommended.

## Feedback

Members can tell the people who build the site when something isn't working, suggest something, or say what they find unclear, from a **Send feedback** link in the footer of every page, on their profile, and on "Not found" and error pages. The link carries the page they were on.

The form has a type (something isn't working, a suggestion, something unclear or confusing, something else) and a text of up to 2,000 characters. It points elsewhere for things that have their own channel: content goes through its **Report** link (moderators), and security problems to the security address. Members are told that feedback is read but not answered individually (so the form offers "something unclear" rather than "a question"; unclear things can become help or FAQ answers), and that a summary may become a public GitHub issue, without their name.

Feedback leaves this site. It goes through a Queue to a separate tool for the developers ([recommended-feedback](https://github.com/gcameron00/recommended-feedback)), where it is sorted with AI help and turned into GitHub issues or FAQ answers when a developer approves. It carries no name or email address: a code worked out from the member's account lets developers see several messages came from one person, but not who. This site keeps only when each member sent feedback, for a day, to limit it to 5 a day.

## Non-goals

Things the site will never do:

- show ads or offer paid placement;
- offer business accounts, or let a business respond as the business;
- carry negative reviews or ratings: it is a recommendation site, not a complaints site;
- rate people: only things are recommended, never individuals.

## First version

Launch categories: **Restaurant** and **TV Series**. Together they cover a place with a location and a simple non-place category.

Included: invite-only membership with email login, items and recommendations, flat comments, following, most recommended and trending views, search by category and attribute, URL scanning for the launch categories (Google Maps and restaurant sites; IMDb and streaming services), images, flagging and moderation, and the audit log.

Later:

- interest matching (the first version uses most recommended, trending and people you follow);
- MCP access;
- member-proposed categories (administrators create categories at first);
- further categories, such as Album and Event;
- regional editions.
