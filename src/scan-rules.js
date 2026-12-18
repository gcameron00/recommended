// What URL scanning knows about each category, in one place: adding a
// category the scanner understands (Film, Album, Wine…) means adding an
// entry here. Categories are found by id; a category made in Admin with no
// entry here is still scanned with the general rules (name, link, image,
// and fields matched by the end of their id: .year, .genres, .website…).
//
// Each entry may have:
//   types, og    schema.org types and Open Graph types that point to it.
//   is           (found) => true for a page of this kind that no schema.org
//                or Open Graph type says so (a shop's Product that is wine).
//   tidyName     (found) => the name for this category's form.
//   not          (found) => true when the page is of this kind but not
//                this category (an EP is a release, not an album), and
//   notWhy       (found) => the reason, shown on the form.
//   aiKeys       the facts that matter most: a page missing any of them
//                gets the AI step (src/ai-fill.js).
//   ai           { fields, prompt }: what the AI step is asked for this
//                category (JSON schema properties, and the prompt's rules).
//   choices      per pick-list (by attribute id): other names for its
//                values, as other sites write them, and whether a page's
//                unmatched values may be offered as suggestions.
//   lookup       an outside source that fills blanks: { source, idFrom,
//                tidyUrl, readFirst, wants, fill, problem }. idFrom finds
//                an id in a link (IMDb, Amazon), which is looked up before
//                the page is read, unless readFirst says the page may help;
//                fill(env, found, { id, html }) fills the blanks and returns
//                { used, log }. unknownType: what a link the source
//                doesn't know most likely is (a schema.org type).

import * as tvmaze from "./tvmaze.js";
import * as openlibrary from "./openlibrary.js";
import * as wikipedia from "./wikipedia.js";
import { wineName } from "./wine-name.js";

const fold = (s) =>
  String(s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const blank = (v) => v == null || v === "" || (Array.isArray(v) && !v.length);

// ---- TV series: TVmaze ------------------------------------------------------------

const TV_FIELDS = ["year", "genres", "seasons", "status", "image"];

// Fills the blanks in `found` from a TVmaze show. Returns true if it did.
function fillFromShow(found, show) {
  const tv = tvmaze.showFacts(show);
  let used = false;
  // A translated title gives way to the original one, when TVmaze confirms
  // it: "Slow Horses – Ein Fall für Jackson Lamb" becomes "Slow Horses".
  if (found.altName && fold(found.altName) === fold(tv.name) && fold(found.name) !== fold(tv.name)) {
    found.name = found.altName;
    used = true;
  }
  for (const key of ["name", ...TV_FIELDS, "imageFallback"]) {
    // TVmaze's structured data beats what AI read from the page.
    if ((blank(found[key]) || found.aiKeys.has(key)) && !blank(tv[key])) {
      found[key] = tv[key];
      found.aiKeys.delete(key);
      if (key !== "imageFallback") used = true;
    }
  }
  if (!found.types.includes("TVSeries")) found.types.push("TVSeries");
  return used;
}

const tvLookup = {
  source: "TVmaze",
  sourceUrl: "https://www.tvmaze.com/",
  idFrom: tvmaze.imdbIdFrom,
  tidyUrl: (id) => `https://www.imdb.com/title/${id}/`,
  problem: "IMDb doesn't let other sites read its pages, and TVmaze (which knows only TV series) doesn't know this one, so it's probably a film.",
  // What a link it doesn't know most likely is.
  unknownType: "Movie",
  // A series page (or one the member or AI says is a series) with gaps.
  wants: (found, { categoryId, id }) =>
    (categoryId === "tv-series" || found.aiCategory === "tv-series" || found.types.includes("TVSeries") || found.ogType === "video.tv_show" || !!id) &&
    TV_FIELDS.some((k) => blank(found[k]) || found.aiKeys.has(k)),
  // By the IMDb id (from the link, or the page), or else by exact name or
  // the page's original title.
  async fill(env, found, { id, html = "" }) {
    const imdb = id ?? tvmaze.imdbIdInPage(html);
    let show = imdb ? await tvmaze.byImdb(env, imdb).catch(() => null) : null;
    for (const name of [found.name, found.altName]) {
      if (show || !name) continue;
      show = await tvmaze.byName(env, name, found.year).catch(() => null);
    }
    return { used: !!show && fillFromShow(found, show), log: `${show ? "found" : "not found"}${imdb ? " by IMDb id" : found.name ? " by name" : ""}` };
  },
};

// ---- Books: Open Library, for Amazon links -------------------------------------

const BOOK_FIELDS = ["name", "author", "year", "genres", "image", "imageFallback"];

const bookLookup = {
  source: "Open Library",
  sourceUrl: "https://openlibrary.org/",
  idFrom: openlibrary.isbnFromAmazon,
  tidyUrl: null,
  // Amazon sometimes serves its page and sometimes refuses: when it serves
  // it, its byline names the authors (Open Library's can be wrong, such as
  // "Varios"), so the page is read first.
  readFirst: true,
  problem: "Amazon doesn't let other sites read its pages, and Open Library doesn't know this book.",
  // Only for Amazon links, whose pages have no structured details: outside
  // lookups are not used to add detail to pages that have them.
  wants: (found, { id }) => !!id && !found.nameFromData,
  async fill(env, found, { id, html = "" }) {
    // The authors as Amazon lists them, translators left out.
    const byline = openlibrary.amazonAuthors(html);
    if (byline && (blank(found.author) || found.aiKeys.has("author"))) {
      found.author = byline;
      found.aiKeys.delete("author");
    }
    const doc = await openlibrary.byIsbn(env, id).catch(() => null);
    if (!doc) {
      // Amazon's title: "The Martian (Export): A Novel : Weir, Andy: Amazon.de: Books".
      if (byline && !found.nameFromData) found.name = found.name.split(" : ")[0].replace(/\s*\((?:Export|[^)]*edition)\)/i, "").trim();
      return { used: false, log: "not found" };
    }
    const book = openlibrary.bookFacts(doc);
    for (const key of BOOK_FIELDS) {
      // The work's title is the original title: it beats a title-only name.
      if ((blank(found[key]) || found.aiKeys.has(key) || (key === "name" && !found.nameFromData)) && !blank(book[key])) {
        found[key] = book[key];
        found.aiKeys.delete(key);
      }
    }
    found.nameFromData = true;
    if (!found.types.includes("Book")) found.types.push("Book");
    return { used: true, log: "found" };
  },
};

// ---- Films: Letterboxd's address ------------------------------------------------

const SMALL_WORDS = new Set(["a", "an", "the", "and", "or", "of", "in", "on", "at", "to", "for", "with", "from", "by"]);

// A Letterboxd film address names the film: /film/the-remains-of-the-day/,
// and a year when names clash (/film/dune-2021/). Returns the slug or null.
export function letterboxdSlug(href) {
  try {
    const url = new URL(href);
    if (!/^(www\.)?letterboxd\.com$/.test(url.hostname) && url.hostname !== "boxd.it") return null;
    return /^\/film\/([a-z0-9-]{1,120})\/?/.exec(url.pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

// "the-remains-of-the-day" → "The Remains of the Day"; "dune-2021" →
// "Dune", 2021. Only a starting point: the member checks it.
export function fromSlug(slug) {
  const words = slug.split("-").filter(Boolean);
  const year = words.length > 1 && /^(18|19|20)\d\d$/.test(words.at(-1)) ? words.pop() : "";
  const name = words.map((w, i) => (i > 0 && SMALL_WORDS.has(w) ? w : w[0].toUpperCase() + w.slice(1))).join(" ");
  return { name, year };
}

// Letterboxd refuses Cloudflare's servers (a challenge page). Its address
// still gives the name (and often the year), and Wikipedia's summary of the
// film gives the poster, director and year.
const FILM_FIELDS = ["year", "director", "image", "imageFallback"];

const letterboxdLookup = {
  source: "Wikipedia",
  sourceUrl: "https://en.wikipedia.org/",
  idFrom: letterboxdSlug,
  tidyUrl: null,
  readFirst: true,
  problem: "Letterboxd didn't let the site read its page, and Wikipedia doesn't know this film, so only the name (from the link) is filled in.",
  wants: (found, { id }) => !!id && !found.name,
  async fill(env, found, { id }) {
    const { name, year } = fromSlug(id);
    found.name = name;
    if (!found.year) found.year = year;
    if (!found.types.includes("Movie")) found.types.push("Movie");
    const film = await wikipedia.film(env, name, year).catch(() => null);
    if (!film) return { used: false, log: "from link; not on Wikipedia" };
    // Wikipedia's title has the right capitals and punctuation ("Amélie").
    if (film.name) found.name = film.name;
    for (const key of FILM_FIELDS) if (blank(found[key]) && !blank(film[key])) found[key] = film[key];
    return { used: true, log: "from link; found on Wikipedia" };
  },
};

// ---- The rules -----------------------------------------------------------------

export const RULES = {
  restaurant: {
    types: ["Restaurant", "FoodEstablishment", "CafeOrCoffeeShop", "BarOrPub", "Bakery", "FastFoodRestaurant", "IceCreamShop", "Brewery", "Distillery"],
    og: ["restaurant.restaurant", "restaurant"],
    aiKeys: ["address", "cuisines", "hours"],
    ai: {
      fields: {
        address: { type: "string" },
        phone: { type: "string" },
        website: { type: "string" },
        opening_hours: { type: "string" },
        cuisine: { type: "array", items: { type: "string" } },
        dietary: { type: "array", items: { type: "string" } },
        booking_advised: { type: "string", enum: ["yes", "no", "unknown"] },
      },
      prompt: `- address: the street address of the place itself (street and number, postcode, town). Empty if not given.
- phone: the place's own phone number, preferably for reservations, as written.
- website: only if the page links to the place's own site and it is not this page.
- opening_hours: short, in English, for example "Mon–Sat 12:00–14:00, 18:00–23:00; Sun 18:00–23:00".
- booking_advised: "yes" only if the page says to book or reserve; "unknown" otherwise.`,
    },
    choices: {
      // German names: sites serve Swiss visitors in German.
      "restaurant.cuisine": {
        aliases: {
          italienisch: "italian", schweizerisch: "swiss", franzosisch: "french", spanisch: "spanish", griechisch: "greek", indisch: "indian",
          chinesisch: "chinese", japanisch: "japanese", koreanisch: "korean", mexikanisch: "mexican", amerikanisch: "american", britisch: "british",
          "fisch meeresfruchte": "seafood", meeresfruchte: "seafood",
        },
      },
    },
  },

  "tv-series": {
    types: ["TVSeries", "TVSeason"],
    og: ["video.tv_show"],
    aiKeys: ["year", "genres"],
    ai: {
      fields: {
        year: { type: "string" },
        seasons: { type: "string" },
        status: { type: "string", enum: ["ongoing", "ended", "unknown"] },
        genres: { type: "array", items: { type: "string" } },
      },
      prompt: `- year: for a TV series or film, the year it first aired or was released (four digits).
- seasons (a number), status: for TV series only.`,
    },
    choices: {
      // Screen genres, shared with films.
      "screen.genres": {
        aliases: {
          history: "historical", "sci fi": "science fiction", scifi: "science fiction", krimi: "crime", komodie: "comedy",
          dokumentation: "documentary", dokumentarfilm: "documentary", geschichte: "historical", historie: "historical", romantik: "romance",
          liebesfilm: "romance", abenteuer: "action", "reality tv": "reality", zeichentrick: "animation",
          "mystery thriller": "thriller", "science fiction fantasy": "science fiction", "kids family": "family",
          "kinder familie": "family", familie: "family", kinderfilm: "family", "war military": "war", "krieg militar": "war",
          krieg: "war", kriegsfilm: "war", "action adventure": "action", "romantic comedy": "romance",
        },
      },
      "tv-series.status": { aliases: { running: "ongoing", "returning series": "ongoing" } },
    },
    lookup: tvLookup,
  },

  film: {
    types: ["Movie"],
    og: ["video.movie"],
    aiKeys: ["year", "genres", "director"],
    ai: {
      fields: { director: { type: "string" } },
      prompt: `- director: for a film, its director's full name; several directors separated by commas.`,
    },
    // Genres are Screen genres, shared with TV Series (their other names
    // are with TV Series above).
    lookup: letterboxdLookup,
  },

  album: {
    types: ["MusicAlbum"],
    og: ["music.album"],
    // EPs and singles aren't albums (live albums are).
    not: (found) => !!found.release,
    notWhy: (found) => `It's ${found.release === "EP" ? "an EP" : "a single"}, not an album, so Album isn't suggested: only albums can be recommended.`,
    aiKeys: ["artist", "year", "genres"],
    ai: {
      fields: { artist: { type: "string" } },
      prompt: `- artist: for a music album, the band or artist; several separated by commas.
- year: for a music album, the year it was first released. If the page is for a remaster, reissue or deluxe edition and mentions the original release year, give that.`,
    },
    choices: {
      "album.genres": {
        // Apple Music lists many sub-genres ("Arena Rock", "Soft Rock") and
        // "Music" itself: only those that match a genre are used.
        suggest: false,
        aliases: {
          "hard rock": "rock", "soft rock": "rock", "arena rock": "rock", "prog rock": "rock", "prog rock art rock": "rock",
          "art rock": "rock", "classic rock": "rock", "rock roll": "rock", "psychedelic": "rock", "rock and roll": "rock",
          "rock n roll": "rock", "roots rock": "rock", "progressive rock": "rock", "alternative rock": "indie",
          alternative: "indie", "indie rock": "indie", "indie pop": "indie", "alternativ": "indie",
          "pop rock": "pop", "adult contemporary": "pop", "synth pop": "pop", "dance pop": "pop", "k pop": "pop",
          dance: "electronic", "elektronische musik": "electronic", elektronisch: "electronic", house: "electronic",
          techno: "electronic", ambient: "electronic", electronica: "electronic",
          rap: "hip-hop", "hip hop rap": "hip-hop", "hip hop": "hip-hop",
          soul: "soul and r&b", "r b": "soul and r&b", rnb: "soul and r&b", "r b soul": "soul and r&b", funk: "soul and r&b",
          motown: "soul and r&b", "neo soul": "soul and r&b",
          klassik: "classical", "classical music": "classical", opera: "classical", oper: "classical",
          "singer songwriter": "folk", "folk rock": "folk", americana: "country", "alternative country": "country",
          "heavy metal": "metal", "hard rock metal": "metal", "punk rock": "punk", "post punk": "punk",
          "reggae dancehall": "reggae", ska: "reggae", "world music": "world", weltmusik: "world", latin: "world",
          afrobeat: "world", "soundtracks": "soundtrack", filmmusik: "soundtrack", "original score": "soundtrack",
          "vocal jazz": "jazz", "smooth jazz": "jazz", bebop: "jazz", "contemporary jazz": "jazz",
        },
      },
    },
  },

  wine: {
    // Shops mark wines as a schema.org Product, which doesn't say it's
    // wine: a wine type on the page (a property or the shop's category)
    // does. Otherwise the AI step suggests Wine from the page's text.
    types: [],
    og: [],
    is: (found) => !!found.wineType,
    tidyName: (found) => wineName(found.name, found.producer),
    aiKeys: ["producer", "wineType", "country"],
    ai: {
      fields: {
        producer: { type: "string" },
        wine_type: { type: "string", enum: ["red", "white", "rosé", "sparkling", "sweet", "fortified", "orange", "unknown"] },
        country: { type: "string" },
      },
      prompt: `- producer: for a wine, the winery or producer (not the shop, importer or region).
- wine_type: for a wine: red, white, rosé, sparkling (champagne, prosecco, cava…), sweet (dessert wine), fortified (port, sherry, madeira) or orange; "unknown" otherwise.
- country: for a wine, the country it comes from, in English.`,
    },
    choices: {
      // German, French and Italian names: shops serve Swiss visitors in all
      // three. Unmatched values aren't suggested.
      "wine.type": {
        suggest: false,
        aliases: {
          rotwein: "red", rotweine: "red", rouge: "red", "vin rouge": "red", "vins rouges": "red", rosso: "red", "vino rosso": "red",
          tinto: "red", "vino tinto": "red", "red wine": "red", "red wines": "red", reds: "red",
          weisswein: "white", weissweine: "white", blanc: "white", "vin blanc": "white", "vins blancs": "white", bianco: "white",
          "vino bianco": "white", blanco: "white", "white wine": "white", "white wines": "white", whites: "white",
          rose: "rose", rosewein: "rose", roseweine: "rose", "vin rose": "rose", "vins roses": "rose", rosato: "rose", rosado: "rose",
          "rose wine": "rose",
          schaumwein: "sparkling", schaumweine: "sparkling", champagner: "sparkling", champagne: "sparkling",
          "champagner schaumweine": "sparkling", "champagner schaumwein": "sparkling", "champagne vins mousseux": "sparkling",
          mousseux: "sparkling", "vin mousseux": "sparkling", "vins mousseux": "sparkling", prosecco: "sparkling", cava: "sparkling",
          cremant: "sparkling", spumante: "sparkling", franciacorta: "sparkling", sekt: "sparkling", "sparkling wine": "sparkling",
          "wein champagner": "sparkling",
          susswein: "sweet", suessweine: "sweet", sussweine: "sweet", dessertwein: "sweet", dessertweine: "sweet", liquoreux: "sweet",
          "vin doux": "sweet", "vins doux": "sweet", "vin liquoreux": "sweet", "dessert wine": "sweet", "vino dolce": "sweet",
          likorwein: "fortified", likorweine: "fortified", "sherry port likorweine": "fortified", port: "fortified",
          portwein: "fortified", sherry: "fortified", madeira: "fortified", porto: "fortified", "vin mute": "fortified",
          "fortified wine": "fortified",
          orangewein: "orange", "orange wine": "orange", "vin orange": "orange", "vino orange": "orange",
        },
      },
      "wine.country": {
        suggest: false,
        aliases: {
          schweiz: "switzerland", suisse: "switzerland", svizzera: "switzerland", frankreich: "france", italien: "italy",
          italie: "italy", italia: "italy", spanien: "spain", espagne: "spain", espana: "spain", spagna: "spain",
          portogallo: "portugal", deutschland: "germany", allemagne: "germany", germania: "germany", osterreich: "austria",
          autriche: "austria", austria: "austria", sudafrika: "south africa", "afrique du sud": "south africa",
          sudafrica: "south africa", australien: "australia", australie: "australia", neuseeland: "new zealand",
          "nouvelle zelande": "new zealand", "nuova zelanda": "new zealand", "united states": "usa", "vereinigte staaten": "usa",
          "etats unis": "usa", "stati uniti": "usa", us: "usa", kalifornien: "usa", california: "usa", californie: "usa",
          argentinien: "argentina", argentine: "argentina", chili: "chile", cile: "chile",
        },
      },
    },
  },

  book: {
    types: ["Book"],
    // Open Graph's own type is "book"; Goodreads writes "books.book".
    og: ["book", "books.book"],
    aiKeys: ["author", "year", "genres"],
    ai: {
      fields: {
        author: { type: "string" },
        series: { type: "string" },
        year: { type: "string" },
        genres: { type: "array", items: { type: "string" } },
      },
      prompt: `- author: for a book, its author's full name; several authors separated by commas. Not translators or illustrators.
- series: for a book that is part of a series, the series' name only (no number). Empty otherwise.
- year: for a book, the year it was first published if the page says so, otherwise the year of this edition.`,
    },
    choices: {
      "book.genres": {
        // A page's genres and subjects are often long lists of headings
        // ("Large type books", "Book Club"): only those that match a genre
        // are used, and the rest aren't suggested as new genres.
        suggest: false,
        aliases: {
          literary: "literary fiction", "literary fiction": "literary fiction", "contemporary fiction": "literary fiction",
          crime: "crime and thriller", thriller: "crime and thriller", thrillers: "crime and thriller", mystery: "crime and thriller",
          mysteries: "crime and thriller", "mystery thriller": "crime and thriller", "crime fiction": "crime and thriller",
          "detective and mystery stories": "crime and thriller", suspense: "crime and thriller", "psychological thriller": "crime and thriller",
          krimi: "crime and thriller", krimis: "crime and thriller", kriminalroman: "crime and thriller",
          "krimis thriller": "crime and thriller", "krimi thriller": "crime and thriller",
          "sci fi": "science fiction", scifi: "science fiction", "science fiction fantasy": "science fiction",
          "fantasy fiction": "fantasy", "epic fantasy": "fantasy", "high fantasy": "fantasy",
          "historical fiction": "historical", "fiction historical": "historical", "fiction historical general": "historical",
          "historischer roman": "historical", "historische romane": "historical",
          biography: "biography and memoir", biographies: "biography and memoir", memoir: "biography and memoir",
          memoirs: "biography and memoir", autobiography: "biography and memoir", "biography memoir": "biography and memoir",
          "biography autobiography": "biography and memoir", biografie: "biography and memoir", biographie: "biography and memoir",
          autobiografie: "biography and memoir", geschichte: "history", "world history": "history",
          "popular science": "science", wissenschaft: "science", naturwissenschaften: "science",
          "travel writing": "travel", reiseberichte: "travel", reisen: "travel",
        },
      },
    },
    lookup: bookLookup,
  },
};

// schema.org types that point to some category.
export const KNOWN_TYPES = new Set(Object.values(RULES).flatMap((r) => r.types ?? []));

// The rules for a pick-list, wherever it is used (Screen genres are
// shared): { aliases, suggest }.
export function choiceRules(attributeId) {
  for (const r of Object.values(RULES)) {
    const c = r.choices?.[attributeId];
    if (c) return { aliases: c.aliases ?? {}, suggest: c.suggest !== false };
  }
  return { aliases: {}, suggest: true };
}

// The categories with an outside lookup, with their rules.
export const LOOKUPS = Object.entries(RULES)
  .filter(([, r]) => r.lookup)
  .map(([categoryId, r]) => ({ categoryId, ...r.lookup }));
