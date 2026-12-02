-- Recommendations (Phase 3): a member's endorsement of an item, with an
-- optional note on why. One per member per item (docs/plan.md, decisions);
-- withdrawing deletes it. Additive only: the preview database is shared by
-- every branch's Preview.

CREATE TABLE recommendations (
  item_id    TEXT NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  member_id  TEXT NOT NULL REFERENCES members (id),
  note       TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (item_id, member_id)
);

CREATE INDEX recommendations_member ON recommendations (member_id, created_at);
CREATE INDEX recommendations_created ON recommendations (created_at);

-- Adding an item counts as recommending it: items added before this
-- migration get their creator's recommendation.
INSERT OR IGNORE INTO recommendations (item_id, member_id, created_at, updated_at)
  SELECT id, created_by, created_at, created_at FROM items;
