-- Photo deletion tombstones for cross-device sync.
-- Existing photo metadata and storage objects are preserved; this is additive.
begin;
alter table public.user_photos
  add column if not exists deleted_at timestamptz null;
create index if not exists user_photos_active_user_idx
  on public.user_photos (user_id, photo_id)
  where deleted_at is null;
commit;
