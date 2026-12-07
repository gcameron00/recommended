// The members' home page, search results, and category pages with filters.

import { escape as e } from "./lib/http.js";
import { SORTS } from "./browse.js";
import { icon, categoryIcon } from "./icons.js";
import { when } from "./lib/dates.js";
import { avatar, card, faces, hue, itemRow, picture, shelf } from "./views-cards.js";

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
  ${picture(item, { cls: "feature-pic" })}
  <span class="feature-text"><span class="badge">${icon("spark", "icon tiny")} Trending</span>
  <strong>${e(item.name)}</strong>${sub ? `<span class="feature-sub">${sub}</span>` : ""}
  ${item.top_note ? `<span class="feature-note">“${e(item.top_note)}”</span>` : ""}
  ${faces(item)}</span></a>`;
}

// Category tiles, with how many things each has.
function tiles(categories, following) {
  return `<section class="shelf"><div class="shelf-head"><h2>Browse by category</h2></div>
<nav class="tiles" aria-label="Categories">${categories
    .map(
      (c) => `<a class="tile ${hue(c.id)}" href="/categories/${e(c.id)}${following ? "?following=1" : ""}">${icon(categoryIcon(c), "tile-icon")}
  <strong>${e(c.name)}</strong><span class="muted small">${c.item_count} ${c.item_count === 1 ? "thing" : "things"}</span></a>`,
    )
    .join("")}</nav></section>`;
}

export function homePage({ member, trending, recommended, newest, categories, feed = [], followsAnyone = false, following = false, town = null, around = [] }) {
  const year = new Date().getUTCFullYear();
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
<a class="promo" href="/best/${year}">${icon("trophy")}<span><strong>Best of ${year}</strong><span class="muted">The year's top TV shows, books, films and albums, picked by members</span></span>${icon("chevron", "icon tiny")}</a>`;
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
        .map((o) => `<label class="check"><input type="checkbox" name="f:${e(id)}" value="${e(o.value)}"${picked.has(o.value) ? " checked" : ""}> ${e(o.label)}</label>`)
        .join("");
      return `<fieldset><legend>${label}</legend><div class="checks">${boxes}</div></fieldset>`;
    })
    .join("");
}

export function categoryPage({ category, items, member, filters, chosen, q, sort, following = false }) {
  const active = Object.keys(chosen).length + (q ? 1 : 0) + (following ? 1 : 0);
  const sorts = Object.entries(SORTS)
    .map(([k, label]) => `<option value="${k}"${k === sort ? " selected" : ""}>${label}</option>`)
    .join("");
  return `<p class="muted small"><a href="/categories">Browse</a> ›</p>
<h1>${e(category.name)}</h1>
${category.description ? `<p class="muted">${e(category.description)}</p>` : ""}
${member ? `<p><a class="button" href="/items/new/${e(category.id)}">Add a ${e(category.name.toLowerCase())}</a></p>` : ""}
<form method="get" action="/categories/${e(category.id)}" class="filters">
  <div class="row-form">
    <input type="search" name="q" value="${e(q)}" placeholder="Search by name" aria-label="Search by name" maxlength="100">
    <select name="sort" aria-label="Sort by">${sorts}</select>
  </div>
  ${followingBox(member, following)}
  ${
    filters.length
      ? `<details${active ? " open" : ""}><summary>Filters${active ? ` (${active})` : ""}</summary>
  <div class="stack">${filterControls(filters, chosen)}</div></details>`
      : ""
  }
  <div class="row-buttons"><button>Show</button>${active ? ` <a href="/categories/${e(category.id)}">Clear</a>` : ""}</div>
</form>
<p class="muted small">${items.length} ${items.length === 1 ? "result" : "results"}</p>
${itemList(items, { showCategory: false, empty: following ? "Nothing here from the people you follow. Try everyone." : active ? "Nothing matches. Try fewer filters." : "Nothing here yet." })}`;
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
        .map(
          (p) => `<li><a href="/items/${e(p.id)}">${e(p.name)}</a>${
            edit
              ? ` <form method="post" action="/items/${e(p.id)}/unpick" class="inline"><input type="hidden" name="back" value="mine"><button class="link">Remove</button></form>`
              : ""
          }</li>`,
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
${rows ? `<ol class="list picks">${rows}</ol>` : empty}
${add}${edit ? `<p class="muted small">Not on the site? <a href="/items/new/${e(s.category.id)}">Add it to ${e(s.category.name)}</a>, then pick it.</p>` : ""}`;
    })
    .join("\n");
}

// "My top 5 of <year>": where a member enters their picks.
export function myTopPage({ year, sections, mine, options, error = null }) {
  const groups = topFive({ year, sections, mine, edit: true, options });
  return `<p class="muted small"><a href="/best/${year}">Best of ${year}</a> ›</p>
<h1>My top 5 of ${year}</h1>
<p class="muted">Choose up to 5 of each from things on the site. Your top 5 shows on your public page, and every member's picks make up the <a href="/best/${year}">Best of ${year}</a>. You can also pick from an item's own page.</p>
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
