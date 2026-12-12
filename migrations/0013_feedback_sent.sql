-- When each member sent feedback, to limit how often (5 in any 24 hours).
-- Only the time is kept here: the feedback itself goes to the feedback
-- Worker through a Queue (docs/idea.md, "Feedback"). Rows older than a day
-- are deleted whenever someone sends feedback, and with the account.
CREATE TABLE feedback_sent (
  member_id TEXT NOT NULL REFERENCES members(id),
  sent_at TEXT NOT NULL
);

CREATE INDEX feedback_sent_member ON feedback_sent (member_id, sent_at);
