-- The Album category (issue #43). Reference data, the same in production and
-- Previews; administrators can change it afterwards from /admin/categories.
--
-- Made here rather than in Admin so that the ids are fixed: the scanner
-- recognises fields by id (album.artist, album.year), and Previews get the
-- same category. INSERT OR IGNORE, in case Album was already made in Admin.
--
-- The year is the original release year, not a remaster's or reissue's.
-- Length, label, catalogue number and track count are left out: members
-- recommend the album, not a particular release. Live albums count as
-- albums; EPs and singles do not.

INSERT OR IGNORE INTO categories (id, name, description, position) VALUES
  ('album', 'Album', 'An album to listen to.', 5);

INSERT OR IGNORE INTO attributes (id, group_id, category_id, label, type, multiple, derived, help, position) VALUES
  ('album.artist', NULL, 'album', 'Artist', 'text', 0, 0, 'The band or artist; several: separate them with commas', 1),
  ('album.year', NULL, 'album', 'Year', 'number', 0, 0, 'When it first came out, not the year of a remaster or reissue', 2),
  ('album.genres', NULL, 'album', 'Genres', 'choice', 1, 0, NULL, 3);

INSERT OR IGNORE INTO category_attribute_settings (category_id, attribute_id, required, searchable) VALUES
  ('album', 'album.artist', 1, 1),
  ('album', 'album.year', 0, 1),
  ('album', 'album.genres', 0, 1);

INSERT OR IGNORE INTO choice_values (id, attribute_id, label, position) VALUES
  ('album-genres-rock', 'album.genres', 'Rock', 1),
  ('album-genres-pop', 'album.genres', 'Pop', 2),
  ('album-genres-indie', 'album.genres', 'Indie', 3),
  ('album-genres-jazz', 'album.genres', 'Jazz', 4),
  ('album-genres-classical', 'album.genres', 'Classical', 5),
  ('album-genres-electronic', 'album.genres', 'Electronic', 6),
  ('album-genres-hip-hop', 'album.genres', 'Hip-hop', 7),
  ('album-genres-soul-rnb', 'album.genres', 'Soul and R&B', 8),
  ('album-genres-folk', 'album.genres', 'Folk', 9),
  ('album-genres-country', 'album.genres', 'Country', 10),
  ('album-genres-blues', 'album.genres', 'Blues', 11),
  ('album-genres-metal', 'album.genres', 'Metal', 12),
  ('album-genres-punk', 'album.genres', 'Punk', 13),
  ('album-genres-reggae', 'album.genres', 'Reggae', 14),
  ('album-genres-world', 'album.genres', 'World', 15),
  ('album-genres-soundtrack', 'album.genres', 'Soundtrack', 16);
