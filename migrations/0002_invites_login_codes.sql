-- Invites and one-time login codes (Phase 1).
-- Additive only: the preview database is shared by every branch's Preview.

-- An invite link. Only a hash of the link's token is stored. Single use.
CREATE TABLE invites (
  id          TEXT PRIMARY KEY,
  token_hash  TEXT NOT NULL UNIQUE,
  created_by  TEXT NOT NULL REFERENCES members (id),
  note        TEXT,                                   -- who it's for, for the inviter's reference
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at  TEXT NOT NULL,
  used_by     TEXT REFERENCES members (id),
  used_at     TEXT,
  revoked_at  TEXT
);

CREATE INDEX invites_created_by ON invites (created_by);

-- A one-time code emailed to someone logging in, or joining from an invite.
-- Only a hash of the code is stored. For 'join', the new member is created
-- only once the code proves they own the email address.
CREATE TABLE login_codes (
  id           TEXT PRIMARY KEY,
  email        TEXT NOT NULL COLLATE NOCASE,
  code_hash    TEXT NOT NULL,
  purpose      TEXT NOT NULL CHECK (purpose IN ('login', 'join')),
  invite_id    TEXT REFERENCES invites (id),          -- 'join' only
  display_name TEXT,                                  -- 'join' only
  attempts     INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at   TEXT NOT NULL,
  used_at      TEXT
);

CREATE INDEX login_codes_email ON login_codes (email, created_at);

ALTER TABLE members ADD COLUMN last_login_at TEXT;
