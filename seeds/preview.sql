-- Fake data for the PREVIEW database only, so a reviewer has something to
-- look at. Never run this against production, and never copy production
-- data in here.
--
-- Runs on every Preview build after migrations, so it must be safe to run
-- again: use INSERT OR IGNORE with fixed ids. Only reference tables that
-- exist in migrations/ on main and on every open branch.
-- Email addresses use the reserved example.com domain, except the reviewer,
-- whose address is the only one Previews can really email (forwarded to the
-- reviewer's inbox by Email Routing). Log in as the reviewer to get a real
-- email; log in as anyone else to see the code on screen.

INSERT OR IGNORE INTO members (id, email, display_name, bio, role, invited_by, created_at) VALUES
  ('seed-admin',     'admin@example.com',     'Ada (admin)',     'Seed administrator for Previews.', 'admin',     NULL,         '2026-11-01T09:00:00.000Z'),
  ('seed-moderator', 'moderator@example.com', 'Mo (moderator)',  'Looks after restaurants.',         'moderator', 'seed-admin', '2026-11-02T09:00:00.000Z'),
  ('seed-member-1',  'member1@example.com',   'Sam',             'Mostly TV.',                       'member',    'seed-admin', '2026-11-03T09:00:00.000Z'),
  ('seed-member-2',  'member2@example.com',   'Robin',           NULL,                               'member',    'seed-member-1', '2026-11-20T09:00:00.000Z'),
  ('seed-reviewer',  'review@goodshout.club', 'Reviewer (admin)', 'Real inbox for testing Preview emails.', 'admin', NULL, '2026-11-01T08:00:00.000Z');
