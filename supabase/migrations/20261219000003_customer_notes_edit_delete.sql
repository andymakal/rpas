-- Staff can edit and delete notes. Delete is soft (row retained, hidden in the app)
-- and the first pre-edit text is kept, so the compliance log is never lost.
alter table public.customer_notes
  add column if not exists edited_at       timestamptz,
  add column if not exists edited_by_name  text,
  add column if not exists original_body   text,
  add column if not exists deleted_at      timestamptz,
  add column if not exists deleted_by_name text;
