-- Oktanote: allow the dedicated app_state sync collection.
-- Safe schema-only change; existing user records are not modified or deleted.
begin;

alter table public.user_records
  drop constraint if exists user_records_collection_check;

alter table public.user_records
  add constraint user_records_collection_check
  check (collection in (
    'vehicles',
    'refuels',
    'expenses',
    'trips',
    'reminders',
    'recurring',
    'budgets',
    'app_state'
  ));

commit;
