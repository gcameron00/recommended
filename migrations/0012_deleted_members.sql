-- Deleted accounts (docs/plan.md, Phase 7). Deleting an account removes the
-- member's own content and personal details, and keeps the members row as an
-- anonymous "former member": items they added, closed reports and the audit
-- log still point at it. `deleted_at` marks such a row; it can never log in
-- and has no public page. Additive only: the preview database is shared by
-- every branch's Preview.

ALTER TABLE members ADD COLUMN deleted_at TEXT;
