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

INSERT INTO members (id, email, display_name, bio, role, invited_by, created_at) VALUES
  ('seed-admin',     'admin@example.com',     'Ada (admin)',     'Seed administrator for Previews.', 'admin',     NULL,         '2026-11-01T09:00:00.000Z'),
  ('seed-moderator', 'moderator@example.com', 'Mo (moderator)',  'Looks after restaurants.',         'moderator', 'seed-admin', '2026-11-02T09:00:00.000Z'),
  ('seed-member-1',  'member1@example.com',   'Sam',             'Mostly TV.',                       'member',    'seed-admin', '2026-11-03T09:00:00.000Z'),
  ('seed-member-2',  'member2@example.com',   'Robin',           NULL,                               'member',    'seed-member-1', '2026-11-20T09:00:00.000Z'),
  ('seed-reviewer',  'review@goodshout.club', 'Reviewer (admin)', 'Real inbox for testing Preview emails.', 'admin', NULL, '2026-11-01T08:00:00.000Z')
  -- A seed member whose account was deleted in a Preview comes back on the
  -- next build (their recommendations etc. are re-added below). Others are
  -- left as reviewers changed them.
  ON CONFLICT (id) DO UPDATE SET email = excluded.email, display_name = excluded.display_name, bio = excluded.bio,
    role = excluded.role, invited_by = excluded.invited_by, deleted_at = NULL
  WHERE members.deleted_at IS NOT NULL;

-- Sample items (fictional), using the launch categories from migrations
-- 0003/0004, Book from 0014, Film from 0015, Album from 0016 and Wine from 0017.
INSERT OR IGNORE INTO items (id, category_id, name, url, created_by, created_at, updated_at) VALUES
  ('seed-item-trattoria', 'restaurant', 'Trattoria Esempio (sample)', NULL, 'seed-member-1', '2026-11-10T12:00:00.000Z', '2026-11-10T12:00:00.000Z'),
  ('seed-item-stuebli',   'restaurant', 'Bergstübli Muster (sample)', NULL, 'seed-admin',    '2026-11-12T12:00:00.000Z', '2026-11-12T12:00:00.000Z'),
  ('seed-item-detective', 'tv-series',  'The Sample Detective (sample)', NULL, 'seed-member-2', '2026-11-15T12:00:00.000Z', '2026-11-15T12:00:00.000Z'),
  ('seed-item-novel',     'book',       'A Sample Novel (sample)',     NULL, 'seed-reviewer', '2026-11-18T12:00:00.000Z', '2026-11-18T12:00:00.000Z'),
  ('seed-item-film',      'film',       'A Sample Film (sample)',      NULL, 'seed-reviewer', '2026-11-22T12:00:00.000Z', '2026-11-22T12:00:00.000Z'),
  ('seed-item-album',     'album',      'A Sample Album (sample)',     NULL, 'seed-reviewer', '2026-11-24T12:00:00.000Z', '2026-11-24T12:00:00.000Z'),
  ('seed-item-wine',      'wine',       'A Sample Wine (sample)',      NULL, 'seed-reviewer', '2026-11-26T12:00:00.000Z', '2026-11-26T12:00:00.000Z');

INSERT OR IGNORE INTO item_values (item_id, attribute_id, value) VALUES
  ('seed-item-trattoria', 'place.location', '{"address":"Musterstrasse 1, 4051 Basel"}'),
  ('seed-item-trattoria', 'business.opening_hours', 'Tue–Sat, lunch and dinner'),
  ('seed-item-trattoria', 'restaurant.cuisine', '["cuisine-italian","cuisine-pizza"]'),
  ('seed-item-trattoria', 'restaurant.dietary', '["dietary-vegetarian"]'),
  ('seed-item-trattoria', 'restaurant.booking', '1'),
  ('seed-item-stuebli',   'place.location', '{"address":"Beispielweg 2, 7032 Laax"}'),
  ('seed-item-stuebli',   'place.town', 'Laax'),
  ('seed-item-stuebli',   'restaurant.cuisine', '["cuisine-swiss"]'),
  ('seed-item-stuebli',   'restaurant.booking', '0'),
  ('seed-item-detective', 'screen.year', '2024'),
  ('seed-item-detective', 'screen.genres', '["genres-crime","genres-drama"]'),
  ('seed-item-detective', 'tv-series.seasons', '2'),
  ('seed-item-detective', 'tv-series.status', 'status-ongoing'),
  ('seed-item-novel',     'book.author', 'Example Author'),
  ('seed-item-novel',     'book.year', '1989'),
  ('seed-item-novel',     'book.genres', '["book-genres-literary-fiction","book-genres-historical"]'),
  ('seed-item-film',      'screen.year', '2019'),
  ('seed-item-film',      'screen.genres', '["genres-drama","genres-family"]'),
  ('seed-item-film',      'film.director', 'Example Director'),
  ('seed-item-album',     'album.artist', 'The Example Band'),
  ('seed-item-album',     'album.year', '1977'),
  ('seed-item-album',     'album.genres', '["album-genres-rock","album-genres-pop"]'),
  ('seed-item-wine',      'wine.producer', 'Example Estate'),
  ('seed-item-wine',      'wine.type', 'wine-type-white'),
  ('seed-item-wine',      'wine.country', 'wine-country-switzerland');

-- Sample recommendations (migration 0006). Every item is recommended by the
-- member who added it; some by others too, with notes.
INSERT INTO recommendations (item_id, member_id, note, created_at, updated_at) VALUES
  ('seed-item-trattoria', 'seed-member-1',  'Proper wood-fired pizza and a friendly owner.', '2026-11-10T12:00:00.000Z', '2026-11-10T12:00:00.000Z'),
  ('seed-item-trattoria', 'seed-admin',     'Book ahead on Fridays.',                        '2026-11-25T19:00:00.000Z', '2026-11-25T19:00:00.000Z'),
  ('seed-item-trattoria', 'seed-moderator', NULL,                                            '2026-11-28T13:00:00.000Z', '2026-11-28T13:00:00.000Z'),
  ('seed-item-stuebli',   'seed-admin',     'Rösti after a day on the slopes.',              '2026-11-12T12:00:00.000Z', '2026-11-12T12:00:00.000Z'),
  ('seed-item-detective', 'seed-member-2',  'Slow start, brilliant second season.',          '2026-11-15T12:00:00.000Z', '2026-11-15T12:00:00.000Z'),
  ('seed-item-detective', 'seed-member-1',  NULL,                                            '2026-11-30T20:00:00.000Z', '2026-11-30T20:00:00.000Z'),
  ('seed-item-novel',     'seed-reviewer',  'Quiet, sad and very funny in places.',          '2026-11-18T12:00:00.000Z', '2026-11-18T12:00:00.000Z'),
  ('seed-item-film',      'seed-reviewer',  'Watch it on the big screen if you can.',        '2026-11-22T12:00:00.000Z', '2026-11-22T12:00:00.000Z'),
  ('seed-item-album',     'seed-reviewer',  'Play it start to finish.',                      '2026-11-24T12:00:00.000Z', '2026-11-24T12:00:00.000Z'),
  ('seed-item-wine',      'seed-reviewer',  'A lovely Petite Arvine, the 2022 especially.',  '2026-11-26T12:00:00.000Z', '2026-11-26T12:00:00.000Z')
-- Migration 0006 may already have added the creators' recommendations
-- without a note: fill the note in, keep anything a reviewer changed.
ON CONFLICT (item_id, member_id) DO UPDATE SET note = COALESCE(recommendations.note, excluded.note);

-- People and conversation (migration 0008): who follows whom, a few
-- comments, and things saved for later. Sam follows Robin and Ada; the
-- reviewer follows Sam and Mo, so their home page has something from people
-- they follow.
INSERT OR IGNORE INTO follows (follower_id, followed_id, created_at) VALUES
  ('seed-member-1', 'seed-member-2',  '2026-11-21T10:00:00.000Z'),
  ('seed-member-1', 'seed-admin',     '2026-11-21T10:05:00.000Z'),
  ('seed-reviewer', 'seed-member-1',  '2026-11-22T10:00:00.000Z'),
  ('seed-reviewer', 'seed-moderator', '2026-11-22T10:05:00.000Z');

INSERT OR IGNORE INTO comments (id, item_id, member_id, body, created_at, updated_at) VALUES
  ('seed-comment-1', 'seed-item-trattoria', 'seed-member-2',  'Is the terrace open in winter?',                       '2026-11-26T18:00:00.000Z', '2026-11-26T18:00:00.000Z'),
  ('seed-comment-2', 'seed-item-trattoria', 'seed-member-1',  'Heaters and blankets until about 22:00.',              '2026-11-26T20:30:00.000Z', '2026-11-26T20:30:00.000Z'),
  ('seed-comment-3', 'seed-item-detective', 'seed-moderator', 'Season 3 has been announced for next autumn.',         '2026-11-29T09:00:00.000Z', '2026-11-29T09:00:00.000Z');

INSERT OR IGNORE INTO saves (member_id, item_id, created_at) VALUES
  ('seed-member-1', 'seed-item-stuebli',   '2026-11-27T08:00:00.000Z'),
  ('seed-reviewer', 'seed-item-stuebli',   '2026-11-27T09:00:00.000Z'),
  ('seed-reviewer', 'seed-item-detective', '2026-11-28T09:00:00.000Z');

-- Open reports for the review queue (Phase 6). One is about Mo's own
-- comment, so Mo doesn't see it but administrators do.
INSERT OR IGNORE INTO flags (id, target_type, target_id, item_id, author_id, reason, note, flagged_by, created_at) VALUES
  ('seed-flag-1', 'item',           'seed-item-stuebli',   'seed-item-stuebli',   'seed-admin'    , 'expired', 'I think it closed in November.', 'seed-member-2', '2026-12-01T10:00:00.000Z'),
  ('seed-flag-2', 'comment',        'seed-comment-3',      'seed-item-detective', 'seed-moderator', 'wrong',     'No date announced yet as far as I know.', 'seed-member-1', '2026-12-02T10:00:00.000Z'),
  ('seed-flag-3', 'recommendation', 'seed-admin',          'seed-item-trattoria', 'seed-admin',     'spam',      NULL, 'seed-member-2', '2026-12-03T10:00:00.000Z');

-- Best of 2026 picks (migration 0010): Sam and Robin both pick the series,
-- so it tops TV shows; the reviewer picks the sample novel, film and album.
INSERT OR IGNORE INTO best_picks (member_id, item_id, year, created_at) VALUES
  ('seed-member-1', 'seed-item-detective', 2026, '2026-12-01T10:00:00.000Z'),
  ('seed-member-2', 'seed-item-detective', 2026, '2026-12-02T10:00:00.000Z'),
  ('seed-reviewer', 'seed-item-novel', 2026, '2026-12-03T10:00:00.000Z'),
  ('seed-reviewer', 'seed-item-film', 2026, '2026-12-04T10:00:00.000Z'),
  ('seed-reviewer', 'seed-item-album', 2026, '2026-12-05T10:00:00.000Z');
