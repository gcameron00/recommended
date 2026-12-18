-- The Wine category (issue #44). Reference data, the same in production and
-- Previews; administrators can change it afterwards from /admin/categories.
--
-- Made here rather than in Admin so that the ids are fixed: the scanner
-- recognises fields by id (wine.producer, wine.type, wine.country), and
-- Previews get the same category. INSERT OR IGNORE, in case Wine was already
-- made in Admin.
--
-- No attribute groups: a wine is a product, not a place. A wine is one item
-- whatever the vintage, so recommendations of the same wine collect
-- together; grapes, region and vintage go in the member's note. Price and
-- where to buy are left out: they differ from shop to shop and change.

INSERT OR IGNORE INTO categories (id, name, description, position) VALUES
  ('wine', 'Wine', 'A wine to drink.', 6);

INSERT OR IGNORE INTO attributes (id, group_id, category_id, label, type, multiple, derived, help, position) VALUES
  ('wine.producer', NULL, 'wine', 'Producer', 'text', 0, 0, 'The winery or winemaker', 1),
  ('wine.type', NULL, 'wine', 'Type', 'choice', 0, 0, NULL, 2),
  ('wine.country', NULL, 'wine', 'Country', 'choice', 0, 0, NULL, 3);

INSERT OR IGNORE INTO category_attribute_settings (category_id, attribute_id, required, searchable) VALUES
  ('wine', 'wine.producer', 1, 1),
  ('wine', 'wine.type', 1, 1),
  ('wine', 'wine.country', 0, 1);

INSERT OR IGNORE INTO choice_values (id, attribute_id, label, position) VALUES
  ('wine-type-red', 'wine.type', 'Red', 1),
  ('wine-type-white', 'wine.type', 'White', 2),
  ('wine-type-rose', 'wine.type', 'Rosé', 3),
  ('wine-type-sparkling', 'wine.type', 'Sparkling', 4),
  ('wine-type-sweet', 'wine.type', 'Sweet', 5),
  ('wine-type-fortified', 'wine.type', 'Fortified', 6),
  ('wine-type-orange', 'wine.type', 'Orange', 7),
  ('wine-country-switzerland', 'wine.country', 'Switzerland', 1),
  ('wine-country-france', 'wine.country', 'France', 2),
  ('wine-country-italy', 'wine.country', 'Italy', 3),
  ('wine-country-spain', 'wine.country', 'Spain', 4),
  ('wine-country-portugal', 'wine.country', 'Portugal', 5),
  ('wine-country-germany', 'wine.country', 'Germany', 6),
  ('wine-country-austria', 'wine.country', 'Austria', 7),
  ('wine-country-south-africa', 'wine.country', 'South Africa', 8),
  ('wine-country-australia', 'wine.country', 'Australia', 9),
  ('wine-country-new-zealand', 'wine.country', 'New Zealand', 10),
  ('wine-country-usa', 'wine.country', 'USA', 11),
  ('wine-country-argentina', 'wine.country', 'Argentina', 12),
  ('wine-country-chile', 'wine.country', 'Chile', 13);
