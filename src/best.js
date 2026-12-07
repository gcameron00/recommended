// "Best of <year>": the top items of a year in a few chosen categories, by
// how many members recommended them during that year (docs/plan.md,
// decisions).

// The sections the page shows, in order. Categories are made by
// administrators, so each section finds its category by id or name
// (lower case, letters and digits only); a section with no matching
// category says so and fills in once an administrator adds one.
export const SECTIONS = [
  { title: "TV shows", noun: "TV series", keys: ["tvseries", "tvshow", "tvshows", "tv", "television"] },
  { title: "Books", noun: "Book", keys: ["book", "books"] },
  { title: "Films", noun: "Film", keys: ["film", "films", "movie", "movies"] },
  { title: "Albums", noun: "Album", keys: ["album", "albums"] },
];

export const TOP = 5;

// Hand-picked lists for a year's page, each shown straight after the
// members' ranking of the same section, or instead of it with
// `replaces: true` (docs/plan.md, decisions). TV shows
// link to their Apple TV page (unless an item gives its own `link`
// label), books to Apple Books; `where` says where to
// watch or what it is.
export const PICKS = {
  2026: {
    "TV shows": {
      title: "Kris's picks: TV shows you might have missed",
      link: "Apple TV info",
      replaces: true,
      items: [
        { name: "For All Mankind", where: "On Apple TV", url: "https://tv.apple.com/ch/show/for-all-mankind/umc.cmc.6wsi780sz5tdbqcf11k76mkp7?l=en" },
        { name: "Paradise", where: "On Disney+", url: "https://tv.apple.com/ch/show/paradise/umc.cmc.2f1ozz2p7dwzgj0iikdd4yo70?l=en" },
        { name: "Chad Powers", where: "On Disney+", url: "https://tv.apple.com/ch/show/chad-powers/umc.cmc.7qs9sjvqg51t2gan6kmrd4ea?l=en" },
        // Apple TV has no Swiss page for Arcane, so it links to Netflix.
        { name: "Arcane", where: "On Netflix", url: "https://www.netflix.com/title/81435684", link: "Netflix" },
        { name: "The Pitt", where: "On HBO Max", url: "https://tv.apple.com/ch/show/the-pitt/umc.cmc.1pz1gv66445ky26uvtiqmrjup?l=en" },
      ],
    },
    Books: {
      title: "Kris's picks: books",
      link: "Apple Books",
      items: [
        { name: "The Will of the Many", where: "James Islington", url: "https://books.apple.com/ch/book/the-will-of-the-many/id6443780935" },
        { name: "Dungeon Crawler Carl (series)", where: "Matt Dinniman", url: "https://books.apple.com/us/book-series/dungeon-crawler-carl/id1824243747" },
      ],
    },
  },
};

export const FIRST_YEAR = 2026;

const key = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

// The category for a section, or null.
export function matchCategory(section, categories) {
  return categories.find((c) => section.keys.includes(key(c.id)) || section.keys.includes(key(c.name))) ?? null;
}

// Years the page exists for: FIRST_YEAR to this year.
export function validYear(value, now = new Date()) {
  if (!/^\d{4}$/.test(value)) return null;
  const year = Number(value);
  return year >= FIRST_YEAR && year <= now.getUTCFullYear() ? year : null;
}

// The top items in one category for a year: recommendations made that year
// (UTC), most first; ties go to the most recommended overall, then by name.
export async function topForYear(env, categoryId, year, limit = TOP) {
  const from = `${year}-01-01T00:00:00.000Z`;
  const to = `${year + 1}-01-01T00:00:00.000Z`;
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.name, i.category_id,
            (SELECT count(*) FROM recommendations r
              WHERE r.item_id = i.id AND r.created_at >= ?2 AND r.created_at < ?3) AS year_count,
            (SELECT count(*) FROM recommendations r WHERE r.item_id = i.id) AS rec_count
       FROM items i
      WHERE i.category_id = ?1
        AND EXISTS (SELECT 1 FROM recommendations r
                     WHERE r.item_id = i.id AND r.created_at >= ?2 AND r.created_at < ?3)
      ORDER BY year_count DESC, rec_count DESC, i.name COLLATE NOCASE
      LIMIT ?4`,
  )
    .bind(categoryId, from, to, limit)
    .all();
  return results;
}

// Every section with its category (or null) and its top items.
export async function bestOf(env, categories, year) {
  return Promise.all(
    SECTIONS.map(async (section) => {
      const category = matchCategory(section, categories);
      const items = category ? await topForYear(env, category.id, year) : [];
      return { ...section, category, items };
    }),
  );
}
