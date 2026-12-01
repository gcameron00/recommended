-- Categories, attribute groups, attributes, pick-list values and items
-- (Phase 2). See docs/idea.md, "Categories".
-- Additive only: the preview database is shared by every branch's Preview.

-- A reusable bundle of attributes (Place, Business, Screen), mixed into
-- categories.
CREATE TABLE attribute_groups (
  id          TEXT PRIMARY KEY,                      -- slug, e.g. 'place'
  name        TEXT NOT NULL,
  description TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- A kind of thing that can be recommended (Restaurant, TV Series).
CREATE TABLE categories (
  id          TEXT PRIMARY KEY,                      -- slug, e.g. 'restaurant'
  name        TEXT NOT NULL,
  description TEXT,
  position    INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Which groups a category is made of, in display order.
CREATE TABLE category_groups (
  category_id TEXT NOT NULL REFERENCES categories (id),
  group_id    TEXT NOT NULL REFERENCES attribute_groups (id),
  position    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (category_id, group_id)
);

-- An attribute belongs to exactly one group or one category (a category's
-- own attributes). Archived attributes are hidden, never deleted, so item
-- values survive.
CREATE TABLE attributes (
  id          TEXT PRIMARY KEY,                      -- '<owner>.<key>', e.g. 'place.location'
  group_id    TEXT REFERENCES attribute_groups (id),
  category_id TEXT REFERENCES categories (id),
  label       TEXT NOT NULL,
  type        TEXT NOT NULL CHECK (type IN
                ('text', 'long_text', 'number', 'boolean', 'date', 'datetime',
                 'duration', 'location', 'choice', 'link')),
  multiple    INTEGER NOT NULL DEFAULT 0,            -- choice: several values allowed
  derived     INTEGER NOT NULL DEFAULT 0,            -- set by the site, never typed
  help        TEXT,
  position    INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK ((group_id IS NULL) <> (category_id IS NULL))
);

CREATE INDEX attributes_group ON attributes (group_id);
CREATE INDEX attributes_category ON attributes (category_id);

-- Per category, per attribute (its own or from a group): required, and
-- searchable/filterable. No row means optional and not searchable.
CREATE TABLE category_attribute_settings (
  category_id  TEXT NOT NULL REFERENCES categories (id),
  attribute_id TEXT NOT NULL REFERENCES attributes (id),
  required     INTEGER NOT NULL DEFAULT 0,
  searchable   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (category_id, attribute_id)
);

-- Values of a pick-list attribute. Members' suggestions arrive as
-- 'suggested' and become 'approved' or 'rejected' (a later step).
CREATE TABLE choice_values (
  id           TEXT PRIMARY KEY,
  attribute_id TEXT NOT NULL REFERENCES attributes (id),
  label        TEXT NOT NULL,
  position     INTEGER NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'suggested', 'rejected')),
  suggested_by TEXT REFERENCES members (id),
  archived_at  TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE UNIQUE INDEX choice_values_label ON choice_values (attribute_id, label COLLATE NOCASE);

-- The thing itself. Each exists once; members' recommendations of it come
-- in Phase 3.
CREATE TABLE items (
  id          TEXT PRIMARY KEY,
  category_id TEXT NOT NULL REFERENCES categories (id),
  name        TEXT NOT NULL,
  url         TEXT,
  created_by  TEXT NOT NULL REFERENCES members (id),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX items_category ON items (category_id, created_at);

-- One value per item per attribute. Stored as text: numbers and dates as
-- written, yes/no as '1'/'0', a single choice as its id, several choices as a
-- JSON array of ids, a location as JSON ({"address": ...}).
CREATE TABLE item_values (
  item_id      TEXT NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  attribute_id TEXT NOT NULL REFERENCES attributes (id),
  value        TEXT NOT NULL,
  PRIMARY KEY (item_id, attribute_id)
);

CREATE INDEX item_values_attribute ON item_values (attribute_id, value);
