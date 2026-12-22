// Pages for categories, attribute groups, pick-lists and items.

import { avatar as cardAvatar, card, hue, picture, shelf } from "./views-cards.js";
import { icon, categoryIcon } from "./icons.js";
import { categoryTiles, bestOfPromo } from "./views-browse.js";
import { when, shortDate } from "./lib/dates.js";
import { escape as e } from "./lib/http.js";
import { TYPES, fieldName, displayValue, formValue, locationPoint } from "./catalog.js";
import { adminNav } from "./views.js";
import { imageField, figure } from "./views-images.js";
import { imageUrl, smallUrl, canSee } from "./images.js";
import { NOTE_MAX } from "./recommendations.js";
import { COMMENT_MAX } from "./people.js";
import { fieldFor as suggestField } from "./suggestions.js";
import { withArticle } from "./lib/words.js";

const notice = (text, kind = "info") => (text ? `<p class="notice ${kind}">${e(text)}</p>` : "");
const checked = (on) => (on ? " checked" : "");
const typeOptions = (selected = "text") =>
  Object.entries(TYPES)
    .map(([v, label]) => `<option value="${v}"${v === selected ? " selected" : ""}>${label}</option>`)
    .join("");

function addAttributeForm(action) {
  return `<form method="post" action="${e(action)}" class="stack box">
  <h3>Add an attribute</h3>
  <label>Label <input name="label" maxlength="60" required></label>
  <label>Type <select name="type">${typeOptions()}</select></label>
  <label class="check"><input type="checkbox" name="multiple" value="1"> Pick-list: allow several values</label>
  <label><span class="label-text">Help text <span class="muted">(optional)</span></span><input name="help" maxlength="120"></label>
  <button>Add attribute</button>
</form>`;
}

function attributeRow(a, { showArchive = true } = {}) {
  const kind = `${TYPES[a.type]}${a.type === "choice" ? (a.multiple ? ", several" : ", one") : ""}${a.derived ? ", worked out by the site" : ""}`;
  const choices = a.type === "choice" ? ` <a href="/admin/attributes/${e(a.id)}/choices">Values</a>` : "";
  const archive =
    showArchive && !a.archived_at
      ? `<form method="post" action="/admin/attributes/${e(a.id)}/archive" class="inline"><button class="link">Hide</button></form>`
      : a.archived_at
        ? '<span class="muted">hidden</span>'
        : "";
  return `<tr${a.archived_at ? ' class="archived"' : ""}><td>${e(a.label)}</td><td class="muted small">${e(kind)}</td><td>${choices} ${archive}</td></tr>`;
}

// ---- Admin -----------------------------------------------------------------

export function adminCatalogPage({ categories, groups, error }) {
  const catRows = categories
    .map(
      (c) =>
        `<tr${c.archived_at ? ' class="archived"' : ""}><td><a href="/admin/categories/${e(c.id)}">${e(c.name)}</a></td><td class="muted small">${e(c.group_names ?? "—")}</td><td>${c.item_count}</td></tr>`,
    )
    .join("");
  const groupRows = groups
    .map(
      (g) =>
        `<tr><td><a href="/admin/groups/${e(g.id)}">${e(g.name)}</a></td><td>${g.attribute_count}</td><td class="muted small">${e(g.used_by ?? "—")}</td></tr>`,
    )
    .join("");
  return `<h1>Admin</h1>${adminNav("/admin/categories")}
${notice(error, "error")}
<h2>Categories</h2>
<div class="table-wrap"><table><thead><tr><th>Category</th><th>Groups</th><th>Items</th></tr></thead><tbody>${catRows}</tbody></table></div>
<form method="post" action="/admin/categories" class="row-form">
  <input name="name" maxlength="60" placeholder="New category, e.g. Bar" aria-label="New category name" required>
  <button>Add category</button>
</form>
<h2>Attribute groups</h2>
<p class="muted">Reusable bundles of attributes. A category is made of groups plus attributes of its own.</p>
<div class="table-wrap"><table><thead><tr><th>Group</th><th>Attributes</th><th>Used by</th></tr></thead><tbody>${groupRows}</tbody></table></div>
<form method="post" action="/admin/groups" class="row-form">
  <input name="name" maxlength="60" placeholder="New group, e.g. Event" aria-label="New group name" required>
  <button>Add group</button>
</form>`;
}

export function adminCategoryPage({ category, groups, ownAttributes, saved, error }) {
  const inCategory = new Set(category.groups.map((g) => g.id));
  // The category's groups first, in their order (saving keeps the order the
  // boxes appear in), then the others.
  const ordered = [...category.groups, ...groups.filter((g) => !inCategory.has(g.id))];
  const groupChecks = ordered
    .map(
      (g) =>
        `<label class="check"><input type="checkbox" name="group" value="${e(g.id)}"${checked(inCategory.has(g.id))}> ${e(g.name)}</label>`,
    )
    .join("");
  const settingRows = category.attributes
    .map(
      (a) => `<tr><td>${e(a.label)}<br><span class="muted small">${e(a.group_name ?? "Own attribute")}</span></td>
      <td><input type="checkbox" name="required" value="${e(a.id)}" aria-label="${e(a.label)} required"${checked(a.required)}${a.derived ? " disabled" : ""}></td>
      <td><input type="checkbox" name="searchable" value="${e(a.id)}" aria-label="${e(a.label)} searchable"${checked(a.searchable)}></td></tr>`,
    )
    .join("");
  return `<h1>${e(category.name)}</h1>${adminNav("/admin/categories")}
${saved ? notice("Saved.") : ""}${notice(error, "error")}
<form method="post" action="/admin/categories/${e(category.id)}" class="stack">
  <label>Name <input name="name" value="${e(category.name)}" maxlength="60" required></label>
  <label><span class="label-text">Description <span class="muted">(optional)</span></span><input name="description" value="${e(category.description)}" maxlength="200"></label>
  <fieldset><legend>Made of these groups</legend>${groupChecks || '<p class="muted">No groups yet.</p>'}</fieldset>
  <h2>Attributes</h2>
  <p class="muted">Group attributes first, then this category's own. Required and searchable apply to this category only. Changes to the groups above show here after saving.</p>
  <div class="table-wrap"><table><thead><tr><th>Attribute</th><th>Required</th><th>Searchable</th></tr></thead><tbody>${settingRows}</tbody></table></div>
  <button>Save</button>
</form>
<h2>Own attributes</h2>
${ownAttributes.length ? `<div class="table-wrap"><table><tbody>${ownAttributes.map((a) => attributeRow(a)).join("")}</tbody></table></div>` : '<p class="muted">None yet.</p>'}
${addAttributeForm(`/admin/categories/${category.id}/attributes`)}
<p><a href="/admin/categories">← All categories</a> · <a href="/categories/${e(category.id)}">View items</a></p>`;
}

export function adminGroupPage({ group, saved, error }) {
  const used = group.categories.map((c) => `<a href="/admin/categories/${e(c.id)}">${e(c.name)}</a>`).join(", ");
  return `<h1>${e(group.name)} <span class="muted small">group</span></h1>${adminNav("/admin/categories")}
${saved ? notice("Saved.") : ""}${notice(error, "error")}
<p>Used by: ${used || '<span class="muted">no categories yet</span>'}. Changes here reach every category that uses this group.</p>
<form method="post" action="/admin/groups/${e(group.id)}" class="stack">
  <label>Name <input name="name" value="${e(group.name)}" maxlength="60" required></label>
  <label><span class="label-text">Description <span class="muted">(optional)</span></span><input name="description" value="${e(group.description)}" maxlength="200"></label>
  <button>Save</button>
</form>
<h2>Attributes</h2>
${group.attributes.length ? `<div class="table-wrap"><table><tbody>${group.attributes.map((a) => attributeRow(a, { showArchive: !a.derived })).join("")}</tbody></table></div>` : '<p class="muted">None yet.</p>'}
${addAttributeForm(`/admin/groups/${group.id}/attributes`)}
<p><a href="/admin/categories">← Categories and groups</a></p>`;
}

export function adminChoicesPage({ attribute, owner, choices, error }) {
  const rows = choices
    .map((c) => {
      const action = c.archived_at
        ? `<form method="post" action="/admin/choices/${e(c.id)}/restore" class="inline"><button class="link">Restore</button></form>`
        : `<form method="post" action="/admin/choices/${e(c.id)}/archive" class="inline"><button class="link">Hide</button></form>`;
      return `<tr${c.archived_at ? ' class="archived"' : ""}><td>${e(c.label)}</td><td>${c.archived_at ? '<span class="muted">hidden</span>' : ""}</td><td>${action}</td></tr>`;
    })
    .join("");
  return `<h1>${e(attribute.label)} <span class="muted small">values</span></h1>${adminNav("/admin/categories")}
${notice(error, "error")}
<p>Pick-list for ${e(owner.label)}. Hidden values stay on items that already use them, but can't be picked again.</p>
<div class="table-wrap"><table><tbody>${rows || '<tr><td class="muted">No values yet.</td></tr>'}</tbody></table></div>
<form method="post" action="/admin/attributes/${e(attribute.id)}/choices" class="row-form">
  <input name="label" maxlength="60" placeholder="New value" aria-label="New value" required>
  <button>Add value</button>
</form>
<p><a href="${e(owner.href)}">← ${e(owner.label)}</a></p>`;
}

// ---- Browsing and items ----------------------------------------------------

// Browse: search everything, then a tile for each category, and Best of.
export function categoriesPage({ categories, member }) {
  return `<div class="browse-title"><h1>Browse</h1>${member ? `<a class="button accent" href="/items/new">Add something</a>` : ""}</div>
<form method="get" action="/search" class="home-search" role="search">
  <label class="vh" for="browse-q">Search</label>${icon("search")}
  <input id="browse-q" type="search" name="q" placeholder="Search everything" maxlength="100">
  <button>Search</button>
</form>
${categoryTiles(categories, { describe: true })}
${bestOfPromo()}`;
}

export function categoryItemsPage({ category, items, member }) {
  const list = items
    .map((i) => `<li><a href="/items/${e(i.id)}">${e(i.name)}</a> ${stars(i.rec_count)}</li>`)
    .join("");
  return `<p class="muted small"><a href="/categories">Browse</a> ›</p>
<h1>${e(category.name)}</h1>
${category.description ? `<p class="muted">${e(category.description)}</p>` : ""}
${member ? `<p><a class="button" href="/items/new/${e(category.id)}">Add ${e(withArticle(category.name.toLowerCase()))}</a></p>` : ""}
${list ? `<ul class="list">${list}</ul>` : '<p class="muted">Nothing here yet.</p>'}`;
}

// "Fill in from a link": a member pastes a link and gets the add form filled
// in from the page. On a category's form it keeps that category.
function scanForm({ category = null, url = "", error = null, compact = false }) {
  return `<form method="post" action="/items/scan" class="scan-form${compact ? " compact" : " hero"}">
  ${category ? `<input type="hidden" name="category" value="${e(category.id)}">` : ""}
  <label for="scan-url"><span class="label-text">${compact ? "Have a link? Fill this in from it" : "Paste a link"}</span>
    <span class="muted small">A web page about it: its website, Google Maps, IMDb or a streaming service. You check everything before it's added.</span></label>
  <div class="row-form">
    <input id="scan-url" type="url" name="url" value="${e(url)}" maxlength="500" placeholder="https://" required>
    <button class="${compact ? "secondary" : "accent"}">Fill in</button>
  </div>
  ${error ? `<p class="field-error">${e(error)}</p>` : ""}
</form>`;
}

// Where adding something is up to: 1 link, 2 check the details,
// 3 recommend it.
export function addSteps(current) {
  const names = ["Link", "Check the details", "Recommend"];
  return `<ol class="steps" aria-label="Steps">${names
    .map((n, i) => `<li${i + 1 === current ? ' aria-current="step"' : i + 1 < current ? ' class="done"' : ""}><span>${i + 1}</span>${n}</li>`)
    .join("")}</ol>`;
}

export function chooseCategoryPage({ categories, scanned = null, scanError = null, scanUrl = "" }) {
  if (scanned) {
    // The link was read but didn't say what kind of thing it is: each
    // choice scans it again for that category.
    const buttons = categories
      .map(
        (c) => `<li><form method="post" action="/items/scan"><input type="hidden" name="url" value="${e(scanned.url)}">
  <input type="hidden" name="category" value="${e(c.id)}"><button class="tile ${hue(c.id)}">${icon(categoryIcon(c), "tile-icon")}<strong>${e(c.name)}</strong></button></form></li>`,
      )
      .join("");
    return `<div class="add-head"><h1>Add something</h1>${addSteps(1)}</div>
${scanned.problem ? notice(`We couldn't read that page: ${scanned.problem} You can still fill in the details yourself.`) : ""}
${scanned.why ? notice(scanned.why) : ""}
<p>${scanned.name ? `Found <strong>${e(scanned.name)}</strong>. ` : ""}What kind of thing is it?</p>
<ul class="choose-scan">${buttons}</ul>
<p class="muted small"><a href="/items/new">Start again</a></p>`;
  }
  return `<div class="add-head"><h1>Add something</h1>${addSteps(1)}</div>
${scanForm({ url: scanUrl, error: scanError })}
<h2 class="add-or">Or fill it in yourself. What kind of thing is it?</h2>
${categoryTiles(categories, { href: (c) => `/items/new/${c.id}`, counts: false })}`;
}

// Above a form filled in from a link: what was filled in, and a reminder to
// check it.
function scannedNotice(scanned) {
  if (!scanned) return "";
  const source = scanned.via
    ? `${e(scanned.host)}, with details from ${scanned.viaUrl ? `<a href="${e(scanned.viaUrl)}" rel="noopener">${e(scanned.via)}</a>` : e(scanned.via)}`
    : e(scanned.host);
  const what = scanned.filled.length ? `Filled in from ${source}: ${scanned.filled.map(e).join(", ")}.` : `Nothing could be filled in from ${source}.`;
  return `<div class="notice scan-notice">
  <p>${scanned.problem ? `We couldn't read that page: ${e(scanned.problem)} ` : ""}${what}</p>
  ${scanned.why ? `<p>${e(scanned.why)}</p>` : ""}
  ${scanned.imageNote ? `<p>${e(scanned.imageNote)}</p>` : ""}
  ${scanned.aiFilled?.length ? `<p>AI read these from the page's text, so check them especially: ${scanned.aiFilled.map(e).join(", ")}.</p>` : ""}
  <p><strong>Check everything before adding it</strong>${scanned.guessed ? ", including that it's the right kind of thing" : ""}. Pages are often out of date or wrong.</p>
</div>`;
}

// Added to <head> on pages with a map. The map script is deferred and
// does nothing on pages without map elements.
export const MAP_HEAD = `<link rel="stylesheet" href="/assets/vendor/leaflet-1.9.4/leaflet.css">
<script defer src="/assets/vendor/leaflet-1.9.4/leaflet.js"></script>
<script defer src="/assets/js/map.js"></script>`;

// The location field: the address, plus (with JavaScript) a "Find on map"
// button, a list of matches and a map with a draggable pin. The point goes in
// hidden lat/lon fields. Without JavaScript the address alone is sent, and
// the site looks it up when the item is saved.
function locationField(attribute, value, point, error) {
  const name = fieldName(attribute);
  const id = `f-${attribute.id.replace(/[^a-z0-9-]/gi, "-")}`;
  const req = attribute.required ? " required" : "";
  return `<div class="location-field" data-location>
  <label for="${id}"><span class="label-text">${e(attribute.label)}${attribute.required ? "" : ' <span class="muted">(optional)</span>'}</span>
    <span class="muted small">The address. Use "Find on map" to check it and place the pin.</span>
    <input id="${id}" name="${e(name)}" value="${e(value)}" maxlength="300" autocomplete="street-address"${req} data-address>
    ${error ? `<span class="field-error">${e(error)}</span>` : ""}</label>
  <input type="hidden" name="${e(name)}:lat" value="${e(point?.lat ?? "")}" data-lat>
  <input type="hidden" name="${e(name)}:lon" value="${e(point?.lon ?? "")}" data-lon>
  <button type="button" class="secondary" data-find hidden>Find on map</button>
  <p class="muted small" data-status role="status"></p>
  <ul class="place-results" data-results hidden></ul>
  <div class="map" data-map hidden></div>
  <p class="muted small" data-pin-help hidden>Drag the pin to the exact spot if it's not quite right.</p>
</div>`;
}

// `extra` is added to a plain input's attributes.
function field(attribute, value, error, choices = [], extra = "") {
  const name = fieldName(attribute);
  const id = `f-${attribute.id.replace(/[^a-z0-9-]/gi, "-")}`;
  const req = attribute.required ? " required" : "";
  const label = `<span class="label-text">${e(attribute.label)}${attribute.required ? "" : ' <span class="muted">(optional)</span>'}</span>`;
  const help = attribute.help ? `<span class="muted small">${e(attribute.help)}</span>` : "";
  const err = error ? `<span class="field-error">${e(error)}</span>` : "";
  const v = value ?? "";

  if (attribute.type === "choice" && attribute.multiple) {
    const picked = new Set(v || []);
    const boxes = choices
      .map((c) => `<label class="check"><input type="checkbox" name="${e(name)}" value="${e(c.id)}"${checked(picked.has(c.id))}> ${e(c.label)}</label>`)
      .join("");
    return `<fieldset><legend>${label}</legend>${help}<div class="checks">${boxes}</div>${err}</fieldset>`;
  }
  let input;
  switch (attribute.type) {
    case "long_text":
      input = `<textarea id="${id}" name="${e(name)}" rows="3" maxlength="2000"${req}>${e(v)}</textarea>`;
      break;
    case "boolean":
      input = `<select id="${id}" name="${e(name)}"${req}><option value="">—</option><option value="1"${v === "1" ? " selected" : ""}>Yes</option><option value="0"${v === "0" ? " selected" : ""}>No</option></select>`;
      break;
    case "choice":
      input = `<select id="${id}" name="${e(name)}"${req}><option value="">—</option>${choices
        .map((c) => `<option value="${e(c.id)}"${v === c.id ? " selected" : ""}>${e(c.label)}</option>`)
        .join("")}</select>`;
      break;
    default: {
      const types = { number: "number", date: "date", datetime: "datetime-local", duration: "number", link: "url" };
      const size =
        attribute.type === "number" ? ' step="any"' : attribute.type === "duration" ? ' min="0" step="1"' : ' maxlength="300"';
      input = `<input id="${id}" type="${types[attribute.type] ?? "text"}" name="${e(name)}" value="${e(v)}"${size}${req}${attribute.type === "location" ? ' autocomplete="street-address"' : ""}${extra}>`;
    }
  }
  return `<label for="${id}">${label}${help}${input}${err}</label>`;
}

export function itemFormPage({ category, item = null, data = null, errors = {}, image = null, viewer = null, scanned = null }) {
  const valueOf = (a) => (data ? (a.type === "choice" && a.multiple ? data.getAll(fieldName(a)) : data.get(fieldName(a))) : formValue(a, item?.values?.[a.id]));
  const pointOf = (a) =>
    data ? { lat: data.get(`${fieldName(a)}:lat`) ?? "", lon: data.get(`${fieldName(a)}:lon`) ?? "" } : locationPoint(item?.values?.[a.id]);
  const fields = category.attributes
    .filter((a) => !a.derived)
    .map((a) =>
      a.type === "location"
        ? locationField(a, valueOf(a), pointOf(a), errors[fieldName(a)])
        : field(a, valueOf(a), errors[fieldName(a)], category.choices[a.id], !item && a.type === "text" && /\.(?:author|artist)$/.test(a.id) ? " data-similar-author" : "") +
          (a.type === "choice" ? suggestInput(a, data) : ""),
    )
    .join("");
  const name = data ? data.get("name") : (item?.name ?? "");
  const url = data ? data.get("url") : (item?.url ?? "");
  const action = item ? `/items/${item.id}/edit` : `/items/new/${category.id}`;
  const note = data?.get("note") ?? "";
  const preview = item
    ? ""
    : `<aside class="add-preview" aria-label="Preview">
  <p class="muted small">How it will look</p>
  <div class="card preview" data-preview>
    ${image && canSee(image, viewer) ? `<span class="card-pic"><img src="${e(imageUrl(image))}" alt="" data-preview-img></span>` : `<span class="card-pic art ${hue(category.id)}" data-preview-art>${icon(categoryIcon(category), "art-icon")}</span>`}
    <span class="card-body"><strong data-preview-name>${e(name || `Your ${category.name.toLowerCase()}`)}</strong><span class="card-sub">${e(category.name)}</span>
    <span class="card-note" data-preview-note${note ? "" : " hidden"}>“${e(note)}”</span>
    <span class="who">${cardAvatar({ id: viewer?.id, display_name: viewer?.display_name ?? "You" }, "xs")}<span class="who-text">You</span></span></span>
  </div></aside>`;
  return `<p class="muted small"><a href="/categories/${e(category.id)}">${e(category.name)}</a> ›</p>
<div class="add-head"><h1>${item ? `Edit ${e(item.name)}` : `Add ${e(withArticle(category.name.toLowerCase()))}`}</h1>${item ? "" : addSteps(2)}</div>
${item || scanned ? "" : scanForm({ category, compact: true, error: errors.scan })}
${scannedNotice(scanned)}
${Object.keys(errors).some((k) => k !== "scan") ? notice("Some details need fixing: see below.", "error") : ""}
<div class="${item ? "" : "add-layout"}">
<form method="post" action="${e(action)}" class="stack" enctype="multipart/form-data"${item ? "" : " data-add-form"}>
  ${item ? "" : '<h2 class="form-step">Check the details</h2>'}
  <label for="f-name">Name<input id="f-name" name="name" value="${e(name)}" maxlength="120" required${item ? "" : " data-similar-name"}>${errors.name ? `<span class="field-error">${e(errors.name)}</span>` : ""}</label>
  ${item ? "" : `<div class="similar-hint" data-similar data-category="${e(category.id)}" role="status" hidden></div>`}
  <label for="f-url"><span class="label-text">Link <span class="muted">(optional)</span></span><span class="muted small">The best page about it</span><input id="f-url" type="url" name="url" value="${e(url)}" maxlength="500">${errors.url ? `<span class="field-error">${e(errors.url)}</span>` : ""}</label>
  ${fields}
  ${
    item
      ? imageField({ current: image, viewer, alt: item.name, error: errors.image })
      : (image ? `<input type="hidden" name="uploaded_image" value="${e(image.id)}">` : "") +
        imageField({ current: image, viewer, alt: name ?? "", error: errors.image, removeName: "drop_uploaded_image", removeLabel: "Don't use this image" })
  }
  ${
    item
      ? ""
      : `<h2 class="form-step">Recommend it</h2>
    <label for="f-note"><span class="label-text">Why do you recommend it? <span class="muted">(optional)</span></span>
    <span class="muted small">Adding it counts as your recommendation. Other members see your note.</span>
    <textarea id="f-note" name="note" rows="3" maxlength="${NOTE_MAX}" data-note>${e(note)}</textarea>
    ${errors.note ? `<span class="field-error">${e(errors.note)}</span>` : ""}</label>`
  }
  ${errors.limit ? `<p class="notice error">${e(errors.limit)}</p>` : ""}
  <button${item ? "" : ' class="accent add-submit"'}>${item ? "Save" : `${icon("star", "icon tiny")}Add and recommend`}</button>
</form>
${preview}
</div>
${item ? "" : '<script defer src="/assets/js/similar.js"></script><script defer src="/assets/js/add-preview.js"></script>'}`;
}

export function itemPage({
  suggested = false, item, category, canEdit, image = null, viewer = null, recommendations = [], photos = {}, recError = null,
  comments = [], commentError = null, commentDraft = "", saved = false, followedIds = new Set(), bestPick = null, more = [],
}) {
  const town = category.attributes.find((a) => a.derived && a.id.endsWith(".town"));
  const townName = town ? item.values[town.id] : null;
  const rows = category.attributes
    .map((a) => {
      const shown = displayValue(a, item.values[a.id], category.allChoices[a.id]);
      if (shown == null) return "";
      const value = typeof shown === "object" ? `<a href="${e(shown.href)}" rel="nofollow noopener">${e(shown.text)}</a>` : e(shown);
      return `<div><dt>${e(a.label)}</dt><dd>${value}</dd></div>`;
    })
    .join("");
  const maps = category.attributes
    .filter((a) => a.type === "location")
    .map((a) => {
      const point = locationPoint(item.values[a.id]);
      if (!point) return "";
      const osm = `https://www.openstreetmap.org/?mlat=${point.lat}&mlon=${point.lon}#map=17/${point.lat}/${point.lon}`;
      const directions = `https://www.google.com/maps/dir/?api=1&destination=${point.lat},${point.lon}`;
      const address = item.values[a.id] ? displayValue(a, item.values[a.id]) : null;
      return `<div class="map-card">
  <div class="map" data-map data-lat="${e(point.lat)}" data-lon="${e(point.lon)}" role="img" aria-label="Map showing ${e(item.name)}"></div>
  <div class="map-text">${address && typeof address === "string" ? `<p><strong>${e(address)}</strong></p>` : ""}
  <p class="map-links"><a class="button accent" href="${e(directions)}" rel="noopener">${icon("pin", "icon tiny")}Directions</a>
  <a class="small" href="${e(osm)}" rel="noopener">Open in OpenStreetMap</a></p></div>
</div>`;
    })
    .join("");
  const link = item.url
    ? `<p class="item-link"><a href="${e(item.url)}" rel="nofollow noopener">${e(item.url.replace(/^https?:\/\//, "").replace(/\/$/, ""))}</a></p>`
    : "";
  const media = figure(image, viewer, { alt: item.name }) || picture({ id: item.id, category_id: category.id }, { cls: "item-art" });
  const more_ = more.length
    ? shelf({
        title: `More in ${category.name}`,
        cards: more.map((i) => card(i, { showCategory: false })),
        more: { href: `/categories/${category.id}`, label: "See all" },
      })
    : "";
  return `<article class="item-page">
<div class="item-top">
  <div class="item-media">${media}</div>
  <div class="item-panel">
    <p class="crumbs"><a href="/categories/${e(category.id)}">${icon(categoryIcon(category), "icon tiny")}${e(category.name)}</a>${townName ? ` · ${e(townName)}` : ""}</p>
    <h1>${e(item.name)}</h1>
    ${suggested ? '<p class="notice">Thanks: your suggested value has gone to an administrator. Once approved, it\'s added here.</p>' : ""}
    ${whoRecommends({ recommendations, photos, viewer, followedIds })}
    ${itemActions({ item, canEdit, viewer, saved, bestPick, recommended: !!viewer && recommendations.some((r) => r.member_id === viewer.id) })}
    ${link}
    ${rows ? `<dl class="facts">${rows}</dl>` : ""}
  </div>
</div>
<div class="item-cols">
  <div class="item-main">
    ${recommendationsSection({ item, recommendations, photos, viewer, recError, followedIds })}
    ${commentsSection({ item, comments, photos, viewer, commentError, commentDraft })}
  </div>
  <aside class="item-side">
    ${maps}
    <p class="muted small">Added by ${item.created_by_deleted ? "a former member" : `<a href="/members/${e(item.created_by)}">${e(item.created_by_name)}</a>`} ${when(item.created_at)}</p>
  </aside>
</div>
${more_}
</article>`;
}

// Faces of the people who recommend it, and how many, naming people the
// viewer follows.
function whoRecommends({ recommendations, photos, viewer, followedIds }) {
  const n = recommendations.length;
  if (!n) return `<p class="who-big muted">Nobody has recommended this yet.</p>`;
  const faces = recommendations
    .slice(0, 5)
    .map((r) => cardAvatar({ id: r.member_id, display_name: r.display_name, photo: photos[r.photo_id] ? smallUrl(photos[r.photo_id]) : null }, "sm"))
    .join("");
  const followed = viewer ? recommendations.filter((r) => followedIds.has(r.member_id)) : [];
  const names = followed.slice(0, 2).map((r) => e(r.display_name));
  const extra = followed.length - names.length;
  const including = followed.length
    ? `including ${names.join(" and ")}${extra > 0 ? ` and ${extra} more you follow` : ""}`
    : viewer
      ? "Nobody you follow yet"
      : "";
  return `<div class="who-big"><span class="faces">${faces}</span><p><a href="#recommendations"><strong>${n} ${n === 1 ? "member recommends" : "members recommend"} this</strong></a>${
    including ? `<br><span class="muted small">${including}</span>` : ""
  }</p></div>`;
}

// Recommend, save for later and pick for Best of the year (for members),
// edit (for whoever may) and report.
function itemActions({ item, canEdit, viewer, saved, bestPick = null, recommended = false }) {
  const rec = !viewer
    ? `<a class="button accent" href="/login">${icon("star", "icon tiny")}Log in to recommend</a>`
    : recommended
      ? `<a class="button secondary recommended" href="#rec-note">${icon("star", "icon tiny")}Recommended</a>`
      : `<form method="post" action="/items/${e(item.id)}/recommend" class="inline"><button class="accent">${icon("star", "icon tiny")}Recommend</button></form>`;
  const edit = canEdit ? `<a class="button secondary" href="/items/${e(item.id)}/edit">Edit</a>` : "";
  const save = !viewer
    ? ""
    : saved
      ? `<form method="post" action="/items/${e(item.id)}/unsave" class="inline"><span class="saved-mark">Saved for later</span> <button class="link">Remove</button></form>`
      : `<form method="post" action="/items/${e(item.id)}/save" class="inline"><button class="secondary">Save for later</button></form>`;
  const pick = !viewer || !bestPick
    ? ""
    : bestPick.picked
      ? `<form method="post" action="/items/${e(item.id)}/unpick" class="inline"><span class="saved-mark">★ In your <a href="/best/${bestPick.year}">Best of ${bestPick.year}</a></span> <button class="link">Remove</button></form>`
      : `<form method="post" action="/items/${e(item.id)}/pick" class="inline"><button class="secondary">☆ Pick for Best of ${bestPick.year}</button></form>`;
  const report = viewer && viewer.id !== item.created_by ? `<a class="small report-link" href="/items/${e(item.id)}/report">Report</a>` : "";
  const actions = `<div class="row-buttons item-actions">${rec}${save}${pick}${edit}${report}</div>`;
  return `${notice(bestPick?.error, "error")}${actions}`;
}

function commentsSection({ item, comments, photos, viewer, commentError, commentDraft }) {
  const list = comments
    .map((c) => {
      const mine = viewer && c.member_id === viewer.id;
      const edited = c.updated_at > c.created_at ? ' <span class="muted small">(edited)</span>' : "";
      const own = mine
        ? `<p class="small comment-actions"><a href="/comments/${e(c.id)}/edit">Edit</a> · <form method="post" action="/comments/${e(c.id)}/delete" class="inline"><button class="link">Delete</button></form></p>`
        : viewer
          ? `<p class="small comment-actions"><a class="report-link" href="/comments/${e(c.id)}/report">Report</a></p>`
          : "";
      return `<li class="rec" id="comment-${e(c.id)}">
  ${avatar(photos[c.photo_id], c.display_name, c.member_id)}
  <div><a href="/members/${e(c.member_id)}"><strong>${e(c.display_name)}</strong></a> <span class="muted small nowrap">${when(c.created_at)}</span>${edited}
  <p class="note">${e(c.body)}</p>${own}</div>
</li>`;
    })
    .join("");
  const action = viewer
    ? `<form method="post" action="/items/${e(item.id)}/comments" class="stack">
  <label for="comment-body"><span class="label-text">Add a comment</span>
    <textarea id="comment-body" name="body" rows="3" maxlength="${COMMENT_MAX}" required placeholder="A question, a tip, an update…">${e(commentDraft)}</textarea></label>
  ${commentError ? `<p class="notice error">${e(commentError)}</p>` : ""}
  <button class="secondary">Post comment</button>
</form>`
    : `<p><a href="/login">Log in</a> to comment.</p>`;
  const n = comments.length;
  return `<section id="comments" class="recs">
<h2>${n ? `${n} ${n === 1 ? "comment" : "comments"}` : "Comments"}</h2>
${list ? `<ul class="rec-list">${list}</ul>` : '<p class="muted">No comments yet.</p>'}
${action}
</section>`;
}

export function editCommentPage({ comment, item, error = null }) {
  return `<p class="muted small"><a href="/items/${e(item.id)}#comment-${e(comment.id)}">${e(item.name)}</a> ›</p>
<h1>Edit your comment</h1>
${error ? `<p class="notice error">${e(error)}</p>` : ""}
<form method="post" action="/comments/${e(comment.id)}/edit" class="stack">
  <label for="comment-body"><span class="label-text">Comment</span>
    <textarea id="comment-body" name="body" rows="5" maxlength="${COMMENT_MAX}" required>${e(comment.body)}</textarea></label>
  <button>Save</button>
</form>
<p><a href="/items/${e(item.id)}#comment-${e(comment.id)}">Cancel</a></p>`;
}

// "★ 3", or nothing for 0.
function stars(n) {
  return n ? `<span class="stars" title="${n} ${n === 1 ? "recommendation" : "recommendations"}">★ ${n}</span>` : "";
}

function avatar(photo, name, id = name) {
  return cardAvatar({ id, display_name: name, photo: photo ? smallUrl(photo) : null }, "sm");
}

function recommendationsSection({ item, recommendations, photos, viewer, recError, followedIds = new Set() }) {
  const n = recommendations.length;
  const mine = viewer && recommendations.find((r) => r.member_id === viewer.id);
  // As cards: people the viewer follows first, then notes (see
  // recs.forItem). Recommendations without a note are smaller.
  const list = recommendations
    .map(
      (r) => `<li class="note-card${r.note ? "" : " no-note"}" id="rec-${e(r.member_id)}">
  ${r.note ? `<blockquote class="note">${e(r.note)}</blockquote>` : ""}
  <div class="note-by">${avatar(photos[r.photo_id], r.display_name, r.member_id)}
  <span class="note-who"><a href="/members/${e(r.member_id)}"><strong>${e(r.display_name)}</strong></a>${followedIds.has(r.member_id) ? ' <span class="badge">following</span>' : ""}
  <span class="muted small nowrap">${when(r.created_at)}</span></span>
  ${viewer && viewer.id !== r.member_id ? `<a class="report-link small" href="/items/${e(item.id)}/recommendations/${e(r.member_id)}/report">Report</a>` : ""}</div>
</li>`,
    )
    .join("");
  let action;
  if (!viewer) {
    action = `<p><a href="/login">Log in</a> to recommend it.</p>`;
  } else {
    action = `<form method="post" action="/items/${e(item.id)}/recommend" class="stack">
  <label for="rec-note"><span class="label-text">${mine ? "Your note" : "Recommend it with a note"} <span class="muted">(optional)</span></span>
    <textarea id="rec-note" name="note" rows="3" maxlength="${NOTE_MAX}" placeholder="Why do you recommend it?">${e(mine?.note ?? "")}</textarea></label>
  ${recError ? `<p class="notice error">${e(recError)}</p>` : ""}
  <button${mine ? "" : ' class="accent"'}>${mine ? "Save note" : "★ Recommend"}</button>
</form>
${mine ? `<form method="post" action="/items/${e(item.id)}/withdraw"><button class="link">Withdraw your recommendation</button></form>` : ""}`;
  }
  return `<section id="recommendations" class="recs">
<h2>${n ? `★ Recommended by ${n} ${n === 1 ? "member" : "members"}` : "Not recommended yet"}</h2>
${list ? `<ul class="note-grid">${list}</ul>` : ""}
${action}
</section>`;
}

// Below a pick-list: "Missing one? Suggest it". A value that already
// exists is just picked; a new one goes to an administrator.
function suggestInput(attribute, data) {
  const name = suggestField(attribute);
  return `<label class="suggest"><span class="muted small">Missing from ${e(attribute.label.toLowerCase())}? Suggest it:</span>
  <input name="${e(name)}" value="${e(data?.get(name) ?? "")}" maxlength="60" placeholder="e.g. a missing ${e(attribute.label.toLowerCase())}"></label>`;
}

export function adminSuggestionsPage({ suggestions, done }) {
  const rows = suggestions
    .map(
      (s) => `<tr><td><strong>${e(s.label)}</strong><br><span class="muted small">${e(s.owner_name)} › ${e(s.attribute_label)}</span></td>
  <td>${s.item_name ? `<a href="/items/${e(s.suggested_item_id)}">${e(s.item_name)}</a>` : "—"}<br><span class="muted small">by ${e(s.suggested_by_name ?? "—")}, ${e(s.created_at.slice(0, 10))}</span></td>
  <td><form method="post" action="/admin/suggestions/${e(s.id)}/approve" class="inline"><button class="link">Approve</button></form>
      · <form method="post" action="/admin/suggestions/${e(s.id)}/reject" class="inline"><button class="link">Reject</button></form></td></tr>`,
    )
    .join("");
  return `<h1>Admin</h1>${adminNav("/admin/suggestions")}
${done ? `<p class="notice">Suggestion ${e(done)}.</p>` : ""}
<p class="muted">Pick-list values members have suggested. Approving adds the value to the list and to the item it was suggested for. To use a different spelling, reject it and add the value yourself under Categories.</p>
${rows ? `<div class="table-wrap"><table><thead><tr><th>Value</th><th>For</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : "<p>No suggestions waiting.</p>"}`;
}

// "Is it one of these?": shown when adding something that may already be
// on the site. Each match can be recommended instead (carrying the note);
// or the member confirms theirs is new, which re-sends their form.
export function similarPage({ category, similar, data, note, imageId }) {
  const reasonText = { "same link": "Same link", "same name": "Same name", "similar name": "Similar name", "same author": "Same author", "same artist": "Same artist", "same place": "Same place" };
  const cards = similar
    .map(
      (s) => `<li class="similar-card">
  <div>
    <a href="/items/${e(s.id)}" target="_blank" rel="noopener"><strong>${e(s.name)}</strong></a> ${stars(s.rec_count)}
    <p class="muted small">${s.reasons.map((r) => e(reasonText[r] ?? r)).join(" · ")}${s.town ? ` · ${e(s.town)}` : s.address ? ` · ${e(s.address)}` : ""}</p>
  </div>
  <form method="post" action="/items/${e(s.id)}/recommend">
    <input type="hidden" name="note" value="${e(note ?? "")}">
    ${imageId ? `<input type="hidden" name="discard_image" value="${e(imageId)}">` : ""}
    <button class="accent">★ Recommend this instead</button>
  </form>
</li>`,
    )
    .join("");
  const hidden = [];
  for (const [key, value] of data) {
    if (typeof value !== "string" || ["confirm_new", "uploaded_image", "image"].includes(key)) continue;
    hidden.push(`<input type="hidden" name="${e(key)}" value="${e(value)}">`);
  }
  if (imageId) hidden.push(`<input type="hidden" name="uploaded_image" value="${e(imageId)}">`);
  return `<p class="muted small"><a href="/categories/${e(category.id)}">${e(category.name)}</a> ›</p>
<h1>Is it already here?</h1>
<p>Before adding <strong>${e(data.get("name"))}</strong>, check it isn't one of these. Recommending an existing one keeps everyone's recommendations in one place.</p>
<ul class="similar-list">${cards}</ul>
<form method="post" action="/items/new/${e(category.id)}" class="stack">
  ${hidden.join("\n  ")}
  <input type="hidden" name="confirm_new" value="1">
  <button class="secondary">It's none of these: add mine</button>
</form>
${note ? '<p class="muted small">Your note comes with you either way.</p>' : ""}`;
}

// Follow / unfollow, for members looking at someone else's page.
function followButton(member, viewer, isFollowing) {
  if (!viewer || viewer.id === member.id) return "";
  return isFollowing
    ? `<form method="post" action="/members/${e(member.id)}/unfollow" class="inline"><span class="saved-mark">Following</span> <button class="link">Unfollow</button></form>`
    : `<form method="post" action="/members/${e(member.id)}/follow" class="inline"><button>Follow</button></form>`;
}

// A member's public page: a colour band, their photo (or initial), name,
// bio, top 5, then everything they recommend as a picture grid with a tab
// per category. On your own page: Edit profile, Log out,
// Saved, People you follow.
export function memberPage({ member, photo, recommendations, viewer, isFollowing = false, topFive = "", tab = null }) {
  const own = viewer?.id === member.id;
  const pic = canSee(photo, viewer)
    ? `<img class="profile-avatar" src="${e(photo.status === "approved" ? smallUrl(photo) : imageUrl(photo))}" alt="Photo of ${e(member.display_name)}">`
    : `<span class="profile-avatar avatar-initial ${hue(member.id)}" aria-hidden="true">${e((member.display_name.trim()[0] ?? "?").toUpperCase())}</span>`;
  const n = recommendations.length;
  // Tabs: All, then each category they recommend in, by how many.
  const counts = new Map();
  for (const r of recommendations) {
    const c = counts.get(r.category_id) ?? { id: r.category_id, name: r.category_name, n: 0 };
    c.n += 1;
    counts.set(r.category_id, c);
  }
  const cats = [...counts.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  const current = cats.some((c) => c.id === tab) ? tab : null;
  const base = `/members/${encodeURIComponent(member.id)}`;
  const tabs =
    cats.length > 1
      ? `<nav class="ptabs" aria-label="Categories"><a href="${e(base)}#recs"${current ? "" : ' aria-current="page"'}>All <span>${n}</span></a>${cats
          .map((c) => `<a href="${e(`${base}?c=${encodeURIComponent(c.id)}`)}#recs"${c.id === current ? ' aria-current="page"' : ""}>${icon(categoryIcon(c), "icon tiny")}${e(c.name)} <span>${c.n}</span></a>`)
          .join("")}</nav>`
      : "";
  const shown = current ? recommendations.filter((r) => r.category_id === current) : recommendations;
  const cards = shown
    .map((r) =>
      card(
        { id: r.item_id, name: r.item_name, category_id: r.category_id, category_name: r.category_name, town: r.town, image_id: r.image_id, image_type: r.image_type },
        { note: r.note, showCategory: !current },
      ),
    )
    .join("");
  const actions = own
    ? `<div class="row-buttons"><a class="button secondary" href="/me">Edit profile</a><form method="post" action="/logout"><button class="secondary">Log out</button></form></div>`
    : followButton(member, viewer, isFollowing);
  return `<header class="profile">
  <div class="cover ${hue(member.id)}"></div>
  <div class="profile-row">
    ${pic}
    <div class="profile-id"><h1>${e(member.display_name)}</h1>
    <p class="muted small">Member since ${shortDate(member.created_at)}</p></div>
    ${actions ? `<div class="profile-act">${actions}</div>` : ""}
  </div>
  ${member.bio ? `<p class="bio">${e(member.bio)}</p>` : ""}
  ${own ? `<nav class="profile-links" aria-label="Yours"><a href="/saved">${icon("bookmark", "icon tiny")}Saved for later</a><a href="/following">${icon("user", "icon tiny")}People you follow</a><a href="/my-top-5">${icon("trophy", "icon tiny")}Your top 5</a></nav>
  <p class="muted small">This is how other people see you, except these links and the buttons above. Your email is never shown.</p>` : ""}
</header>
${topFive}
<section id="recs" class="profile-recs">
<h2>${n ? `Recommends ${n} ${n === 1 ? "thing" : "things"}` : "No recommendations yet"}</h2>
${tabs}
${cards ? `<div class="grid">${cards}</div>` : own ? '<p class="muted">Nothing yet. <a href="/items/new">Recommend something</a>.</p>' : ""}
</section>`;
}

// Saved for later: private to the member.
export function savedPage({ items }) {
  const cards = items
    .map(
      (i) => `<div class="saved-card">${card(i)}
  <div class="saved-foot"><span class="muted small">${i.recommended ? "You recommend it" : `Saved ${when(i.saved_at)}`}</span>
  <form method="post" action="/items/${e(i.id)}/unsave" class="inline"><input type="hidden" name="back" value="saved"><button class="link">Remove</button></form></div></div>`,
    )
    .join("");
  return `<h1>Saved for later</h1>
<p class="muted">Things you want to try. Only you can see this list. Saving isn't recommending: once you've tried something and liked it, recommend it.</p>
${cards ? `<div class="grid saved-grid">${cards}</div>` : '<p>Nothing saved yet. Use “Save for later” on anything you want to try.</p>'}`;
}

// The members you follow: private to you.
export function followingPage({ members, photos }) {
  const rows = members
    .map(
      (m) => `<li class="saved-row">
  <div class="rec">${avatar(photos[m.photo_id], m.display_name)}<a href="/members/${e(m.id)}"><strong>${e(m.display_name)}</strong></a></div>
  <form method="post" action="/members/${e(m.id)}/unfollow" class="inline"><input type="hidden" name="back" value="following"><button class="link">Unfollow</button></form>
</li>`,
    )
    .join("");
  return `<h1>People you follow</h1>
<p class="muted">What they recommend shows up on your home page, and first on item pages. Only you can see who you follow; nobody is told, and there are no follower counts.</p>
${rows ? `<ul class="saved-list">${rows}</ul>` : '<p>You don\'t follow anyone yet. Use “Follow” on a member\'s page.</p>'}
<p><a href="/?following=1">See only what they recommend</a></p>`;
}
