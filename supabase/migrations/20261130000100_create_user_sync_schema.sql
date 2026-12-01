-- Oktanote cloud data schema
-- Apply in Supabase SQL Editor after reviewing the project settings.
-- This migration creates storage only; it does not upload or modify local device data.
begin;

create table if not exists public.user_records (
  user_id uuid not null references auth.users(id) on delete cascade,
  collection text not null check (collection in ('vehicles','refuels','expenses','trips','reminders','recurring','budgets','app_state')),
  record_id text not null,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  revision bigint not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, collection, record_id)
);
create index if not exists user_records_user_updated_idx on public.user_records (user_id, updated_at desc);

create table if not exists public.user_photos (
  user_id uuid not null references auth.users(id) on delete cascade,
  photo_id text not null,
  storage_path text not null unique,
  mime_type text not null check (mime_type in ('image/jpeg','image/png','image/webp','image/avif')),
  byte_size bigint not null check (byte_size > 0 and byte_size <= 15728640),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, photo_id),
  check (storage_path = user_id::text || '/' || photo_id)
);
create index if not exists user_photos_user_idx on public.user_photos (user_id);

create or replace function public.oktanote_touch_updated_at()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  if tg_table_name = 'user_records' then new.revision := old.revision + 1; end if;
  return new;
end;
$$;
drop trigger if exists user_records_touch_updated_at on public.user_records;
create trigger user_records_touch_updated_at before update on public.user_records
for each row execute function public.oktanote_touch_updated_at();
drop trigger if exists user_photos_touch_updated_at on public.user_photos;
create trigger user_photos_touch_updated_at before update on public.user_photos
for each row execute function public.oktanote_touch_updated_at();

alter table public.user_records enable row level security;
alter table public.user_photos enable row level security;

drop policy if exists "Users can read their own Oktanote records" on public.user_records;
create policy "Users can read their own Oktanote records" on public.user_records for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users can insert their own Oktanote records" on public.user_records;
create policy "Users can insert their own Oktanote records" on public.user_records for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users can update their own Oktanote records" on public.user_records;
create policy "Users can update their own Oktanote records" on public.user_records for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "Users can delete their own Oktanote records" on public.user_records;
create policy "Users can delete their own Oktanote records" on public.user_records for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users can read their own Oktanote photos" on public.user_photos;
create policy "Users can read their own Oktanote photos" on public.user_photos for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users can insert their own Oktanote photos" on public.user_photos;
create policy "Users can insert their own Oktanote photos" on public.user_photos for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users can update their own Oktanote photos" on public.user_photos;
create policy "Users can update their own Oktanote photos" on public.user_photos for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "Users can delete their own Oktanote photos" on public.user_photos;
create policy "Users can delete their own Oktanote photos" on public.user_photos for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on table public.user_records from anon, public;
revoke all on table public.user_photos from anon, public;
grant select, insert, update, delete on table public.user_records to authenticated;
grant select, insert, update, delete on table public.user_photos to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('oktanote-private','oktanote-private',false,15728640,array['image/jpeg','image/png','image/webp','image/avif'])
on conflict (id) do update set public=false, file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "Oktanote users can read own photo objects" on storage.objects;
create policy "Oktanote users can read own photo objects" on storage.objects for select to authenticated
using (bucket_id='oktanote-private' and (storage.foldername(name))[1]=(select auth.uid())::text);
drop policy if exists "Oktanote users can upload own photo objects" on storage.objects;
create policy "Oktanote users can upload own photo objects" on storage.objects for insert to authenticated
with check (bucket_id='oktanote-private' and (storage.foldername(name))[1]=(select auth.uid())::text);
drop policy if exists "Oktanote users can update own photo objects" on storage.objects;
create policy "Oktanote users can update own photo objects" on storage.objects for update to authenticated
using (bucket_id='oktanote-private' and (storage.foldername(name))[1]=(select auth.uid())::text)
with check (bucket_id='oktanote-private' and (storage.foldername(name))[1]=(select auth.uid())::text);
drop policy if exists "Oktanote users can delete own photo objects" on storage.objects;
create policy "Oktanote users can delete own photo objects" on storage.objects for delete to authenticated
using (bucket_id='oktanote-private' and (storage.foldername(name))[1]=(select auth.uid())::text);

commit;
