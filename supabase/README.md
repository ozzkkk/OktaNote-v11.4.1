# Oktanote Supabase database setup

## Apply the first migration

1. Open the Supabase Dashboard and select the `Oktanote-Cloud` project.
2. Open **SQL Editor**.
3. Choose **New query**.
4. Open `migrations/20261130000100_create_user_sync_schema.sql` from this repository and copy its complete contents into the SQL Editor.
5. Review the script, then click **Run**.

The migration is safe to re-run for its own objects (tables, indexes, triggers, policies and bucket). It does not read or upload any data from a device.

## Objects created

- `public.user_records`: per-user JSON records for vehicles, refuels, expenses, trips, reminders, recurring entries and the budgets snapshot. The original Oktanote record IDs are preserved as text.
- `public.user_photos`: per-user metadata for photos stored in Supabase Storage.
- `oktanote-private`: private Storage bucket for photo files (15 MiB maximum per image; JPEG, PNG, WebP and AVIF).

Row Level Security is enabled on both public tables. Every table policy scopes access to `auth.uid()`. Storage policies require the first object-path segment to equal the authenticated user's UUID.

## Important

- This migration only creates the database schema and private bucket. It does not enable syncing in the app.
- Existing localStorage records and IndexedDB photos remain untouched.
- Do not put the database password or a Supabase service-role/secret key in the app or in GitHub.
- The browser app must use only the project's publishable key and authenticated user session.
- Do not enable cloud upload until the later sync implementation has backup checks, explicit opt-in, and conflict handling.
