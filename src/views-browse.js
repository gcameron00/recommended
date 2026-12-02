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

function searchBox(q = "") {
  return `<form method="get" action="/search" class="row-form" role="search">
  <input type="search" name="q" value="${e(q)}" placeholder="Search by name" aria-label="Search by name" maxlength="100">
  <button>Search</button>
</form>`;
}

export function homePage({ member, trending, recommended, newest, categories }) {
  const cats = categories.map((c) => `<a class="chip" href="/categories/${e(c.id)}">${e(c.name)}</a>`).join("");
  return `<h1>Hello, ${e(member.display_name)}</h1>
${searchBox()}
<nav class="chips" aria-label="Categories">${cats}</nav>
<section><h2>Trending</h2>
<p class="muted small">Most recommended in the last four weeks, newest counting most.</p>
${itemList(trending, { empty: "Nothing recommended in the last four weeks yet." })}</section>
<section><h2>Most recommended</h2>${itemList(recommended, { empty: "No recommendations yet." })}</section>
<section><h2>Recently added</h2>${itemList(newest, { empty: "Nothing added yet." })}</section>
<p><a class="button" href="/items/new">Add something you recommend</a></p>`;
}

export function searchPage({ q, results, categories }) {
  const cats = categories.map((c) => `<a class="chip" href="/categories/${e(c.id)}?q=${encodeURIComponent(q)}">${e(c.name)}</a>`).join("");
  return `<h1>Search</h1>
${searchBox(q)}
${q ? `<p class="muted small">Narrow down by category, with filters: ${cats}</p>` : ""}
${q ? itemList(results, { empty: `Nothing called “${q}” yet.` }) : ""}`;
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

export function categoryPage({ category, items, member, filters, chosen, q, sort }) {
  const active = Object.keys(chosen).length + (q ? 1 : 0);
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
  ${
    filters.length
      ? `<details${active ? " open" : ""}><summary>Filters${active ? ` (${active})` : ""}</summary>
  <div class="stack">${filterControls(filters, chosen)}</div></details>`
      : ""
  }
  <div class="row-buttons"><button>Show</button>${active ? ` <a href="/categories/${e(category.id)}">Clear</a>` : ""}</div>
</form>
<p class="muted small">${items.length} ${items.length === 1 ? "result" : "results"}</p>
${itemList(items, { showCategory: false, empty: active ? "Nothing matches. Try fewer filters." : "Nothing here yet." })}`;
}
