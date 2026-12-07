-- Best of the year picks: a member picks up to 5 items per Best of section
-- (TV shows, books, films, albums) for a year; /best/<year> ranks items by
-- how many members picked them (docs/plan.md, decisions). The limit is
-- checked in code. Additive only: the preview database is shared by every
-- branch's Preview.

CREATE TABLE best_picks (
  member_id  TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  item_id    TEXT NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  year       INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (member_id, year, item_id)
);

CREATE INDEX best_picks_year_item ON best_picks (year, item_id);
