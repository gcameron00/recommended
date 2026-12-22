-- When each member used something that costs money to run (reading a link,
-- uploading an image: both can call AI), to limit how often in any 24 hours
-- (src/allowance.js). Only the kind and the time are kept, for a day: older
-- rows are deleted whenever someone uses one, and with the account.
CREATE TABLE daily_actions (
  member_id TEXT NOT NULL REFERENCES members (id),
  kind      TEXT NOT NULL CHECK (kind IN ('scan', 'upload')),
  used_at   TEXT NOT NULL
);

CREATE INDEX daily_actions_member ON daily_actions (member_id, kind, used_at);
CREATE INDEX daily_actions_used ON daily_actions (used_at);
