-- Uploaded images (Phase 2, part 3): items' main images and profile photos.
-- The files live in R2 (IMAGES binding); this table records who uploaded
-- what, and the review state. Additive only: the preview database is shared
-- by every branch's Preview.

CREATE TABLE images (
  id            TEXT PRIMARY KEY,
  r2_key        TEXT UNIQUE,                         -- null once removed or if rejected at upload
  content_type  TEXT NOT NULL,
  bytes         INTEGER NOT NULL,
  uploaded_by   TEXT NOT NULL REFERENCES members (id),
  -- approved: visible to all. pending: waiting for a moderator, visible to
  -- the uploader and moderators. rejected: refused (at upload by the AI
  -- check, or by a moderator). removed: replaced or deleted by the member.
  status        TEXT NOT NULL CHECK (status IN ('approved', 'pending', 'rejected', 'removed')),
  -- Why it was held or rejected: new_member, ai_doubtful, ai_unavailable,
  -- ai_blocked, moderator.
  reason        TEXT,
  check_result  TEXT,                                -- the AI check's probabilities, as JSON
  reviewed_by   TEXT REFERENCES members (id),
  reviewed_at   TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX images_status ON images (status, created_at);
CREATE INDEX images_uploaded_by ON images (uploaded_by);

ALTER TABLE items ADD COLUMN image_id TEXT REFERENCES images (id);
ALTER TABLE members ADD COLUMN photo_id TEXT REFERENCES images (id);
