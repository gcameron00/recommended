-- The Film category (issue #42). Reference data, the same in production and
-- Previews; administrators can change it afterwards from /admin/categories.
--
-- Made here rather than in Admin so the ids are fixed (the scanner
-- recognises fields by id) and Previews get the same category. INSERT OR
-- IGNORE, in case Film was already made in Admin.
--
-- Film uses the Screen group (year, genres), made so that Film could reuse
-- it, plus a director. Running time, original title and where to watch are
-- left out: the site shares recommendations, it is not a catalogue. The year
-- stays because it tells remakes apart.

INSERT OR IGNORE INTO categories (id, name, description, position) VALUES
  ('film', 'Film', 'A film to watch.', 4);

INSERT OR IGNORE INTO category_groups (category_id, group_id, position) VALUES
  ('film', 'screen', 1);

INSERT OR IGNORE INTO attributes (id, group_id, category_id, label, type, multiple, derived, help, position) VALUES
  ('film.director', NULL, 'film', 'Director', 'text', 0, 0, 'Several directors: separate them with commas', 1);

INSERT OR IGNORE INTO category_attribute_settings (category_id, attribute_id, required, searchable) VALUES
  ('film', 'screen.year', 0, 1),
  ('film', 'screen.genres', 0, 1),
  ('film', 'film.director', 0, 1);

-- Screen genres are shared with TV Series: three more that films need.
INSERT OR IGNORE INTO choice_values (id, attribute_id, label, position) VALUES
  ('genres-horror', 'screen.genres', 'Horror', 13),
  ('genres-family', 'screen.genres', 'Family', 14),
  ('genres-war', 'screen.genres', 'War', 15);
