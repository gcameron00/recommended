-- People and conversation (Phase 4): following members, comments on items,
-- and saving items for later. Additive only: the preview database is shared
-- by every branch's Preview.

-- A member follows another. Private: only the follower sees who they follow,
-- and the site shows no follower counts (docs/plan.md, decisions).
CREATE TABLE follows (
  follower_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  followed_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (follower_id, followed_id),
  CHECK (follower_id <> followed_id)
);

CREATE INDEX follows_followed ON follows (followed_id);

-- Comments belong to an item: a flat list, no replies.
CREATE TABLE comments (
  id         TEXT PRIMARY KEY,
  item_id    TEXT NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  member_id  TEXT NOT NULL REFERENCES members (id),
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX comments_item ON comments (item_id, created_at);
CREATE INDEX comments_member ON comments (member_id, created_at);

-- Save for later: a private bookmark, not a recommendation.
CREATE TABLE saves (
  member_id  TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  item_id    TEXT NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (member_id, item_id)
);
