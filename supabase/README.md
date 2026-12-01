# Oktanote Supabase database and optional sync

## Database setup

1. Open the Supabase Dashboard and select the `Oktanote-Cloud` project.
2. Open **SQL Editor** and choose **New query**.
3. Copy the complete contents of `migrations/20261130000100_create_user_sync_schema.sql`.
4. Review the script and click **Run**.

The migration creates:
- `public.user_records`: per-user JSON records for vehicles, refuels, expenses, trips, reminders, recurring entries and the budgets/active-vehicle snapshot.
- `public.user_photos`: per-user photo metadata.
- `oktanote-private`: private Storage bucket (15 MiB maximum; JPEG, PNG, WebP and AVIF).

RLS policies scope table access to `auth.uid()`. Storage policies require the first object-path segment to equal the authenticated user's UUID.

## App sync behavior (v12.4.0)

- Sync is **off by default**. Opening or signing into an account does not upload local data.
- The user must open the account panel and explicitly enable cloud sync. Sync remains manually initiated; it does not run in the background.
- Before each sync attempt, Oktanote creates a local safety backup including photos. The backup payload is schema-validated and stored with a SHA-256 checksum; checksum is verified before restoring. Older local backups without checksums remain restorable after schema validation. A safety backup with a photo-read warning blocks sync and restore.
- Records are reconciled by collection and record ID against a per-user, per-device baseline.
- If both the device and cloud changed the same record differently, the operation stops before record writes and saves a per-account conflict snapshot on that device. The account panel displays both JSON versions; the user chooses the local or cloud copy for each conflict before retrying. Choices are tied to a fingerprint of the exact compared versions and are discarded if either side changes.
- Records and photo files are scoped to the signed-in user. The browser uses only the publishable key and the authenticated session.
- Turning sync off does not delete cloud records or local data.

## Current scope / limitations

- The current version transfers vehicles, refuels, expenses, trips, reminders, recurring entries, budgets and photo files.
- Conflict resolution supports choosing the device copy or cloud copy per conflicting record. It does not automatically merge individual fields; review both versions before choosing. Never reset local data to bypass a conflict.
- Photo additions/downloads are synchronized. Existing cloud photos are compared using SHA-256; a different file with the same photo ID is rejected instead of overwritten. Photo deletion propagation and automatic background synchronization are intentionally not enabled yet.
- A sync interrupted after some cloud writes can be safely retried; the next attempt re-reads cloud records and checks them against the saved baseline.
- The migration does not read, modify or upload any device data.

## Security

- Never commit the database password, a service-role key or a secret API key.
- The browser must use only the Supabase publishable key and authenticated user session.
- Keep the Storage bucket private. Do not make it public to work around permission errors.
