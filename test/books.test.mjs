// The Book category (issue #41): the migration, scanning book pages
// (schema.org Book, Open Graph book), Amazon links through Open Library,
// book genres, and the duplicate check by author. No network: pages and
// Open Library are faked.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeEnv, call, login, fakeAI } from "./helpers.mjs";
import { parseHtml, facts } from "../src/scan.js";
import { isbnFromAmazon, validIsbn10, bookFacts } from "../src/openlibrary.js";
import { findSimilar, sameAuthors } from "../src/duplicates.js";
import { needsAi } from "../src/ai-fill.js";

const JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x09, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01,
  0xff, 0xda, 0x00, 0x04, 0x01, 0x02, 0x49, 0x4d, 0x47, 0xff, 0xd9,
]);
const html = (head, body = "") => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;
const LONG_TEXT = "A long-serving butler takes a motoring trip through the West Country and looks back on his life. ".repeat(3);

const OL_SEARCH = "https://openlibrary.org/search.json?isbn=";

// A Swiss shop's page, shaped like Ex Libris's: a Product and a Book, the
// edition's date, no genres.
const SHOP = "https://shop.example.ch/de/buecher-buch/english-books/kazuo-ishiguro/the-remains-of-the-day/id/9780571225385/";
// A reading site's page, shaped like Goodreads's: og:type books.book, a Book
// with its author, the year and genres only in the text.
const READS = "https://reads.example.com/book/show/28921.The_Remains_of_the_Day";

const PAGES = {
  [SHOP]: {
    body: html(
      `<title>The Remains of the Day by Kazuo Ishiguro: Taschenbuch | Shop</title>
       <meta property="og:type" content="website">
       <meta property="og:image" content="https://covers.example.ch/9780571225385xl.jpg">
       ${ld({ "@context": "https://schema.org", "@type": "Product", name: "The Remains of the Day", gtin13: "9780571225385", brand: { "@type": "Brand", name: "Faber" } })}
       ${ld({
         "@context": "https://schema.org",
         "@type": "Book",
         name: "The Remains of the Day",
         isbn: "0571225381",
         author: [{ "@type": "Person", name: "Kazuo Ishiguro" }],
         illustrator: [{ "@type": "Person", name: "Somebody" }],
         datePublished: "2005-03-03",
         isPartOf: { "@type": "BookSeries", name: "Faber Modern Classics" },
       })}`,
      `<main><h1>The Remains of the Day</h1><p>${LONG_TEXT}</p><p>Autor: Kazuo Ishiguro</p></main>`,
    ),
  },
  "https://covers.example.ch/9780571225385xl.jpg": { type: "image/jpeg", bytes: JPEG },
  [READS]: {
    body: html(
      `<title>The Remains of the Day by Kazuo Ishiguro | Reads</title>
       <meta property="og:title" content="The Remains of the Day">
       <meta property="og:type" content="books.book">
       <meta property="og:site_name" content="Reads">
       <meta property="og:image" content="https://covers.example.com/28921.jpg">
       ${ld({ "@context": "https://schema.org", "@type": "Book", name: "The Remains of the Day", author: [{ "@type": "Person", name: "Kazuo Ishiguro" }], numberOfPages: 258 })}`,
      `<main><h1>The Remains of the Day</h1><p>Kazuo Ishiguro</p><p>${LONG_TEXT}</p>
       <p>Genres Fiction Historical Fiction Classics Literary Fiction Book Club</p><p>First published May 1, 1989</p></main>`,
    ),
  },
  "https://covers.example.com/28921.jpg": { type: "image/jpeg", bytes: JPEG },
  // Amazon answers automatic requests with an empty page.
  "https://www.amazon.de/-/en/Kazuo-Ishiguro/dp/3453421604/ref=sr_1_1": { status: 202, body: "" },
  "https://www.amazon.de/dp/3453421604": { status: 202, body: "" },
  "https://www.amazon.com/dp/0000000019": { status: 202, body: "" },
  "https://www.amazon.de/dp/B0CW1ABCDE": { status: 202, body: "" },
  "https://amzn.eu/d/abc123": { status: 301, location: "https://www.amazon.de/dp/3453421604" },
  // Open Library knows the German translation's ISBN: the work has the
  // original title. Its subjects are library headings.
  [`${OL_SEARCH}3453421604`]: {
    type: "application/json",
    body: JSON.stringify({
      docs: [
        {
          key: "/works/OL59048W",
          title: "The Remains of the Day",
          author_name: ["Kazuo Ishiguro"],
          first_publish_year: 1989,
          cover_i: 95742,
          subject: ["Man Booker Prize Winner", "Fiction", "History", "Historical fiction", "Butlers", "Large type books"],
        },
      ],
    }),
  },
  "https://covers.openlibrary.org/b/id/95742-L.jpg": { type: "image/jpeg", bytes: JPEG },
};

function fakeWeb(pages = PAGES) {
  const calls = [];
  const web = async (url) => {
    calls.push(url);
    let p = pages[url];
    if (!p && url.startsWith(OL_SEARCH)) {
      const isbn = new URL(url).searchParams.get("isbn");
      p = pages[`${OL_SEARCH}${isbn}`] ?? { type: "application/json", body: JSON.stringify({ docs: [] }) };
    }
    if (!p) return new Response("not found", { status: 404, headers: { "Content-Type": "text/html" } });
    const headers = { "Content-Type": p.type ?? "text/html; charset=utf-8" };
    if (p.location) headers.Location = p.location;
    return new Response(p.bytes ?? p.body ?? null, { status: p.status ?? 200, headers });
  };
  web.calls = calls;
  return web;
}

function bookEnv(extract = {}) {
  const env = makeEnv({ ai: fakeAI({ extract }) });
  env.SCAN_FETCH = fakeWeb();
  return env;
}

const scan = (env, cookie, form) => call(env, "/items/scan", { method: "POST", form, cookie });
const value = (page, name) => new RegExp(`name="${name}" value="([^"]*)"`).exec(page)?.[1];

// ---- The category --------------------------------------------------------------

test("the Book category: fixed ids, author required, genres to pick from", async () => {
  const env = makeEnv();
  const db = env.DB;
  assert.equal(await db.prepare("SELECT name FROM categories WHERE id = 'book'").first("name"), "Book");
  const { results: attrs } = await db
    .prepare(
      `SELECT a.id, a.type, a.multiple, s.required, s.searchable FROM attributes a
        LEFT JOIN category_attribute_settings s ON s.attribute_id = a.id AND s.category_id = 'book'
        WHERE a.category_id = 'book' ORDER BY a.position`,
    )
    .all();
  assert.deepEqual(
    attrs.map((a) => [a.id, a.type, a.multiple, a.required, a.searchable]),
    [
      ["book.author", "text", 0, 1, 1],
      ["book.year", "number", 0, 0, 1],
      ["book.genres", "choice", 1, 0, 1],
      ["book.series", "text", 0, 0, 0],
    ],
  );
  assert.equal(await db.prepare("SELECT count(*) AS n FROM category_groups WHERE category_id = 'book'").first("n"), 0, "no attribute groups");
  const { results: genres } = await db.prepare("SELECT label FROM choice_values WHERE attribute_id = 'book.genres' ORDER BY position").all();
  assert.deepEqual(genres.map((g) => g.label), [
    "Literary fiction", "Crime and thriller", "Science fiction", "Fantasy", "Historical", "Biography and memoir", "History", "Science", "Travel",
  ]);

  // Running the migration again (or after Book was made in Admin) is harmless.
  db.sqlite.exec(readFileSync(new URL("../migrations/0014_book_category.sql", import.meta.url), "utf8"));
  assert.equal(await db.prepare("SELECT count(*) AS n FROM choice_values WHERE attribute_id = 'book.genres'").first("n"), 9);
});

test("Book is on the categories page, its add form asks for the author, and books show in Best of", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  const categories = await (await call(env, "/categories", { cookie })).text();
  assert.match(categories, /href="\/categories\/book"/);

  const form = await (await call(env, "/items/new/book", { cookie })).text();
  assert.match(form, /<h1>Add a book<\/h1>/);
  assert.match(form, /name="a:book\.author" value=""[^>]* required data-similar-author>/);
  assert.match(form, /Year first published/);
  assert.match(form, /value="book-genres-history"/);

  const best = await (await call(env, "/best/2026")).text();
  const books = best.slice(best.indexOf("<h2>Books</h2>"), best.indexOf("</section>", best.indexOf("<h2>Books</h2>")));
  assert.match(books, /A Sample Novel \(sample\)/);

  // Filtering by author on the category page.
  const page = await (await call(env, "/categories/book?f:book.author=Example+Author", { cookie })).text();
  assert.match(page, /A Sample Novel \(sample\)/);
});

// ---- Reading book pages ----------------------------------------------------------

test("schema.org Book: author, edition year and series; a translation's original title", () => {
  const f = facts(parseHtml(PAGES[SHOP].body), { url: SHOP });
  assert.deepEqual(f.types, ["Book"], "the Book, not the shop's Product");
  assert.equal(f.name, "The Remains of the Day");
  assert.equal(f.author, "Kazuo Ishiguro", "not the illustrator");
  assert.equal(f.year, "2005", "the page's date, which the member checks");
  assert.equal(f.series, "Faber Modern Classics");

  const translated = facts(
    parseHtml(html(ld({ "@type": "Book", name: "Was vom Tage übrig blieb", translationOfWork: { "@type": "Book", name: "The Remains of the Day" } }))),
    { url: "https://x.example.ch/" },
  );
  assert.equal(translated.name, "The Remains of the Day");
  assert.equal(translated.altName, "Was vom Tage übrig blieb");

  const og = facts(
    parseHtml(html(`<meta property="og:type" content="book"><meta property="og:title" content="Some Book"><meta property="book:author" content="https://x.example.com/author/1"><meta property="book:release_date" content="1961-02-01">`)),
    { url: "https://x.example.com/b/1" },
  );
  assert.equal(og.ogType, "book");
  assert.equal(og.author, "", "a profile link isn't a name");
  assert.equal(og.year, "1961");
});

test("a Swiss shop's book page fills in the Book form; AI adds genres, never as new suggestions", async () => {
  const env = bookEnv({ category: "book", genres: ["Fantasy", "Young adult"], author: "Someone Else", year: "1999" });
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: SHOP })).text();
  assert.match(page, /<h1>Add a book<\/h1>/, "the category comes from the page");
  assert.equal(value(page, "name"), "The Remains of the Day");
  assert.equal(value(page, "a:book.author"), "Kazuo Ishiguro", "AI doesn't override the page");
  assert.equal(value(page, "a:book.year"), "2005");
  assert.equal(value(page, "a:book.series"), "Faber Modern Classics");
  assert.match(page, /value="book-genres-fantasy" checked/);
  assert.equal(value(page, "suggest:book.genres") ?? "", "", "Young adult isn't suggested");
  assert.ok(value(page, "uploaded_image"), "the cover");
  assert.match(page, /AI read these from the page's text, so check them especially: Genres\./);
  assert.ok(!env.SCAN_FETCH.calls.some((u) => u.includes("openlibrary")), "a page that can be read isn't looked up elsewhere");

  // The AI step was asked about books.
  const asked = env.AI.calls.find((c) => c.input.messages);
  assert.match(asked.input.messages[0].content, /- author: for a book/);
  assert.ok(asked.input.response_format.json_schema.properties.author);
  assert.ok(asked.input.response_format.json_schema.properties.series);
});

test("a reading site's page (og:type books.book): AI reads the year and genres from the text", async () => {
  const env = bookEnv({
    category: "book", year: "1989", genres: ["Fiction", "Historical Fiction", "Classics", "Literary Fiction", "Book Club"], series: "",
  });
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: READS })).text();
  assert.match(page, /<h1>Add a book<\/h1>/);
  assert.equal(value(page, "name"), "The Remains of the Day");
  assert.equal(value(page, "a:book.author"), "Kazuo Ishiguro");
  assert.equal(value(page, "a:book.year"), "1989");
  assert.match(page, /value="book-genres-historical" checked/);
  assert.match(page, /value="book-genres-literary-fiction" checked/);
  assert.doesNotMatch(page, /value="book-genres-history" checked/);
  assert.equal(value(page, "suggest:book.genres") ?? "", "");
  assert.match(page, /check them especially: Year first published, Genres\./);
});

test("a book page needs AI only when the author, year or genres are missing", () => {
  const book = { id: "book", attributes: [] };
  const found = { nameFromData: true, author: "A", year: "2001", genres: ["Fantasy"] };
  assert.equal(needsAi(found, book), false);
  assert.equal(needsAi({ ...found, author: "" }, book), true);
  // A category made in Admin with an author field is treated as books.
  assert.equal(needsAi({ ...found, genres: [] }, { id: "reading", attributes: [{ id: "reading.author", type: "text" }] }), true);
});

// ---- Amazon links: Open Library ----------------------------------------------------

test("the ISBN in an Amazon link", () => {
  assert.equal(validIsbn10("3453421604"), true);
  assert.equal(validIsbn10("080442957X"), true);
  assert.equal(validIsbn10("3453421605"), false);
  assert.equal(isbnFromAmazon("https://www.amazon.de/-/en/Kazuo-Ishiguro/dp/3453421604/ref=sr_1_1"), "3453421604");
  assert.equal(isbnFromAmazon("https://www.amazon.co.uk/gp/product/080442957x?psc=1"), "080442957X");
  assert.equal(isbnFromAmazon("https://amazon.com/dp/0141439602"), "0141439602");
  assert.equal(isbnFromAmazon("https://www.amazon.de/dp/B0CW1ABCDE"), null, "a Kindle book or anything else");
  assert.equal(isbnFromAmazon("https://www.example.com/dp/3453421604"), null);
  assert.equal(isbnFromAmazon("https://www.amazon.de/s?k=3453421604"), null);
});

test("Open Library's subjects: a novel's 'History' heading isn't the History genre", () => {
  const b = bookFacts({ title: "T", author_name: ["A", "B"], first_publish_year: 1989, cover_i: 5, subject: ["Fiction", "History", "Historical fiction"] });
  assert.deepEqual(b.genres, ["Fiction", "Historical fiction"]);
  assert.equal(b.author, "A, B");
  assert.equal(b.image, "https://covers.openlibrary.org/b/id/5-L.jpg");
  assert.deepEqual(bookFacts({ title: "T", subject: ["History", "Europe"] }).genres, ["History", "Europe"], "a history book keeps it");
});

test("an Amazon link is filled in from Open Library, with the original title", async () => {
  const env = bookEnv();
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: "https://www.amazon.de/-/en/Kazuo-Ishiguro/dp/3453421604/ref=sr_1_1" })).text();
  assert.match(page, /<h1>Add a book<\/h1>/);
  assert.match(page, /with details from <a href="https:\/\/openlibrary.org\/" rel="noopener">Open Library<\/a>/);
  assert.equal(value(page, "name"), "The Remains of the Day", "not the German edition's title");
  assert.equal(value(page, "url"), "https://www.amazon.de/-/en/Kazuo-Ishiguro/dp/3453421604/ref=sr_1_1");
  assert.equal(value(page, "a:book.author"), "Kazuo Ishiguro");
  assert.equal(value(page, "a:book.year"), "1989");
  assert.match(page, /value="book-genres-historical" checked/);
  assert.doesNotMatch(page, /value="book-genres-history" checked/);
  assert.equal(value(page, "suggest:book.genres") ?? "", "", "headings aren't suggested as genres");
  assert.ok(value(page, "uploaded_image"), "the cover");
  assert.ok(env.SCAN_FETCH.calls.some((u) => u.includes("www.amazon.de")), "Amazon is read first (it gave nothing here)");
  assert.doesNotMatch(page, /couldn&#39;t read that page|couldn't read that page/, "Open Library filled it in: no problem to report");

  // Amazon refusing outright (an error) is no problem either, when Open
  // Library knows the book.
  env.SCAN_FETCH = fakeWeb({ ...PAGES, "https://www.amazon.de/dp/3453421604": { status: 503, body: "busy" } });
  const refused = await (await scan(env, cookie, { url: "https://www.amazon.de/dp/3453421604" })).text();
  assert.equal(value(refused, "a:book.author"), "Kazuo Ishiguro");
  assert.doesNotMatch(refused, /couldn&#39;t read that page|couldn't read that page/);
});

test("an Amazon short link is looked up by the ISBN it leads to", async () => {
  const env = bookEnv();
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: "https://amzn.eu/d/abc123" })).text();
  assert.match(page, /<h1>Add a book<\/h1>/);
  assert.equal(value(page, "name"), "The Remains of the Day");
  assert.equal(value(page, "a:book.author"), "Kazuo Ishiguro");
  assert.match(page, /Open Library<\/a>/);
});

// Amazon sometimes serves its whole page: a translated title, script
// template pieces in <img src>, and the cover as id="landingImage".
const AMAZON_PAGE = html(
  `<title>Was vom Tage übrig blieb: Roman : Ishiguro, Kazuo: Amazon.de: Bücher</title>`,
  `<img src='"+t.image+"' width="400" height="400">
   <img alt="Was vom Tage übrig blieb" src="https://m.media-amazon.example.net/I/51small.jpg" data-old-hires="https://m.media-amazon.example.net/I/61large.jpg" id="landingImage" data-a-image-name="landingImage">
   <p>${LONG_TEXT}</p>`,
);

test("a readable Amazon page: its cover (not a script fragment), Open Library's title and author", async () => {
  const env = makeEnv({ ai: fakeAI({ extract: { category: "book" } }) });
  env.SCAN_FETCH = fakeWeb({
    ...PAGES,
    "https://amzn.eu/d/full": { status: 301, location: "https://www.amazon.de/dp/3453421604?full=1" },
    "https://www.amazon.de/dp/3453421604?full=1": { body: AMAZON_PAGE },
    "https://m.media-amazon.example.net/I/61large.jpg": { type: "image/jpeg", bytes: JPEG },
  });
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: "https://amzn.eu/d/full" })).text();
  assert.equal(value(page, "name"), "The Remains of the Day", "Open Library's original title beats the page title");
  assert.equal(value(page, "a:book.author"), "Kazuo Ishiguro");
  assert.ok(value(page, "uploaded_image"), "the cover was stored");
  assert.ok(env.SCAN_FETCH.calls.includes("https://m.media-amazon.example.net/I/61large.jpg"), "the large cover, from the page");
  assert.ok(!env.SCAN_FETCH.calls.some((u) => u.includes("t.image")), "a script fragment is never fetched");
});

test("if the page's main image can't be fetched, its other photos are tried (Wikipedia's thumbnail)", async () => {
  const wiki = "https://en.wikipedia.example.org/wiki/The_Remains_of_the_Day";
  const env = makeEnv({ ai: fakeAI({ extract: { category: "book", author: "Kazuo Ishiguro" } }) });
  env.SCAN_FETCH = fakeWeb({
    [wiki]: {
      body: html(
        `<title>The Remains of the Day - Wikipedia</title>
         <meta property="og:image" content="https://upload.wikimedia.example.org/original/Remains.jpg">`,
        `<img src="//thumb.wikimedia.example.org/thumb/250px-Remains.jpg" width="250" height="380"><p>${LONG_TEXT}</p>`,
      ),
    },
    "https://upload.wikimedia.example.org/original/Remains.jpg": { type: "image/jpeg", bytes: new Uint8Array(5 * 1024 * 1024) },
    "https://thumb.wikimedia.example.org/thumb/250px-Remains.jpg": { type: "image/jpeg", bytes: JPEG },
  });
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: wiki, category: "book" })).text();
  assert.ok(value(page, "uploaded_image"), "the thumbnail was used");
  assert.doesNotMatch(page, /couldn&#39;t be used|couldn't be used/);
  assert.ok(env.SCAN_FETCH.calls.includes("https://thumb.wikimedia.example.org/thumb/250px-Remains.jpg"));
});

// Amazon's byline (as it serves it), and Open Library's stray record for
// the same ISBN, whose author is "Varios" ("various").
const BYLINE = `<div id="bylineInfo" class="a-section"> English edition by
  <span class="author notFaded"><a class="a-link-normal" href="/-/en/Andy-Weir/e/B00G0WYW92">Andy Weir</a>
  <span class="contribution" spacing="none"><span class="a-color-secondary">(Author), </span></span></span>
  <span class="author notFaded"><a class="a-link-normal" href="/s?field-author=X">Someone Else</a>
  <span class="contribution" spacing="none"><span class="a-color-secondary">(Translator)</span></span></span>
  <span class="a-color-secondary">Format: </span><span>Paperback</span></div>`;

test("Amazon's byline gives the authors (not translators); Open Library's 'Varios' is no author", async () => {
  const { amazonAuthors } = await import("../src/openlibrary.js");
  assert.equal(amazonAuthors(BYLINE), "Andy Weir");
  assert.equal(amazonAuthors("<p>no byline</p>"), "");
  assert.equal(bookFacts({ title: "The Martian", author_name: ["Varios"] }).author, "");
  assert.equal(bookFacts({ title: "X", author_name: ["Various Authors", "Jane Doe"] }).author, "Jane Doe");

  const env = makeEnv({ ai: fakeAI({ extract: { category: "book" } }) });
  env.SCAN_FETCH = fakeWeb({
    ...PAGES,
    "https://amzn.eu/d/martian": { status: 301, location: "https://www.amazon.de/dp/1101905557?ref=share" },
    "https://www.amazon.de/dp/1101905557?ref=share": {
      body: html(`<title>The Martian (Export): A Novel : Weir, Andy: Amazon.de: Books</title>`, `${BYLINE}<p>${LONG_TEXT}</p>`),
    },
    [`${OL_SEARCH}1101905557`]: {
      type: "application/json",
      body: JSON.stringify({ docs: [{ key: "/works/OL29308412W", title: "The Martian", author_name: ["Varios"], first_publish_year: 2014 }] }),
    },
  });
  const cookie = await login(env, "member1@example.com");
  const page = await (await scan(env, cookie, { url: "https://amzn.eu/d/martian" })).text();
  assert.equal(value(page, "name"), "The Martian");
  assert.equal(value(page, "a:book.author"), "Andy Weir", "Amazon's byline, not Open Library's 'Varios'");

  // A direct Amazon link is read too, so its byline counts.
  env.SCAN_FETCH = fakeWeb({
    ...PAGES,
    "https://www.amazon.de/dp/1101905557": { body: html(`<title>The Martian (Export): A Novel : Weir, Andy: Amazon.de: Books</title>`, BYLINE) },
  });
  const direct = await (await scan(env, cookie, { url: "https://www.amazon.de/dp/1101905557", category: "book" })).text();
  assert.equal(value(direct, "a:book.author"), "Andy Weir");
  assert.equal(value(direct, "name"), "The Martian (Export): A Novel".replace(" (Export)", ""), "Open Library doesn't know it here: Amazon's title, tidied");
});

test("an Amazon book Open Library doesn't know, or a Kindle link, leaves the form to the member", async () => {
  const env = bookEnv();
  const cookie = await login(env, "member1@example.com");
  const unknown = await (await scan(env, cookie, { url: "https://www.amazon.com/dp/0000000019", category: "book" })).text();
  assert.match(unknown, /Amazon doesn&#39;t let other sites read its pages, and Open Library doesn&#39;t know this book\./);
  assert.equal(value(unknown, "a:book.author"), "");

  const kindle = await (await scan(env, cookie, { url: "https://www.amazon.de/dp/B0CW1ABCDE" })).text();
  assert.match(kindle, /What kind of thing is it\?/);
  assert.ok(!env.SCAN_FETCH.calls.some((u) => u.includes("B0CW1ABCDE") && u.includes("openlibrary")));
});

// ---- Duplicates ----------------------------------------------------------------------

async function addBook(env, cookie, name, author) {
  return call(env, "/items/new/book", { method: "POST", form: [["name", name], ["a:book.author", author]], cookie });
}

test("authors that share a name may be the same; clearly different ones aren't", () => {
  assert.equal(sameAuthors("Kazuo Ishiguro", "Ishiguro, Kazuo"), true);
  assert.equal(sameAuthors("K. Ishiguro", "Kazuo Ishiguro"), true);
  assert.equal(sameAuthors("Terry Pratchett, Neil Gaiman", "Neil Gaiman"), true);
  assert.equal(sameAuthors("Ali Smith", "Zadie Smith"), true, "in doubt: ask");
  assert.equal(sameAuthors("Kazuo Ishiguro", "Ann Patchett"), false);
  assert.equal(sameAuthors("", "Ann Patchett"), true);
});

test("the duplicate check compares the author too: same title by someone else is a different book", async () => {
  const env = makeEnv();
  const cookie = await login(env, "member1@example.com");
  assert.equal((await addBook(env, cookie, "Atonement", "Ian McEwan")).status, 303);

  const other = await addBook(env, cookie, "Atonement", "Someone Different");
  assert.equal(other.status, 303, "a different author: no question asked");

  const same = await (await addBook(env, cookie, "Atonement", "McEwan, Ian")).text();
  assert.match(same, /Is it already here\?|already/i);
  assert.match(same, /Same name · Same author/);

  // The live hint on the form sends the author too.
  const hint = await (await call(env, "/api/similar?category=book&name=Atonement&author=Ian+McEwan", { cookie })).json();
  assert.equal(hint.results.length, 1, "only Ian McEwan's");
  const none = await (await call(env, "/api/similar?category=book&name=Atonement&author=Nobody+Else", { cookie })).json();
  assert.equal(none.results.length, 0);
  const without = await findSimilar(env, "book", { name: "Atonement" });
  assert.equal(without.length, 2, "without an author, both are offered");
});
