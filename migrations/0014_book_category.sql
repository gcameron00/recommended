-- The Book category (issue #41). Reference data, the same in production and
-- Previews; administrators can change it afterwards from /admin/categories.
--
-- Made here rather than in Admin so that the ids are fixed: the scanner
-- recognises fields by id (book.year ends in ".year"), and Previews, which
-- have their own database, get the same category. INSERT OR IGNORE, in case
-- Book was already made in Admin.
--
-- No attribute groups: Screen is for things to watch. ISBN, format and page
-- count are left out: they differ between editions, and members recommend
-- the book rather than a particular copy.

INSERT OR IGNORE INTO categories (id, name, description, position) VALUES
  ('book', 'Book', 'A book to read.', 3);

INSERT OR IGNORE INTO attributes (id, group_id, category_id, label, type, multiple, derived, help, position) VALUES
  ('book.author', NULL, 'book', 'Author', 'text', 0, 0, 'Several authors: separate them with commas', 1),
  ('book.year', NULL, 'book', 'Year first published', 'number', 0, 0, 'The first edition, not the copy you read', 2),
  ('book.genres', NULL, 'book', 'Genres', 'choice', 1, 0, NULL, 3),
  ('book.series', NULL, 'book', 'Series', 'text', 0, 0, 'If it is part of one', 4);

INSERT OR IGNORE INTO category_attribute_settings (category_id, attribute_id, required, searchable) VALUES
  ('book', 'book.author', 1, 1),
  ('book', 'book.year', 0, 1),
  ('book', 'book.genres', 0, 1),
  ('book', 'book.series', 0, 0);

INSERT OR IGNORE INTO choice_values (id, attribute_id, label, position) VALUES
  ('book-genres-literary-fiction', 'book.genres', 'Literary fiction', 1),
  ('book-genres-crime-thriller', 'book.genres', 'Crime and thriller', 2),
  ('book-genres-science-fiction', 'book.genres', 'Science fiction', 3),
  ('book-genres-fantasy', 'book.genres', 'Fantasy', 4),
  ('book-genres-historical', 'book.genres', 'Historical', 5),
  ('book-genres-biography-memoir', 'book.genres', 'Biography and memoir', 6),
  ('book-genres-history', 'book.genres', 'History', 7),
  ('book-genres-science', 'book.genres', 'Science', 8),
  ('book-genres-travel', 'book.genres', 'Travel', 9);
