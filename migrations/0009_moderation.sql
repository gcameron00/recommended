-- Moderation, part 1 (Phase 6): flags and the audit log. Additive only: the
-- preview database is shared by every branch's Preview.

-- A member's flag on an item, a recommendation or a comment, with a reason
-- from docs/idea.md (Moderation). A flag belongs to the content, not to a
-- category: the category is looked up through item_id when the flag is
-- shown, so a flag follows its item if the item moves.
--
-- target_id is the item's id, the comment's id, or for a recommendation the
-- recommender's member id (a recommendation is one member on one item).
-- author_id is who wrote the flagged content, so no one acts on a flag
-- about their own content.
CREATE TABLE flags (
  id          TEXT PRIMARY KEY,
  target_type TEXT NOT NULL CHECK (target_type IN ('item', 'recommendation', 'comment')),
  target_id   TEXT NOT NULL,
  item_id     TEXT NOT NULL,
  author_id   TEXT NOT NULL REFERENCES members (id),
  reason      TEXT NOT NULL CHECK (reason IN ('spam', 'wrong', 'offensive', 'expired')),
  note        TEXT,
  flagged_by  TEXT NOT NULL REFERENCES members (id),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  -- open, then dismissed (no action needed: a written justification is
  -- required) or resolved (dealt with).
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'resolved')),
  closed_by   TEXT REFERENCES members (id),
  closed_at   TEXT,
  closing_note TEXT
);

CREATE INDEX flags_open ON flags (status, created_at);
CREATE INDEX flags_target ON flags (target_type, target_id, item_id);
CREATE INDEX flags_flagged_by ON flags (flagged_by, created_at);
-- One open flag per member per piece of content.
CREATE UNIQUE INDEX flags_one_open ON flags (target_type, target_id, item_id, flagged_by) WHERE status = 'open';

-- Every moderator and administrator action, visible to administrators.
-- Rows are only ever added. target_* say what the action was on; member_id
-- is the member it concerns (the content's author, or the member whose role
-- changed); note is the justification or reason given.
CREATE TABLE moderation_log (
  id          TEXT PRIMARY KEY,
  actor_id    TEXT NOT NULL REFERENCES members (id),
  action      TEXT NOT NULL,
  target_type TEXT,
  target_id   TEXT,
  item_id     TEXT,
  member_id   TEXT REFERENCES members (id),
  note        TEXT,
  details     TEXT,                                  -- JSON, if any
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX moderation_log_created ON moderation_log (created_at);
CREATE INDEX moderation_log_actor ON moderation_log (actor_id, created_at);
CREATE INDEX moderation_log_member ON moderation_log (member_id, created_at);
