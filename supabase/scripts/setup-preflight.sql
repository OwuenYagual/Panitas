-- Panitas: initial setup for an empty application schema.
-- Generated from supabase/migrations/001-018; no credentials or test accounts.
-- Run the whole generated setup-panitas.sql in the intended Supabase SQL Editor.
-- One transaction: a failure rolls back setup. Do not run only a selection.
-- Existing application tables are rejected to avoid overwriting an installation.
begin;
do $panitas_preflight$
begin
  if exists (
    select 1 from (values ('public.profiles'), ('public.parties'),
      ('public.party_participants'), ('public.party_weight_configurations'), ('public.party_settlement_state')) t(name)
    where to_regclass(t.name) is not null
  ) then
    raise exception 'PANITAS_SCHEMA_ALREADY_PRESENT: use incremental migrations instead of initial setup.';
  end if;
  if to_regclass('auth.users') is null or to_regclass('realtime.messages') is null then
    raise exception 'SUPABASE_SCHEMAS_REQUIRED: run this file in a Supabase project.';
  end if;
  if to_regprocedure('public.handle_new_user()') is not null or exists (
    select 1 from pg_trigger where tgrelid = 'auth.users'::regclass
      and tgname = 'on_auth_user_created' and not tgisinternal
  ) then
    raise exception 'EXISTING_AUTH_TRIGGER_FUNCTION: review the existing profile trigger before installing Panitas.';
  end if;
end;
$panitas_preflight$;


