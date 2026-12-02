-- Launch attribute groups and categories (docs/idea.md, "Launch groups and
-- categories"). Reference data, the same in production and Previews.
-- Administrators can change it afterwards from /admin/categories.

INSERT INTO attribute_groups (id, name, description) VALUES
  ('place', 'Place', 'Somewhere you can go.'),
  ('business', 'Business', 'Something run as a business.'),
  ('screen', 'Screen', 'Something to watch: TV and, later, film.');

INSERT INTO categories (id, name, description, position) VALUES
  ('restaurant', 'Restaurant', 'Somewhere to eat.', 1),
  ('tv-series', 'TV Series', 'A series to watch.', 2);

INSERT INTO category_groups (category_id, group_id, position) VALUES
  ('restaurant', 'place', 1),
  ('restaurant', 'business', 2),
  ('tv-series', 'screen', 1);

INSERT INTO attributes (id, group_id, category_id, label, type, multiple, derived, help, position) VALUES
  ('place.location', 'place', NULL, 'Location', 'location', 0, 0, 'The address', 1),
  ('place.area', 'place', NULL, 'Area', 'text', 0, 1, 'Worked out from the location', 2),
  ('place.town', 'place', NULL, 'Town', 'text', 0, 1, 'Worked out from the location', 3),
  ('place.country', 'place', NULL, 'Country', 'text', 0, 1, 'Worked out from the location', 4),
  ('business.website', 'business', NULL, 'Website', 'link', 0, 0, NULL, 1),
  ('business.phone', 'business', NULL, 'Phone', 'text', 0, 0, NULL, 2),
  ('business.opening_hours', 'business', NULL, 'Opening hours', 'text', 0, 0, 'For example: Wed–Sun, evenings', 3),
  ('screen.year', 'screen', NULL, 'Year', 'number', 0, 0, 'First aired or released', 1),
  ('screen.genres', 'screen', NULL, 'Genres', 'choice', 1, 0, NULL, 2),
  ('restaurant.cuisine', NULL, 'restaurant', 'Cuisine', 'choice', 1, 0, NULL, 1),
  ('restaurant.dietary', NULL, 'restaurant', 'Dietary options', 'choice', 1, 0, NULL, 2),
  ('restaurant.booking', NULL, 'restaurant', 'Booking advised', 'boolean', 0, 0, NULL, 3),
  ('tv-series.seasons', NULL, 'tv-series', 'Seasons', 'number', 0, 0, NULL, 1),
  ('tv-series.status', NULL, 'tv-series', 'Status', 'choice', 0, 0, NULL, 2);

INSERT INTO category_attribute_settings (category_id, attribute_id, required, searchable) VALUES
  ('restaurant', 'place.location', 1, 0),
  ('restaurant', 'place.area', 0, 1),
  ('restaurant', 'place.town', 0, 1),
  ('restaurant', 'place.country', 0, 1),
  ('restaurant', 'restaurant.cuisine', 0, 1),
  ('restaurant', 'restaurant.dietary', 0, 1),
  ('restaurant', 'restaurant.booking', 0, 1),
  ('tv-series', 'screen.year', 0, 1),
  ('tv-series', 'screen.genres', 0, 1),
  ('tv-series', 'tv-series.status', 0, 1);

INSERT INTO choice_values (id, attribute_id, label, position) VALUES
  ('cuisine-italian', 'restaurant.cuisine', 'Italian', 1),
  ('cuisine-swiss', 'restaurant.cuisine', 'Swiss', 2),
  ('cuisine-french', 'restaurant.cuisine', 'French', 3),
  ('cuisine-spanish', 'restaurant.cuisine', 'Spanish', 4),
  ('cuisine-greek', 'restaurant.cuisine', 'Greek', 5),
  ('cuisine-middle-eastern', 'restaurant.cuisine', 'Middle Eastern', 6),
  ('cuisine-indian', 'restaurant.cuisine', 'Indian', 7),
  ('cuisine-thai', 'restaurant.cuisine', 'Thai', 8),
  ('cuisine-chinese', 'restaurant.cuisine', 'Chinese', 9),
  ('cuisine-japanese', 'restaurant.cuisine', 'Japanese', 10),
  ('cuisine-korean', 'restaurant.cuisine', 'Korean', 11),
  ('cuisine-vietnamese', 'restaurant.cuisine', 'Vietnamese', 12),
  ('cuisine-mexican', 'restaurant.cuisine', 'Mexican', 13),
  ('cuisine-american', 'restaurant.cuisine', 'American', 14),
  ('cuisine-british', 'restaurant.cuisine', 'British', 15),
  ('cuisine-seafood', 'restaurant.cuisine', 'Seafood', 16),
  ('cuisine-steakhouse', 'restaurant.cuisine', 'Steakhouse', 17),
  ('cuisine-pizza', 'restaurant.cuisine', 'Pizza', 18),
  ('cuisine-fusion', 'restaurant.cuisine', 'Fusion', 19),
  ('dietary-vegetarian', 'restaurant.dietary', 'Vegetarian', 1),
  ('dietary-vegan', 'restaurant.dietary', 'Vegan', 2),
  ('dietary-gluten-free', 'restaurant.dietary', 'Gluten-free', 3),
  ('genres-drama', 'screen.genres', 'Drama', 1),
  ('genres-comedy', 'screen.genres', 'Comedy', 2),
  ('genres-crime', 'screen.genres', 'Crime', 3),
  ('genres-thriller', 'screen.genres', 'Thriller', 4),
  ('genres-science-fiction', 'screen.genres', 'Science fiction', 5),
  ('genres-fantasy', 'screen.genres', 'Fantasy', 6),
  ('genres-documentary', 'screen.genres', 'Documentary', 7),
  ('genres-reality', 'screen.genres', 'Reality', 8),
  ('genres-animation', 'screen.genres', 'Animation', 9),
  ('genres-action', 'screen.genres', 'Action', 10),
  ('genres-romance', 'screen.genres', 'Romance', 11),
  ('genres-historical', 'screen.genres', 'Historical', 12),
  ('status-ongoing', 'tv-series.status', 'Ongoing', 1),
  ('status-ended', 'tv-series.status', 'Ended', 2);
