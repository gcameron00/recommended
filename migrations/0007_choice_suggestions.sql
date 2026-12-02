-- Members suggesting pick-list values (Phase 3c). A suggestion is a
-- choice_values row with status 'suggested'; this records the item it was
-- suggested for, so approving it can add the value to that item.
-- Additive only.

ALTER TABLE choice_values ADD COLUMN suggested_item_id TEXT REFERENCES items (id);
