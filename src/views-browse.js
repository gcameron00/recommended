// The members' home page, search results, and category pages with filters.

import { escape as e } from "./lib/http.js";
import { SORTS } from "./browse.js";

const stars = (n) => (n ? `<span class="stars" title="${n} ${n === 1 ? "recommendation" : "recommendations"}">★ ${n}</span>` : "");

// A list of items: name, category (optional), town, ★ count.
export function itemList(items, { showCategory = true, empty = "Nothing here yet." } = {}) {
  if (!items.length) return `<p class="muted">${e(empty)}</p>`;
  const rows = items
    .map((i) => {
      const meta = [showCategory ? i.category_name : null, i.town].filter(Boolean).map(e).join(" · ");
      return `<li><a href="/items/${e(i.id)}">${e(i.name)}</a> ${stars(i.rec_count)}${meta ? ` <span class="muted small">${meta}</span>` : ""}</li>`;
    })
    .join("");
  return `<ul class="list">${rows}</ul>`;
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

// The latest recommendations from people the member follows.
function feedList(feed) {
  const rows = feed
    .map(
      (r) => `<li class="rec"><div>
  <a href="/members/${e(r.member_id)}"><strong>${e(r.display_name)}</strong></a> recommends
  <a href="/items/${e(r.item_id)}">${e(r.item_name)}</a>
  <span class="muted small">${e(r.category_name)} · <span class="nowrap">${e(r.created_at.slice(0, 10))}</span></span>
  ${r.note ? `<p class="note">${e(r.note)}</p>` : ""}</div></li>`,
    )
    .join("");
  return `<ul class="rec-list">${rows}</ul>`;
}

export function homePage({ member, trending, recommended, newest, categories, feed = [], followsAnyone = false, following = false }) {
  const cats = categories.map((c) => `<a class="chip" href="/categories/${e(c.id)}${following ? "?following=1" : ""}">${e(c.name)}</a>`).join("");
  const scope = (on, href, label) => (on ? `<strong aria-current="page">${label}</strong>` : `<a href="${href}">${label}</a>`);
  const toggle = `<p class="scope small">Showing recommendations from ${scope(!following, "/", "everyone")} · ${scope(following, "/?following=1", "only people I follow")}</p>`;
  const fromFollowed = followsAnyone
    ? feed.length
      ? feedList(feed)
      : '<p class="muted">The people you follow haven\'t recommended anything yet.</p>'
    : '<p class="muted">Follow members from their pages (start with someone whose recommendations you trust) and what they recommend shows up here.</p>';
  const none = following ? "Nothing from the people you follow yet." : null;
  return `<h1>Hello, ${e(member.display_name)}</h1>
${searchBox("", { member, following })}
<nav class="chips" aria-label="Categories">${cats}</nav>
<p class="small"><a href="/best/${new Date().getUTCFullYear()}">Best of ${new Date().getUTCFullYear()}</a>: the year's top TV shows, books, films and albums</p>
<section><h2>From people you follow</h2>${fromFollowed}
${followsAnyone ? '<p class="small"><a href="/following">People you follow</a></p>' : ""}</section>
${toggle}
<section><h2>Trending</h2>
<p class="muted small">Most recommended in the last four weeks, newest counting most.</p>
${itemList(trending, { empty: none ?? "Nothing recommended in the last four weeks yet." })}</section>
<section><h2>Most recommended</h2>${itemList(recommended, { empty: none ?? "No recommendations yet." })}</section>
<section><h2>Recently added</h2>${itemList(newest, { empty: none ?? "Nothing added yet." })}</section>
<p><a class="button" href="/items/new">Add something you recommend</a></p>`;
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

// A hand-picked list: each entry links out (in a new tab), with a short
// note such as where to watch it or who wrote it.
function picksSection(picks) {
  const rows = picks.items
    .map(
      (p) => `<li><a href="${e(p.url)}" target="_blank" rel="noopener noreferrer">${e(p.name)}</a>
  <span class="muted small">${e(p.where)} · ${e(p.link ?? picks.link)} ↗</span></li>`,
    )
    .join("");
  return `<section class="picks"><h2>${e(picks.title)}</h2><ol class="ranked">${rows}</ol></section>`;
}

// "Best of <year>": four sections, each a numbered top 5.
export function bestOfPage({ year, sections, picks = null }) {
  // The ranked sections, by name ("books, films and albums"), unless a
  // hand-picked list replaces one.
  const ranked = sections.filter((s) => !picks?.[s.title]?.replaces).map((s) => s.title.toLowerCase());
  const names = ranked.length > 1 ? `${ranked.slice(0, -1).join(", ")} and ${ranked.at(-1)}` : ranked[0];
  const intro = `The top 5 ${names}, by how many members recommended them during ${year}${picks ? ", plus Kris's own picks" : ""}.`;
  const body = sections
    .map((s) => {
      let content;
      if (!s.category) {
        content = `<p class="muted">There's no ${e(s.noun)} category yet, so nothing to rank.</p>`;
      } else if (!s.items.length) {
        content = `<p class="muted">Nothing recommended in ${year} yet.</p>`;
      } else {
        const rows = s.items
          .map(
            (i) => `<li><a href="/items/${e(i.id)}">${e(i.name)}</a>
  <span class="muted small">${i.year_count} ${i.year_count === 1 ? "recommendation" : "recommendations"} in ${year}</span></li>`,
          )
          .join("");
        content = `<ol class="ranked">${rows}</ol>`;
      }
      const more = s.category && s.items.length ? `<p class="small"><a href="/categories/${e(s.category.id)}">See all in ${e(s.category.name)}</a></p>` : "";
      const section = `<section><h2>${e(s.title)}</h2>${content}${more}</section>`;
      // Hand-picked lists go straight after the members' ranking, or
      // replace it.
      const pick = picks?.[s.title];
      if (!pick) return section;
      return pick.replaces ? picksSection(pick) : `${section}\n${picksSection(pick)}`;
    })
    .join("\n");
  return `<h1>Best of ${year}</h1>
<p class="muted">${intro}</p>
${body}`;
}
