// Routes for categories, attribute groups, pick-lists (admin) and items.

import { redirect, form, nowIso } from "../lib/http.js";
import { newId } from "../lib/crypto.js";
import { page, categoriesFor, notFound, forbidden } from "../app.js";
import * as catalog from "../catalog.js";
import * as v from "../views-catalog.js";
import * as geo from "../geo.js";
import * as images from "../images.js";
import * as recs from "../recommendations.js";
import * as dup from "../duplicates.js";
import * as lists from "../browse.js";
import { categoryPage } from "../views-browse.js";
import * as sugg from "../suggestions.js";
import * as people from "../people.js";
import * as scanner from "../scan.js";
import * as allowance from "../allowance.js";
import * as best from "../best.js";
import { followingScope } from "./home.js";
import * as og from "../og.js";
import { SITE_NAME } from "../email.js";
import { withArticle } from "../lib/words.js";

const ADMIN = { auth: true, admin: true };

export const catalogRoutes = [
  // Browsing and items
  ["GET", "/api/geocode", geocode, { auth: true, api: true }],
  ["GET", "/api/similar", similarApi, { auth: true, api: true }],
  ["GET", "/categories", browse],
  ["GET", "/categories/:id", browseCategory],
  ["GET", "/items/new", chooseCategory, { auth: true }],
  ["GET", "/items/new/:category", newItemForm, { auth: true }],
  ["POST", "/items/new/:category", createItem, { auth: true }],
  ["POST", "/items/scan", scanLink, { auth: true }],
  ["GET", "/items/:id", showItem],
  ["POST", "/items/:id/recommend", recommendItem, { auth: true }],
  ["POST", "/items/:id/withdraw", withdrawItem, { auth: true }],
  ["POST", "/items/:id/save", saveItem, { auth: true }],
  ["POST", "/items/:id/unsave", unsaveItem, { auth: true }],
  ["POST", "/items/:id/pick", pickItem, { auth: true }],
  ["POST", "/items/:id/unpick", unpickItem, { auth: true }],
  ["POST", "/items/:id/comments", addComment, { auth: true }],
  ["GET", "/comments/:id/edit", editCommentForm, { auth: true }],
  ["POST", "/comments/:id/edit", updateComment, { auth: true }],
  ["POST", "/comments/:id/delete", deleteComment, { auth: true }],
  ["GET", "/items/:id/edit", editItemForm, { auth: true }],
  ["POST", "/items/:id/edit", updateItem, { auth: true }],
  // Admin
  ["GET", "/admin/categories", adminCatalog, ADMIN],
  ["POST", "/admin/categories", createCategory, ADMIN],
  ["GET", "/admin/categories/:id", adminCategory, ADMIN],
  ["POST", "/admin/categories/:id", saveCategory, ADMIN],
  ["POST", "/admin/categories/:id/attributes", addCategoryAttribute, ADMIN],
  ["POST", "/admin/groups", createGroup, ADMIN],
  ["GET", "/admin/groups/:id", adminGroup, ADMIN],
  ["POST", "/admin/groups/:id", saveGroup, ADMIN],
  ["POST", "/admin/groups/:id/attributes", addGroupAttribute, ADMIN],
  ["POST", "/admin/attributes/:id/archive", archiveAttribute, ADMIN],
  ["GET", "/admin/attributes/:id/choices", adminChoices, ADMIN],
  ["GET", "/admin/suggestions", adminSuggestions, ADMIN],
  ["POST", "/admin/suggestions/:id/approve", (ctx) => decideSuggestion(ctx, true), ADMIN],
  ["POST", "/admin/suggestions/:id/reject", (ctx) => decideSuggestion(ctx, false), ADMIN],
  ["POST", "/admin/attributes/:id/choices", addChoice, ADMIN],
  ["POST", "/admin/choices/:id/archive", (ctx) => setChoiceArchived(ctx, true), ADMIN],
  ["POST", "/admin/choices/:id/restore", (ctx) => setChoiceArchived(ctx, false), ADMIN],
];

// Map files, only for categories with a location.
const mapHead = (category) => (category.attributes.some((a) => a.type === "location") ? v.MAP_HEAD : "");

const cleanText = (value, max) => {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text && text.length <= max ? text : null;
};

// ---- Address lookup ----------------------------------------------------------

// Places matching an address, for the map on the item form. Members only.
async function geocode(ctx) {
  const q = String(ctx.url.searchParams.get("q") ?? "").trim();
  if (q.length < 3 || q.length > 300) return Response.json({ results: [] });
  try {
    return Response.json({ results: await geo.search(ctx.env, q) });
  } catch (err) {
    console.error(`Address search failed: ${err?.message ?? err}`, err);
    return Response.json({ results: [], error: "The address search isn't answering. Try again shortly." }, { status: 502 });
  }
}

// Items that may already be what the member is adding (name, link and, for
// books and albums, author or artist; the location is checked when the form is sent). Members
// only.
async function similarApi(ctx) {
  const q = ctx.url.searchParams;
  const category = await ctx.env.DB.prepare("SELECT id FROM categories WHERE id = ?").bind(q.get("category") ?? "").first();
  const name = String(q.get("name") ?? "").trim();
  if (!category || name.length < 3) return Response.json({ results: [] });
  const similar = await dup.findSimilar(ctx.env, category.id, { name, url: q.get("url") || null, author: q.get("author") || null });
  return Response.json({ results: similar.map((s) => ({ id: s.id, name: s.name, reasons: s.reasons, rec_count: s.rec_count })) });
}

// An image this member uploaded that isn't on any item or profile yet, or
// null. Used to carry an image across the "is it one of these?" step.
async function ownUnusedImage(env, member, imageId) {
  if (!imageId || typeof imageId !== "string") return null;
  return env.DB.prepare(
    `SELECT * FROM images WHERE id = ? AND uploaded_by = ? AND status IN ('approved', 'pending')
        AND NOT EXISTS (SELECT 1 FROM items WHERE image_id = images.id)
        AND NOT EXISTS (SELECT 1 FROM members WHERE photo_id = images.id)`,
  )
    .bind(imageId, member.id)
    .first();
}

// ---- Browsing --------------------------------------------------------------

// The category page's own parameters: q, sort, following and f:… filters.
function* pageParams(searchParams) {
  for (const [k, v] of searchParams) if (k === "q" || k === "sort" || k === "following" || k.startsWith("f:")) yield [k, v];
}

async function browse(ctx) {
  const categories = await categoriesFor(ctx);
  return page(ctx, "Browse", v.categoriesPage({ categories, member: ctx.member }));
}

async function browseCategory(ctx) {
  categoriesFor(ctx);
  const category = await catalog.loadCategory(ctx.env.DB, ctx.params.id);
  if (!category || category.archived_at) return notFound(ctx, "category");
  const params = ctx.url.searchParams;
  const q = String(params.get("q") ?? "").trim().slice(0, 100);
  const sort = lists.SORTS[params.get("sort")] ? params.get("sort") : lists.DEFAULT_SORT;
  const following = followingScope(ctx);
  const find = async (filters, chosen) => {
    const items = await lists.search(ctx.env, { categoryId: category.id, q, filters, chosen, sort, following });
    return people.addFaces(ctx.env, items, ctx.member?.id, { onlyFollowed: !!following });
  };
  // Only a search with filters has to wait for the filters on offer.
  const filtering = [...params.keys()].some((k) => k.startsWith("f:"));
  const [filters, unfiltered] = await Promise.all([lists.filtersFor(ctx.env, category), filtering ? null : find([], {})]);
  const chosen = lists.chosenFilters(filters, params);
  const items = unfiltered ?? (await find(filters, chosen));
  const categories = await categoriesFor(ctx);
  // Only the parameters the page understands are carried into its links.
  const kept = new URLSearchParams([...pageParams(ctx.url.searchParams)]);
  return page(
    ctx,
    category.name,
    categoryPage({ category, categories, items, member: ctx.member, filters, chosen, q, sort, following: !!following, params: kept }),
    200,
    {},
    '<script defer src="/assets/js/browse.js"></script>',
  );
}

// ---- Items -----------------------------------------------------------------

async function chooseCategory(ctx) {
  const categories = await categoriesFor(ctx);
  return page(ctx, "Add something", v.chooseCategoryPage({ categories }));
}

async function newItemForm(ctx) {
  categoriesFor(ctx);
  const category = await catalog.loadCategory(ctx.env.DB, ctx.params.category);
  if (!category || category.archived_at) return notFound(ctx, "category");
  return formPage(ctx, category, {});
}

async function createItem(ctx) {
  const { env } = ctx;
  const category = await catalog.loadCategory(env.DB, ctx.params.category);
  if (!category || category.archived_at) return notFound(ctx, "category");
  const data = await ctx.request.formData();
  const checked = catalog.checkItemForm(category, data);
  // Adding an item recommends it, so the note and the posting limit apply.
  const note = recs.cleanNote(data.get("note"));
  if (note.error) checked.errors.note = note.error;
  if (Object.keys(checked.errors).length) {
    return formPage(ctx, category, { data, errors: checked.errors });
  }
  const limit = await recs.postingLimitMessage(env, ctx.member);
  if (limit) return formPage(ctx, category, { data, errors: { limit } });
  // An image already stored for this form (taken from a scanned page, or
  // chosen before the "is it one of these?" page) comes back as
  // uploaded_image. A file chosen now replaces it; the member can also
  // decline it.
  const chosen = await uploadFrom(ctx, data);
  if (chosen?.error) return formPage(ctx, category, { data, errors: { image: chosen.error } });
  let carried = await ownUnusedImage(env, ctx.member, data.get("uploaded_image"));
  if (carried && (chosen || data.get("drop_uploaded_image") === "1")) {
    await images.remove(env, carried.id);
    carried = null;
  }
  const upload = chosen ?? (carried ? { image: carried } : null);
  await catalog.fillDerived(env, category, checked.values);

  // Is it already on the site? Ask before adding a duplicate, unless the
  // member has already said theirs is new.
  if (data.get("confirm_new") !== "1") {
    const location = category.attributes.find((a) => a.type === "location");
    const point = location ? catalog.locationPoint(checked.values[location.id]) : null;
    const author = category.attributes.find(dup.isCreatorField);
    const similar = await dup.findSimilar(env, category.id, { name: checked.name, url: checked.url, point, author: author ? checked.values[author.id] : null });
    if (similar.length) {
      const body = v.similarPage({ category, similar, data, note: note.note, imageId: upload?.image.id ?? null });
      return page(ctx, "Is it already here?", body);
    }
  }

  const suggested = sugg.applySuggestions(category, data, checked.values);
  const id = await catalog.saveItem(env.DB, { ...checked, categoryId: category.id, memberId: ctx.member.id });
  await sugg.record(env, ctx.member, id, suggested);
  if (upload) await env.DB.prepare("UPDATE items SET image_id = ? WHERE id = ?").bind(upload.image.id, id).run();
  await recs.recommend(env, ctx.member, id, note.note);
  return redirect(`/items/${id}${suggested.length ? "?suggested=1" : ""}`);
}

// The add or edit form, with the item's current image (or, when adding, an
// image already stored for the form). Status 400 when there are errors to
// show. `scanned` describes a link the form was filled in from.
async function formPage(ctx, category, { item = null, data = null, errors = {}, scanned = null }) {
  const image = item
    ? await images.loadImage(ctx.env, item.image_id)
    : await ownUnusedImage(ctx.env, ctx.member, data?.get("uploaded_image"));
  const title = item ? `Edit ${item.name}` : `Add ${withArticle(category.name.toLowerCase())}`;
  const body = v.itemFormPage({ category, item, data, errors, image, viewer: ctx.member, scanned });
  return page(ctx, title, body, Object.keys(errors).length ? 400 : 200, {}, mapHead(category));
}

// ---- Filling in the form from a link ---------------------------------------

// A member pastes a link: the site reads the page and shows the add form
// filled in, for the member to check. With no category given, the page's
// own details suggest one; if they don't, the member picks.
async function scanLink(ctx) {
  const { env } = ctx;
  const data = await form(ctx.request);
  const categories = await categoriesFor(ctx);
  const given = data.category ? await catalog.loadCategory(env.DB, data.category) : null;
  if (data.category && (!given || given.archived_at)) return notFound(ctx, "category");

  const url = scanner.fetchableUrl(data.url);
  if (!url) {
    const error = "Enter a web address starting with https://";
    if (given) return formPage(ctx, given, { errors: { scan: error } });
    return page(ctx, "Add something", v.chooseCategoryPage({ categories, scanError: error, scanUrl: data.url }), 400);
  }
  if (!(await allowance.use(env, ctx.member, "scan"))) {
    const error = `You can fill in the form from ${allowance.DAILY.scan} links a day. You can still add things by typing the details.`;
    if (given) return formPage(ctx, given, { errors: { scan: error } });
    return page(ctx, "Add something", v.chooseCategoryPage({ categories, scanError: error, scanUrl: data.url }), 429);
  }

  // Full categories (with fields and pick-lists): to guess the kind of
  // thing, and to tell the AI step what values the site uses.
  const loaded = (await Promise.all(categories.map((c) => catalog.loadCategory(env.DB, c.id)))).filter(Boolean);
  const { found, problem, via, viaUrl } = await scanner.scan(env, url, { categoryId: given?.id ?? null, categories: loaded });
  const category = given ?? scanner.guessCategory(found, loaded);
  const why = scanner.notSuggested(found, loaded);
  if (!category) {
    return page(ctx, "Add something", v.chooseCategoryPage({ categories, scanned: { url: url.toString(), name: found.name, problem, why } }));
  }

  const { data: filled, filled: fields, aiFilled } = scanner.toForm(category, found);
  // The page's image goes through the same checks as an upload. If it's
  // refused or can't be fetched, the member can still add their own.
  // The first candidate that can be fetched is used; one the checks refuse
  // isn't replaced by another from the same page.
  let imageNote = null;
  const candidates = scanner.imageCandidates(found);
  const tried = [];
  let stored = null;
  for (const candidate of candidates) {
    const file = await scanner.fetchImage(env, candidate);
    tried.push(`${new URL(candidate).hostname}:${file ? "ok" : "failed"}`);
    if (!file) continue;
    stored = await images.upload(env, ctx.member, file, { counted: false });
    break;
  }
  if (stored?.image) {
    filled.set("uploaded_image", stored.image.id);
    fields.push("Image");
  } else if (candidates.length) {
    imageNote = "The page's image couldn't be used. You can add your own.";
  }
  // Which image hosts answered, to see which sites need work (hosts only).
  if (candidates.length) console.log(JSON.stringify({ scanImage: url.hostname, tried, stored: !!stored?.image, refused: stored?.error ? true : undefined }));
  const scanned = { host: url.hostname.replace(/^www\./, ""), filled: fields, problem, why, imageNote, guessed: !given, via, viaUrl, aiFilled };
  return formPage(ctx, category, { data: filled, scanned });
}

// The uploaded image in the form, checked and stored: null if none was
// chosen, else { image } or { error }.
async function uploadFrom(ctx, data) {
  const file = data.get("image");
  if (!file || typeof file === "string" || !file.size) return null;
  return images.upload(ctx.env, ctx.member, file);
}

// The member who added an item can edit it, as can moderators and
// administrators. (Per-category moderators arrive with moderation.)
const canEdit = (member, item) => !!member && (member.id === item.created_by || member.role !== "member");

async function showItem(ctx) {
  categoriesFor(ctx);
  const item = await catalog.loadItem(ctx.env.DB, ctx.params.id);
  if (!item) return notFound(ctx, "item");
  return itemPageFor(ctx, item);
}

// The item page, optionally with an error for the recommend or comment form
// (and the comment being written, so it isn't lost).
async function itemPageFor(ctx, item, { recError = null, commentError = null, commentDraft = "", pickError = null, status = 200 } = {}) {
  const viewerId = ctx.member?.id ?? null;
  // Other things in the category, most recommended first.
  const moreLikeIt = async () => {
    const found = await lists.search(ctx.env, { categoryId: item.category_id, sort: "recommended", limit: 9 });
    return people.addFaces(ctx.env, found.filter((i) => i.id !== item.id).slice(0, 8), viewerId);
  };
  const [category, image, recommendations, comments, saved, followed, picked, more] = await Promise.all([
    catalog.loadCategory(ctx.env.DB, item.category_id),
    images.loadImage(ctx.env, item.image_id),
    recs.forItem(ctx.env, item.id, viewerId),
    people.commentsFor(ctx.env, item.id),
    people.isSaved(ctx.env, viewerId, item.id),
    viewerId ? people.following(ctx.env, viewerId) : [],
    best.isPicked(ctx.env, viewerId, item.id, best.pickYear()),
    moreLikeIt(),
  ]);
  const photos = await images.approvedPhotos(ctx.env, [...recommendations, ...comments]);
  const body = v.itemPage({
    more,
    suggested: ctx.url.searchParams.has("suggested"),
    item,
    category,
    canEdit: canEdit(ctx.member, item),
    image,
    viewer: ctx.member,
    recommendations,
    photos,
    recError,
    comments,
    commentError,
    commentDraft,
    saved,
    followedIds: new Set(followed.map((m) => m.id)),
    // Best of the year: only for items in a Best of section.
    bestPick: best.sectionFor(category) ? { year: best.pickYear(), picked, error: pickError } : null,
  });
  const card = await og.cardFor({ item, category, count: recommendations.length, image });
  ctx.og = {
    title: item.name,
    description: og.itemDescription(card, recommendations.find((r) => r.note)?.note ?? null),
    image: og.cardPath(item, card),
    imageAlt: `${item.name}${card.kicker ? `, ${card.kicker}` : ""}, on ${SITE_NAME}`,
    type: "article",
  };
  return page(ctx, item.name, body, status, {}, mapHead(category));
}

async function recommendItem(ctx) {
  const item = await catalog.loadItem(ctx.env.DB, ctx.params.id);
  if (!item) return notFound(ctx, "item");
  const data = await ctx.request.formData();
  const result = await recs.recommend(ctx.env, ctx.member, item.id, data.get("note"));
  if (result.error) return itemPageFor(ctx, item, { recError: result.error, status: 400 });
  // Coming from "is it one of these?": the image chosen for the new item
  // isn't needed any more.
  const unused = await ownUnusedImage(ctx.env, ctx.member, data.get("discard_image"));
  if (unused) await images.remove(ctx.env, unused.id);
  return redirect(`/items/${item.id}#recommendations`);
}

async function withdrawItem(ctx) {
  const item = await catalog.loadItem(ctx.env.DB, ctx.params.id);
  if (!item) return notFound(ctx, "item");
  await recs.withdraw(ctx.env, ctx.member, item.id);
  return redirect(`/items/${item.id}#recommendations`);
}

// ---- Save for later --------------------------------------------------------

async function saveItem(ctx) {
  const item = await catalog.loadItem(ctx.env.DB, ctx.params.id);
  if (!item) return notFound(ctx, "item");
  await people.save(ctx.env, ctx.member, item.id);
  return redirect(`/items/${item.id}`);
}

async function unsaveItem(ctx) {
  const item = await catalog.loadItem(ctx.env.DB, ctx.params.id);
  if (!item) return notFound(ctx, "item");
  await people.unsave(ctx.env, ctx.member, item.id);
  // From the saved list, go back to it.
  const back = (await form(ctx.request)).back === "saved" ? "/saved" : `/items/${item.id}`;
  return redirect(back);
}

// ---- Best of the year picks --------------------------------------------------

async function pickItem(ctx) {
  const item = await catalog.loadItem(ctx.env.DB, ctx.params.id);
  if (!item) return notFound(ctx, "item");
  const category = await catalog.loadCategory(ctx.env.DB, item.category_id);
  const result = await best.pick(ctx.env, ctx.member, item, category);
  if (result.error) return itemPageFor(ctx, item, { pickError: result.error, status: 400 });
  return redirect(`/items/${item.id}`);
}

async function unpickItem(ctx) {
  const item = await catalog.loadItem(ctx.env.DB, ctx.params.id);
  if (!item) return notFound(ctx, "item");
  await best.unpick(ctx.env, ctx.member, item.id);
  // From "My top 5", go back to it.
  const back = (await form(ctx.request)).back === "mine" ? "/my-top-5" : `/items/${item.id}`;
  return redirect(back);
}

// ---- Comments --------------------------------------------------------------

async function addComment(ctx) {
  const item = await catalog.loadItem(ctx.env.DB, ctx.params.id);
  if (!item) return notFound(ctx, "item");
  const { body } = await form(ctx.request);
  const result = await people.addComment(ctx.env, ctx.member, item.id, body);
  if (result.error) return itemPageFor(ctx, item, { commentError: result.error, commentDraft: body ?? "", status: 400 });
  return redirect(`/items/${item.id}#comment-${result.id}`);
}

async function loadOwnComment(ctx) {
  const comment = await people.loadComment(ctx.env, ctx.params.id);
  if (!comment) return { response: notFound(ctx, "comment") };
  if (comment.member_id !== ctx.member.id) return { response: forbidden(ctx, "Only the member who wrote a comment can change it.") };
  return { comment };
}

async function editCommentForm(ctx) {
  const { comment, response } = await loadOwnComment(ctx);
  if (response) return response;
  const item = await catalog.loadItem(ctx.env.DB, comment.item_id);
  return page(ctx, "Edit comment", v.editCommentPage({ comment, item }));
}

async function updateComment(ctx) {
  const { comment, response } = await loadOwnComment(ctx);
  if (response) return response;
  const { body } = await form(ctx.request);
  const result = await people.editComment(ctx.env, ctx.member, comment, body);
  if (result.error) {
    const item = await catalog.loadItem(ctx.env.DB, comment.item_id);
    return page(ctx, "Edit comment", v.editCommentPage({ comment: { ...comment, body: body ?? "" }, item, error: result.error }), 400);
  }
  return redirect(`/items/${comment.item_id}#comment-${comment.id}`);
}

async function deleteComment(ctx) {
  const { comment, response } = await loadOwnComment(ctx);
  if (response) return response;
  await people.deleteComment(ctx.env, ctx.member, comment);
  return redirect(`/items/${comment.item_id}#comments`);
}

async function loadEditable(ctx) {
  const item = await catalog.loadItem(ctx.env.DB, ctx.params.id);
  if (!item) return { response: notFound(ctx, "item") };
  if (!canEdit(ctx.member, item)) return { response: forbidden(ctx, "Only the member who added this, or a moderator, can edit it.") };
  return { item, category: await catalog.loadCategory(ctx.env.DB, item.category_id) };
}

async function editItemForm(ctx) {
  categoriesFor(ctx);
  const { item, category, response } = await loadEditable(ctx);
  if (response) return response;
  return formPage(ctx, category, { item });
}

async function updateItem(ctx) {
  const { item, category, response } = await loadEditable(ctx);
  if (response) return response;
  const data = await ctx.request.formData();
  const checked = catalog.checkItemForm(category, data);
  if (Object.keys(checked.errors).length) {
    return formPage(ctx, category, { item, data, errors: checked.errors });
  }
  const upload = await uploadFrom(ctx, data);
  if (upload?.error) return formPage(ctx, category, { item, data, errors: { image: upload.error } });
  await catalog.fillDerived(ctx.env, category, checked.values, item.values);
  const suggested = sugg.applySuggestions(category, data, checked.values);
  await catalog.saveItem(ctx.env.DB, { ...checked, id: item.id, categoryId: category.id });
  await sugg.record(ctx.env, ctx.member, item.id, suggested);
  // A new image replaces the old one; "remove" takes it off.
  if (upload || data.get("remove_image") === "1") {
    await ctx.env.DB.prepare("UPDATE items SET image_id = ? WHERE id = ?").bind(upload?.image.id ?? null, item.id).run();
    await images.remove(ctx.env, item.image_id);
  }
  return redirect(`/items/${item.id}${suggested.length ? "?suggested=1" : ""}`);
}

// ---- Admin: categories and groups -----------------------------------------------

async function adminCatalog(ctx, error = null, status = 200) {
  const db = ctx.env.DB;
  const body = v.adminCatalogPage({
    categories: await catalog.listCategories(db, { includeArchived: true }),
    groups: await catalog.listGroups(db),
    error,
  });
  return page(ctx, "Categories", body, status);
}

async function createCategory(ctx) {
  const name = cleanText((await form(ctx.request)).name, 60);
  if (!name) return adminCatalog(ctx, "Give the category a name of up to 60 characters.", 400);
  const db = ctx.env.DB;
  const id = await catalog.uniqueId(db, "categories", catalog.slugify(name));
  const position = (await db.prepare("SELECT COALESCE(max(position), 0) + 1 AS p FROM categories").first("p")) ?? 1;
  await db.prepare("INSERT INTO categories (id, name, position) VALUES (?, ?, ?)").bind(id, name, position).run();
  return redirect(`/admin/categories/${id}`);
}

async function createGroup(ctx) {
  const name = cleanText((await form(ctx.request)).name, 60);
  if (!name) return adminCatalog(ctx, "Give the group a name of up to 60 characters.", 400);
  const id = await catalog.uniqueId(ctx.env.DB, "attribute_groups", catalog.slugify(name));
  await ctx.env.DB.prepare("INSERT INTO attribute_groups (id, name) VALUES (?, ?)").bind(id, name).run();
  return redirect(`/admin/groups/${id}`);
}

async function ownAttributes(db, categoryId) {
  const { results } = await db
    .prepare("SELECT * FROM attributes WHERE category_id = ? ORDER BY archived_at IS NOT NULL, position, label")
    .bind(categoryId)
    .all();
  return results;
}

async function adminCategory(ctx, { error = null, status = 200 } = {}) {
  const db = ctx.env.DB;
  const category = await catalog.loadCategory(db, ctx.params.id);
  if (!category) return notFound(ctx, "category");
  const body = v.adminCategoryPage({
    category,
    groups: await catalog.listGroups(db),
    ownAttributes: await ownAttributes(db, category.id),
    saved: ctx.url.searchParams.has("saved"),
    error,
  });
  return page(ctx, category.name, body, status);
}

async function saveCategory(ctx) {
  const db = ctx.env.DB;
  const category = await catalog.loadCategory(db, ctx.params.id);
  if (!category) return notFound(ctx, "category");
  const data = await ctx.request.formData();
  const name = cleanText(data.get("name"), 60);
  if (!name) return adminCategory(ctx, { error: "Give the category a name of up to 60 characters.", status: 400 });
  const description = cleanText(data.get("description"), 200);

  const { results: allGroups } = await db.prepare("SELECT id FROM attribute_groups").all();
  const known = new Set(allGroups.map((g) => g.id));
  const groups = data.getAll("group").filter((id) => known.has(id));
  const required = new Set(data.getAll("required"));
  const searchable = new Set(data.getAll("searchable"));

  const statements = [
    db.prepare("UPDATE categories SET name = ?, description = ? WHERE id = ?").bind(name, description, category.id),
    db.prepare("DELETE FROM category_groups WHERE category_id = ?").bind(category.id),
    ...groups.map((g, i) =>
      db.prepare("INSERT INTO category_groups (category_id, group_id, position) VALUES (?, ?, ?)").bind(category.id, g, i + 1),
    ),
  ];
  // Settings for the attributes shown on the form (the category's groups
  // before this save, plus its own).
  for (const a of category.attributes) {
    statements.push(
      db
        .prepare(
          `INSERT INTO category_attribute_settings (category_id, attribute_id, required, searchable) VALUES (?, ?, ?, ?)
           ON CONFLICT (category_id, attribute_id) DO UPDATE SET required = excluded.required, searchable = excluded.searchable`,
        )
        .bind(category.id, a.id, required.has(a.id) && !a.derived ? 1 : 0, searchable.has(a.id) ? 1 : 0),
    );
  }
  await db.batch(statements);
  return redirect(`/admin/categories/${category.id}?saved=1`);
}

async function adminGroup(ctx, { error = null, status = 200 } = {}) {
  const group = await catalog.loadGroup(ctx.env.DB, ctx.params.id);
  if (!group) return notFound(ctx, "group");
  return page(ctx, group.name, v.adminGroupPage({ group, saved: ctx.url.searchParams.has("saved"), error }), status);
}

async function saveGroup(ctx) {
  const db = ctx.env.DB;
  const group = await db.prepare("SELECT id FROM attribute_groups WHERE id = ?").bind(ctx.params.id).first();
  if (!group) return notFound(ctx, "group");
  const data = await form(ctx.request);
  const name = cleanText(data.name, 60);
  if (!name) return adminGroup(ctx, { error: "Give the group a name of up to 60 characters.", status: 400 });
  await db.prepare("UPDATE attribute_groups SET name = ?, description = ? WHERE id = ?").bind(name, cleanText(data.description, 200), group.id).run();
  return redirect(`/admin/groups/${group.id}?saved=1`);
}

// Adds an attribute to a group or a category. Returns an error message, or
// null when added.
async function addAttribute(db, { groupId = null, categoryId = null }, data) {
  const label = cleanText(data.label, 60);
  if (!label) return "Give the attribute a label of up to 60 characters.";
  if (!catalog.TYPES[data.type]) return "Choose a type.";
  const owner = groupId ?? categoryId;
  const id = await catalog.uniqueId(db, "attributes", `${owner}.${catalog.slugify(label)}`);
  const column = groupId ? "group_id" : "category_id";
  const position =
    (await db.prepare(`SELECT COALESCE(max(position), 0) + 1 AS p FROM attributes WHERE ${column} = ?`).bind(owner).first("p")) ?? 1;
  await db
    .prepare(`INSERT INTO attributes (id, ${column}, label, type, multiple, help, position) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, owner, label, data.type, data.type === "choice" && data.multiple === "1" ? 1 : 0, cleanText(data.help, 120), position)
    .run();
  return null;
}

async function addCategoryAttribute(ctx) {
  const exists = await ctx.env.DB.prepare("SELECT 1 FROM categories WHERE id = ?").bind(ctx.params.id).first();
  if (!exists) return notFound(ctx, "category");
  const error = await addAttribute(ctx.env.DB, { categoryId: ctx.params.id }, await form(ctx.request));
  return error ? adminCategory(ctx, { error, status: 400 }) : redirect(`/admin/categories/${ctx.params.id}`);
}

async function addGroupAttribute(ctx) {
  const exists = await ctx.env.DB.prepare("SELECT 1 FROM attribute_groups WHERE id = ?").bind(ctx.params.id).first();
  if (!exists) return notFound(ctx, "group");
  const error = await addAttribute(ctx.env.DB, { groupId: ctx.params.id }, await form(ctx.request));
  return error ? adminGroup(ctx, { error, status: 400 }) : redirect(`/admin/groups/${ctx.params.id}`);
}

const ownerLink = (a) => (a.group_id ? `/admin/groups/${a.group_id}` : `/admin/categories/${a.category_id}`);

// Hides an attribute. Its values stay in the database, so it can come back.
async function archiveAttribute(ctx) {
  const db = ctx.env.DB;
  const a = await db.prepare("SELECT * FROM attributes WHERE id = ?").bind(ctx.params.id).first();
  if (!a) return notFound(ctx, "attribute");
  if (!a.derived) await db.prepare("UPDATE attributes SET archived_at = ? WHERE id = ? AND archived_at IS NULL").bind(nowIso(), a.id).run();
  return redirect(ownerLink(a));
}

// ---- Admin: suggested pick-list values ------------------------------------------

async function adminSuggestions(ctx) {
  const done = ctx.url.searchParams.get("done");
  return page(ctx, "Suggestions", v.adminSuggestionsPage({ suggestions: await sugg.pendingList(ctx.env), done }));
}

async function decideSuggestion(ctx, approve) {
  const ok = await sugg.decide(ctx.env, ctx.params.id, approve);
  if (!ok) return notFound(ctx, "suggestion");
  return redirect(`/admin/suggestions?done=${approve ? "approved" : "rejected"}`);
}

// ---- Admin: pick-list values -----------------------------------------------

async function adminChoices(ctx, { error = null, status = 200 } = {}) {
  const db = ctx.env.DB;
  const attribute = await db.prepare("SELECT * FROM attributes WHERE id = ? AND type = 'choice'").bind(ctx.params.id).first();
  if (!attribute) return notFound(ctx, "pick-list");
  const ownerName = attribute.group_id
    ? await db.prepare("SELECT name FROM attribute_groups WHERE id = ?").bind(attribute.group_id).first("name")
    : await db.prepare("SELECT name FROM categories WHERE id = ?").bind(attribute.category_id).first("name");
  const { results: choices } = await db
    .prepare("SELECT * FROM choice_values WHERE attribute_id = ? AND status = 'approved' ORDER BY archived_at IS NOT NULL, position, label")
    .bind(attribute.id)
    .all();
  const owner = { label: `${ownerName} › ${attribute.label}`, href: ownerLink(attribute) };
  return page(ctx, `${attribute.label} values`, v.adminChoicesPage({ attribute, owner, choices, error }), status);
}

async function addChoice(ctx) {
  const db = ctx.env.DB;
  const attribute = await db.prepare("SELECT * FROM attributes WHERE id = ? AND type = 'choice'").bind(ctx.params.id).first();
  if (!attribute) return notFound(ctx, "pick-list");
  const label = cleanText((await form(ctx.request)).label, 60);
  if (!label) return adminChoices(ctx, { error: "Give the value a name of up to 60 characters.", status: 400 });
  const existing = await db.prepare("SELECT * FROM choice_values WHERE attribute_id = ? AND label = ? COLLATE NOCASE").bind(attribute.id, label).first();
  if (existing) {
    // Re-adding a hidden or suggested value brings it back.
    await db.prepare("UPDATE choice_values SET archived_at = NULL, status = 'approved' WHERE id = ?").bind(existing.id).run();
  } else {
    const position =
      (await db.prepare("SELECT COALESCE(max(position), 0) + 1 AS p FROM choice_values WHERE attribute_id = ?").bind(attribute.id).first("p")) ?? 1;
    await db
      .prepare("INSERT INTO choice_values (id, attribute_id, label, position) VALUES (?, ?, ?, ?)")
      .bind(newId(), attribute.id, label, position)
      .run();
  }
  return redirect(`/admin/attributes/${attribute.id}/choices`);
}

async function setChoiceArchived(ctx, archived) {
  const db = ctx.env.DB;
  const choice = await db.prepare("SELECT * FROM choice_values WHERE id = ?").bind(ctx.params.id).first();
  if (!choice) return notFound(ctx, "value");
  await db.prepare("UPDATE choice_values SET archived_at = ? WHERE id = ?").bind(archived ? nowIso() : null, choice.id).run();
  return redirect(`/admin/attributes/${choice.attribute_id}/choices`);
}
