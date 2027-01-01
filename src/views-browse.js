// The members' home page, search results, and category pages with filters.

import { escape as e } from "./lib/http.js";
import { SORTS, DEFAULT_SORT } from "./browse.js";
import { icon, categoryIcon } from "./icons.js";
import { when } from "./lib/dates.js";
import { avatar, card, faces, hue, itemRow, picture, shelf } from "./views-cards.js";
import { withArticle } from "./lib/words.js";

// A list of items: picture, name, category (optional), town, faces and ★
// count.
export function itemList(items, { showCategory = true, empty = "Nothing here yet." } = {}) {
  if (!items.length) return `<p class="muted">${e(empty)}</p>`;
  return `<ul class="item-rows">${items.map((i) => itemRow(i, { showCategory })).join("")}</ul>`;
}

// "Only people I follow": a checkbox on search and category forms, for
// members.
function followingBox(member, following) {
  if (!member) return "";
  return `<label class="check"><input type="checkbox" name="following" value="1"${following ? " checked" : ""}> Only people I follow</label>`;
}

function searchBox(q = "", { member = null, following = false } = {}) {
  return `<form method="get" action="/search" class="filters" role="search">
  <div class="row-form">
    <input type="search" name="q" value="${e(q)}" placeholder="Search by name" aria-label="Search by name" maxlength="100">
    <button>Search</button>
  </div>
  ${followingBox(member, following)}
</form>`;
}

// A card from the following feed: the item, the note, and who said it when.
function feedCard(r) {
  const who = { id: r.member_id, display_name: r.display_name, photo: r.photo };
  return `<article class="card feed-card">
  <a class="card-link" href="/items/${e(r.item_id)}">${picture({ id: r.item_id, category_id: r.category_id, image_id: r.image_id, image_type: r.image_type }, { cls: "card-pic" })}</a>
  <div class="card-body">
    <p class="feed-who">${avatar(who, "sm")}<span><a href="/members/${e(r.member_id)}"><strong>${e(r.display_name)}</strong></a> recommends
    <a href="/items/${e(r.item_id)}">${e(r.item_name)}</a><span class="muted small">${e(r.category_name)} · ${when(r.created_at)}</span></span></p>
    ${r.note ? `<p class="card-note">“${e(r.note)}”</p>` : ""}
  </div></article>`;
}

// The biggest trending thing, across the top of the home page.
function feature(item) {
  const sub = [item.category_name, item.town].filter(Boolean).map(e).join(" · ");
  return `<a class="feature" href="/items/${e(item.id)}">
  ${picture(item, { cls: "feature-pic", full: true })}
  <span class="feature-text"><span class="badge">${icon("spark", "icon tiny")} Trending</span>
  <strong>${e(item.name)}</strong>${sub ? `<span class="feature-sub">${sub}</span>` : ""}
  ${item.top_note ? `<span class="feature-note">“${e(item.top_note)}”</span>` : ""}
  ${faces(item)}</span></a>`;
}

// Category tiles, with how many things each has (and, on the Browse page,
// each category's description).
export function categoryTiles(categories, { following = false, describe = false, href = null, counts = true } = {}) {
  const link = (c) => (href ? href(c) : `/categories/${c.id}${following ? "?following=1" : ""}`);
  return `<nav class="tiles${describe ? " big" : ""}" aria-label="Categories">${categories
    .map(
      (c) => `<a class="tile ${hue(c.id)}" href="${e(link(c))}">${icon(categoryIcon(c), "tile-icon")}
  <strong>${e(c.name)}</strong>${counts ? `<span class="muted small">${c.item_count} ${c.item_count === 1 ? "thing" : "things"}</span>` : ""}${
    describe && c.description ? `<span class="tile-desc">${e(c.description)}</span>` : ""
  }</a>`,
    )
    .join("")}</nav>`;
}

function tiles(categories, following) {
  return `<section class="shelf"><div class="shelf-head"><h2>Browse by category</h2></div>
${categoryTiles(categories, { following })}</section>`;
}

export function bestOfPromo() {
  const year = new Date().getUTCFullYear();
  return `<a class="promo" href="/best/${year}">${icon("trophy")}<span><strong>Best of ${year}</strong><span class="muted">The year's top TV shows, books, films and albums, picked by members</span></span>${icon("chevron", "icon tiny")}</a>`;
}

export function homePage({ member, trending, recommended, newest, categories, feed = [], followsAnyone = false, following = false, town = null, around = [] }) {
  const scope = `<nav class="scope" aria-label="Whose recommendations">
  <a href="/"${following ? "" : ' aria-current="page"'}>Everyone</a><a href="/?following=1"${following ? ' aria-current="page"' : ""}>People I follow</a></nav>`;
  const none = following ? "Nothing from the people you follow yet." : null;
  const [top, ...moreTrending] = trending;
  const fromFollowed = followsAnyone
    ? feed.length
      ? `<div class="shelf-row">${feed.map(feedCard).join("")}</div>`
      : '<p class="muted">The people you follow haven\'t recommended anything yet.</p>'
    : '<p class="muted">Follow members from their pages (start with someone whose recommendations you trust) and what they recommend shows up here.</p>';
  return `<div class="home-head">
<h1>Hello, ${e(member.display_name)}</h1>
${scope}
</div>
<form method="get" action="/search" class="home-search" role="search">
  <label class="vh" for="home-q">Search</label>${icon("search")}
  <input id="home-q" type="search" name="q" placeholder="Search everything" maxlength="100">
  ${following ? '<input type="hidden" name="following" value="1">' : ""}
  <button>Search</button>
</form>
${top ? feature(top) : ""}
<section class="shelf notes"><div class="shelf-head"><h2>From people you follow</h2>${
    followsAnyone ? `<a href="/following">People you follow${icon("chevron", "icon tiny")}</a>` : ""
  }</div>${fromFollowed}</section>
${shelf({
  title: "Trending",
  hint: "The last four weeks, newest counting most",
  cards: moreTrending.map((i) => card(i)),
  empty: top ? "Nothing else lately." : none ?? "Nothing recommended in the last four weeks yet.",
})}
${town && around.length ? shelf({ title: `Around ${town}`, hint: "Because you recommend things there", cards: around.map((i) => card(i, { note: i.top_note })) }) : ""}
${shelf({ title: "Most recommended", cards: recommended.map((i) => card(i)), empty: none ?? "No recommendations yet." })}
${shelf({ title: "Recently added", cards: newest.map((i) => card(i)), empty: none ?? "Nothing added yet." })}
${tiles(categories, following)}
${bestOfPromo()}`;
}

export function searchPage({ q, results, categories, member = null, following = false }) {
  const extra = following ? "&following=1" : "";
  const cats = categories.map((c) => `<a class="chip" href="/categories/${e(c.id)}?q=${encodeURIComponent(q)}${extra}">${e(c.name)}</a>`).join("");
  const empty = following ? `Nothing called “${q}” from the people you follow.` : `Nothing called “${q}” yet.`;
  return `<h1>Search</h1>
${searchBox(q, { member, following })}
${q ? `<p class="muted small">Narrow down by category, with filters: ${cats}</p>` : ""}
${q ? itemList(results, { empty }) : ""}`;
}

// The address of the category page with some parameters changed: `drop`
// removes one name=value pair (or every value of a name, without a value),
// `add` adds pairs. The same filters always give the same address, whatever
// order they were chosen in: pairs are sorted, and ones that change nothing
// (empty, repeated, the default sort) left out. Otherwise crawlers find every
// order of every set of filters (issue #62).
function withParams(base, params, { drop = [], add = [] } = {}) {
  const kept = [...params].filter(([k, v]) => !drop.some(([dk, dv]) => dk === k && (dv === undefined || dv === v)));
  const pairs = [...kept, ...add]
    .filter(([k, v]) => v !== "" && !(k === "sort" && v === DEFAULT_SORT))
    .map((pair) => new URLSearchParams([pair]).toString());
  const qs = [...new Set(pairs)].sort().join("&");
  return qs ? `${base}?${qs}` : base;
}

// Quick filters above the results: what's chosen (tap to remove), then a
// few more options to tap, taken from each filter in turn, up to eight in
// all. Everything else is in the Filters drawer.
function quickChips({ base, params, filters, chosen, q, member, following }) {
  const on = [];
  const off = []; // one list of options per filter
  const chip = (label, href, pressed) =>
    `<a class="chip${pressed ? " on" : ""}" href="${e(href)}"${pressed ? ' aria-pressed="true"' : ""}>${pressed ? icon("check", "icon tiny") : ""}${e(label)}${
      pressed ? `<span class="vh"> (remove)</span>` : ""
    }</a>`;
  if (member) {
    on.push(following ? chip("People I follow", withParams(base, params, { drop: [["following"]] }), true) : "");
    if (!following) off.push([chip("People I follow", withParams(base, params, { add: [["following", "1"]] }), false)]);
  }
  if (q) on.push(chip(`“${q}”`, withParams(base, params, { drop: [["q"]] }), true));
  for (const f of filters) {
    const key = `f:${f.attribute.id}`;
    const value = chosen[f.attribute.id];
    if (f.kind === "range") {
      if (value?.min !== undefined) on.push(chip(`${f.attribute.label} from ${value.min}`, withParams(base, params, { drop: [[`${key}:min`]] }), true));
      if (value?.max !== undefined) on.push(chip(`${f.attribute.label} to ${value.max}`, withParams(base, params, { drop: [[`${key}:max`]] }), true));
      continue;
    }
    const picked = new Set(value ?? []);
    const offered = [];
    off.push(offered);
    for (const o of f.options) {
      // Yes/no filters offer the yes, named after the attribute.
      const label = f.kind === "boolean" ? (o.value === "1" ? f.attribute.label : `Not ${f.attribute.label.toLowerCase()}`) : o.label;
      if (picked.has(o.value)) on.push(chip(label, withParams(base, params, { drop: [[key, o.value]] }), true));
      else if (f.kind !== "boolean" || o.value === "1") offered.push(chip(label, withParams(base, params, { add: [[key, o.value]] }), false));
    }
  }
  const chosenChips = on.filter(Boolean);
  const more = [];
  for (let i = 0; off.some((list) => i < list.length); i++) for (const list of off) if (i < list.length) more.push(list[i]);
  const chips = [...chosenChips, ...more.slice(0, Math.max(0, 8 - chosenChips.length))];
  return chips.length ? `<nav class="chips quick" aria-label="Quick filters">${chips.join("")}</nav>` : "";
}

// Every filter, in the drawer.
function filterControls(filters, chosen) {
  return filters
    .map((f) => {
      const id = f.attribute.id;
      const label = e(f.attribute.label);
      if (f.kind === "range") {
        const v = chosen[id] ?? {};
        return `<fieldset><legend>${label}</legend><div class="range">
  <label class="inline-label">From <input type="number" step="any" name="f:${e(id)}:min" value="${e(v.min ?? "")}"></label>
  <label class="inline-label">to <input type="number" step="any" name="f:${e(id)}:max" value="${e(v.max ?? "")}"></label></div></fieldset>`;
      }
      const picked = new Set(chosen[id] ?? []);
      const boxes = f.options
        .map((o) => `<label class="opt"><input type="checkbox" name="f:${e(id)}" value="${e(o.value)}"${picked.has(o.value) ? " checked" : ""}><span>${e(o.label)}</span></label>`)
        .join("");
      return `<fieldset><legend>${label}</legend><div class="opts">${boxes}</div></fieldset>`;
    })
    .join("");
}

// A category: other categories to switch to, the count, quick filter
// chips, a Filters drawer with everything, sort, and a grid of cards.
export function categoryPage({ category, categories = [], items, member, filters, chosen, q, sort, following = false, params = new URLSearchParams() }) {
  const base = `/categories/${category.id}`;
  const active = Object.keys(chosen).length + (q ? 1 : 0) + (following ? 1 : 0);
  const sorts = Object.entries(SORTS)
    .map(([k, label]) => `<option value="${k}"${k === sort ? " selected" : ""}>${label}</option>`)
    .join("");
  const switcher = categories.length > 1
    ? `<nav class="cat-switch" aria-label="Categories">${categories
        .map((c) => `<a href="/categories/${e(c.id)}"${c.id === category.id ? ' aria-current="page"' : ""}>${icon(categoryIcon(c), "icon tiny")}${e(c.name)}</a>`)
        .join("")}</nav>`
    : `<p class="muted small"><a href="/categories">Browse</a> ›</p>`;
  const empty = following ? "Nothing here from the people you follow. Try everyone." : active ? "Nothing matches. Try fewer filters." : "Nothing here yet.";
  const results = items.length
    ? `<div class="grid">${items.map((i) => card(i, { note: i.top_note, showCategory: false })).join("")}</div>`
    : `<p class="muted empty">${e(empty)}</p>`;
  return `<header class="browse-head">
${switcher}
<div class="browse-title"><h1>${e(category.name)}</h1>
${member ? `<a class="button accent" href="/items/new/${e(category.id)}">${icon("plus", "icon tiny")}Add ${e(withArticle(category.name.toLowerCase()))}</a>` : ""}</div>
${category.description ? `<p class="muted">${e(category.description)}</p>` : ""}
</header>
<div class="filter-bar">
  <button type="button" class="secondary filters-btn" popovertarget="filters">${icon("filter", "icon tiny")}Filters${active ? ` <span class="count">${active}</span>` : ""}</button>
  ${quickChips({ base, params, filters, chosen, q, member, following })}
</div>
<div class="results-head">
  <p class="muted small" role="status">${items.length} ${items.length === 1 ? "result" : "results"}</p>
  ${active ? `<a class="small" href="${base}">Clear all</a>` : ""}
  <label class="sort"><span class="vh">Sort by</span><select name="sort" form="filter-form" data-autosubmit aria-label="Sort by">${sorts}</select></label>
  <noscript><button form="filter-form" class="secondary">Sort</button></noscript>
</div>
${results}
<div id="filters" popover class="drawer">
  <div class="drawer-head"><h2>Filters</h2><button type="button" class="drawer-close" popovertarget="filters" popovertargetaction="hide" aria-label="Close">${icon("close")}</button></div>
  <form id="filter-form" method="get" action="${base}" class="filter-form">
    <fieldset><legend>Name</legend><input type="search" name="q" value="${e(q)}" placeholder="Search by name" aria-label="Search by name" maxlength="100"></fieldset>
    ${member ? `<fieldset><legend>Recommended by</legend>${followingBox(member, following)}</fieldset>` : ""}
    ${filterControls(filters, chosen)}
    <div class="drawer-actions"><a class="button secondary" href="${base}">Clear all</a><button class="accent">Show results</button></div>
  </form>
</div>`;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// One ranked item: picks (and who), then that year's recommendations.
function rankedRow(i, year) {
  const parts = [];
  if (i.pick_count) parts.push(`Picked by ${e(i.pickers)}`);
  if (i.year_count) parts.push(`${plural(i.year_count, "recommendation", "recommendations")} in ${year}`);
  return `<li><a href="/items/${e(i.id)}">${e(i.name)}</a>
  <span class="muted small">${parts.join(" · ")}</span></li>`;
}

// Up or Down on "My top 5": a form, so it works without the script; the
// script moves the row at once and saves the order instead.
function moveButton(p, direction, disabled) {
  const label = `Move ${p.name} ${direction}`;
  return `<form method="post" action="/my-top-5/move" class="inline"><input type="hidden" name="item" value="${e(p.id)}"><input type="hidden" name="direction" value="${direction}"><button class="move" data-move="${direction}" aria-label="${e(label)}" title="Move ${direction}"${disabled ? " disabled" : ""}>${direction === "up" ? "↑" : "↓"}</button></form>`;
}

// A member's top 5 for the year, grouped by section. With `edit`, each has
// a Remove button and a list to add from (the "My top 5" page); without,
// it's a summary with a link there.
function topFive({ year, sections, mine, edit = false, options = {} }) {
  const limit = 5;
  return sections
    .filter((s) => s.category)
    .map((s) => {
      const items = mine.filter((p) => p.category_id === s.category.id);
      const rows = items
        .map((p, n) =>
          edit
            ? `<li data-id="${e(p.id)}"><span class="drag-handle" aria-hidden="true" hidden>⠿</span><a href="/items/${e(p.id)}">${e(p.name)}</a>
  <span class="pick-actions">${moveButton(p, "up", n === 0)}${moveButton(p, "down", n === items.length - 1)}<form method="post" action="/items/${e(p.id)}/unpick" class="inline"><input type="hidden" name="back" value="mine"><button class="link">Remove</button></form></span></li>`
            : `<li><a href="/items/${e(p.id)}">${e(p.name)}</a></li>`,
        )
        .join("");
      const choices = options[s.category.id] ?? [];
      const add =
        edit && items.length < limit
          ? choices.length
            ? `<form method="post" action="/my-top-5" class="row-form add-pick">
  <select name="item" aria-label="Add to your ${e(s.title.toLowerCase())}" required><option value="">Choose from the site…</option>${choices.map((c) => `<option value="${e(c.id)}">${e(c.name)}</option>`).join("")}</select>
  <button>Add</button></form>`
            : ""
          : "";
      const empty = edit ? "" : '<p class="muted small">None yet.</p>';
      return `<h3>${e(s.title)} <span class="muted small">${items.length} of ${limit}</span></h3>
${rows ? `<ol class="list picks"${edit ? ` data-reorder="${e(s.category.id)}" aria-label="Your ${e(s.title.toLowerCase())}, in order"` : ""}>${rows}</ol>` : empty}
${add}${edit ? `<p class="muted small">Not on the site? <a href="/items/new/${e(s.category.id)}">Add it to ${e(s.category.name)}</a>, then pick it.</p>` : ""}`;
    })
    .join("\n");
}

// "My top 5 of <year>": where a member enters their picks.
export function myTopPage({ year, sections, mine, options, error = null }) {
  const groups = topFive({ year, sections, mine, edit: true, options });
  return `<p class="muted small"><a href="/best/${year}">Best of ${year}</a> ›</p>
<h1>My top 5 of ${year}</h1>
<p class="muted">Choose up to 5 of each from things on the site, then drag them (or use ↑ and ↓) into your order, your number one first. Your top 5 shows on your public page, and every member's picks make up the <a href="/best/${year}">Best of ${year}</a>. You can also pick from an item's own page.</p>
${error ? `<p class="notice error">${e(error)}</p>` : ""}
${groups || '<p class="muted">There are no Best of categories yet.</p>'}`;
}

// A member's top 5 on their public page (nothing if they have none).
export function memberTopFive({ year, sections, picks }) {
  if (!picks.length) return "";
  return `<section class="member-top"><h2>Top 5 of ${year}</h2>
${topFive({ year, sections: sections.filter((s) => s.category && picks.some((p) => p.category_id === s.category.id)), mine: picks })}</section>`;
}

// "Best of <year>": each section a numbered top 5 of members' picks, and,
// for a member in the current year, their own picks to edit.
export function bestOfPage({ year, sections, mine = null }) {
  const body = sections
    .map((s) => {
      let content;
      if (!s.category) {
        content = `<p class="muted">There's no ${e(s.noun)} category yet, so nothing to rank.</p>`;
      } else if (!s.items.length) {
        content = `<p class="muted">Nobody has picked or recommended any ${e(s.title.toLowerCase())} in ${year} yet.</p>`;
      } else {
        content = `<ol class="ranked">${s.items.map((i) => rankedRow(i, year)).join("")}</ol>`;
      }
      const more = s.category && s.items.length ? `<p class="small"><a href="/categories/${e(s.category.id)}">See all in ${e(s.category.name)}</a></p>` : "";
      return `<section><h2>${e(s.title)}</h2>${content}${more}</section>`;
    })
    .join("\n");
  return `<h1>Best of ${year}</h1>
<p class="muted">Members each pick up to 5 TV shows, books, films and albums. The most picked come first, then the most recommended during ${year}.</p>
${mine ? `<section class="your-picks"><h2>Your top 5</h2>
${mine.length ? topFive({ year, sections, mine }) : '<p class="muted">You haven\'t picked anything yet.</p>'}
<p><a class="button" href="/my-top-5">${mine.length ? "Edit your top 5" : "Choose your top 5"}</a></p></section>` : ""}
${body}`;
}
