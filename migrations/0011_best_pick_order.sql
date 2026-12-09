-- A member's own order for their top 5: `position` within a category (1 is
-- their number one). NULL until the member reorders; picks without one
-- follow those with one, in the order picked. Additive only: the preview
-- database is shared by every branch's Preview.

ALTER TABLE best_picks ADD COLUMN position INTEGER;
