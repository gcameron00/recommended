-- Members, login sessions and site settings.
-- Migrations must be additive: the preview database is shared by every
-- branch's Preview (see docs/plan.md, "Previews replicate production").

-- A member of the site. Visitors have no row; moderators and administrators
-- are members with a different role.
CREATE TABLE members (
  id              TEXT PRIMARY KEY,                 -- random id, e.g. a UUID
  email           TEXT NOT NULL UNIQUE COLLATE NOCASE, -- private, used to log in
  display_name    TEXT NOT NULL,
  bio             TEXT,
  photo_key       TEXT,                             -- R2 object key, later
  role            TEXT NOT NULL DEFAULT 'member'
                  CHECK (role IN ('member', 'moderator', 'admin')),
  status          TEXT NOT NULL DEFAULT 'active'
                  CHECK (status IN ('active', 'suspended')),
  suspended_until TEXT,                             -- ISO 8601, null = indefinite
  invited_by      TEXT REFERENCES members (id),     -- who invited whom
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX members_invited_by ON members (invited_by);

-- A logged-in session. Only a hash of the session token is stored, so a
-- leaked database does not give anyone a working session.
CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,
  member_id    TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at   TEXT NOT NULL
);

CREATE INDEX sessions_member ON sessions (member_id);

-- Site-wide settings that administrators can change.
CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- New-member posting limit (docs/idea.md, Membership): how long it lasts and
-- how many posts a day it allows. Administrators change these later.
INSERT INTO settings (key, value) VALUES
  ('new_member_period_days', '14'),
  ('new_member_daily_posts', '5');
