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




-- Source: 001_profiles.sql
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (display_name is null or char_length(btrim(display_name)) between 1 and 40),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''))
  on conflict (id) do update set display_name = excluded.display_name;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert or update of raw_user_meta_data on auth.users
for each row execute procedure public.handle_new_user();

-- Source: 002_profile_policies.sql
create policy "profile owner can read"
on public.profiles for select to authenticated
using (id = (select auth.uid()));

create policy "profile owner can insert"
on public.profiles for insert to authenticated
with check (id = (select auth.uid()));

create policy "profile owner can update"
on public.profiles for update to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

-- Source: 003_create_party.sql
create table if not exists public.parties (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  starts_at timestamptz not null,
  description text check (description is null or char_length(description) <= 240),
  room_code text not null unique check (room_code ~ '^[0-9]{6}$'),
  phase text not null default 'LOBBY_OPEN' check (phase in ('LOBBY_OPEN', 'WEIGHT_CONFIGURATION')),
  created_at timestamptz not null default now()
);

create table if not exists public.party_participants (
  party_id uuid not null references public.parties(id) on delete cascade,
  account_id uuid not null references public.profiles(id) on delete restrict,
  joined_at timestamptz not null default now(),
  primary key (party_id, account_id)
);

create index if not exists party_participants_account_idx on public.party_participants(account_id);
create index if not exists parties_owner_idx on public.parties(owner_id);
alter table public.parties enable row level security;
alter table public.party_participants enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'parties'
  ) then alter publication supabase_realtime add table public.parties; end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'party_participants'
  ) then alter publication supabase_realtime add table public.party_participants; end if;
end;
$$;

-- Source: 004_create_party_function.sql
create or replace function public.create_party(
  p_name text,
  p_currency_code text,
  p_starts_at timestamptz,
  p_description text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_party_id uuid;
  v_room_code text;
  v_display_name text;
begin
  if v_user_id is null then raise exception 'UNAUTHENTICATED' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 80 then raise exception 'INVALID_NAME' using errcode = '22023'; end if;
  if p_currency_code !~ '^[A-Z]{3}$' then raise exception 'INVALID_CURRENCY' using errcode = '22023'; end if;
  if p_starts_at is null then raise exception 'INVALID_DATE' using errcode = '22023'; end if;
  if p_description is not null and char_length(p_description) > 240 then raise exception 'INVALID_DESCRIPTION' using errcode = '22023'; end if;
  select display_name into v_display_name from public.profiles where id = v_user_id;
  if v_display_name is null or char_length(btrim(v_display_name)) = 0 then raise exception 'PROFILE_INCOMPLETE' using errcode = '22023'; end if;

  loop
    v_room_code := lpad((floor(random() * 900000 + 100000))::bigint::text, 6, '0');
    begin
      insert into public.parties (owner_id, name, currency_code, starts_at, description, room_code)
      values (v_user_id, btrim(p_name), p_currency_code, p_starts_at, nullif(btrim(p_description), ''), v_room_code)
      returning id into v_party_id;
      exit;
    exception when unique_violation then
      v_party_id := null;
    end;
  end loop;

  insert into public.party_participants (party_id, account_id) values (v_party_id, v_user_id);
  return v_party_id;
end;
$$;

grant execute on function public.create_party(text, text, timestamptz, text) to authenticated;

-- Source: 005_join_party_function.sql
create or replace function public.join_party(p_room_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_party_id uuid;
  v_phase text;
  v_display_name text;
begin
  if v_user_id is null then raise exception 'UNAUTHENTICATED' using errcode = '42501'; end if;
  select display_name into v_display_name from public.profiles where id = v_user_id;
  if v_display_name is null or char_length(btrim(v_display_name)) = 0 then raise exception 'PROFILE_INCOMPLETE' using errcode = '22023'; end if;
  select id, phase into v_party_id, v_phase from public.parties where room_code = p_room_code for update;
  if v_party_id is null then raise exception 'ROOM_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_phase <> 'LOBBY_OPEN' then raise exception 'ROOM_CLOSED' using errcode = '22023'; end if;
  insert into public.party_participants (party_id, account_id)
  values (v_party_id, v_user_id) on conflict (party_id, account_id) do nothing;
  return v_party_id;
end;
$$;

grant execute on function public.join_party(text) to authenticated;

-- Source: 006_party_read_policies.sql
create or replace function public.is_party_member(p_party_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.party_participants pp where pp.party_id = p_party_id and pp.account_id = auth.uid());
$$;

create or replace function public.can_read_profile(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_profile_id = auth.uid() or exists (
    select 1 from public.party_participants mine
    join public.party_participants shared on shared.party_id = mine.party_id
    where mine.account_id = auth.uid() and shared.account_id = p_profile_id
  );
$$;

grant execute on function public.is_party_member(uuid) to authenticated;
grant execute on function public.can_read_profile(uuid) to authenticated;

create policy "party members can read party"
on public.parties for select to authenticated
using (owner_id = (select auth.uid()) or public.is_party_member(id));

create policy "party members can read participant list"
on public.party_participants for select to authenticated
using (public.is_party_member(party_id));

create policy "lobby members can see participant display names"
on public.profiles for select to authenticated
using (public.can_read_profile(id));
create or replace function public.party_id_from_topic(p_topic text)
returns uuid
language plpgsql
immutable
security definer
set search_path = ''
as $$
begin
  if p_topic !~ '^party:[0-9a-fA-F-]{36}$' then return null; end if;
  return split_part(p_topic, ':', 2)::uuid;
end;
$$;

grant execute on function public.party_id_from_topic(text) to authenticated;

create policy "party members can subscribe to their private lobby"
on realtime.messages for select to authenticated
using (
  public.is_party_member(public.party_id_from_topic(realtime.topic()))
);

-- Source: 007_close_party_function.sql
create or replace function public.close_party(p_party_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner_id uuid;
  v_phase text;
begin
  if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode = '42501'; end if;
  select owner_id, phase into v_owner_id, v_phase from public.parties where id = p_party_id for update;
  if v_owner_id is null then raise exception 'ROOM_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_owner_id <> auth.uid() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if v_phase = 'LOBBY_OPEN' then
    update public.parties set phase = 'WEIGHT_CONFIGURATION' where id = p_party_id;
  end if;
end;
$$;

grant execute on function public.close_party(uuid) to authenticated;

-- Source: 008_party_owner_policies.sql
-- Writes are available only through the security-definer RPC functions.
create policy "owner can update party phase"
on public.parties for update to authenticated
using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

revoke insert, update, delete on public.parties from anon, authenticated;
revoke insert, update, delete on public.party_participants from anon, authenticated;

-- Source: 009_party_weight_configurations.sql
create table public.party_weight_configurations (
 party_id uuid primary key references public.parties(id) on delete cascade,
 revision bigint not null default 0 check(revision between 0 and 9007199254740991),
 blocks jsonb not null check(jsonb_typeof(blocks)='array' and jsonb_array_length(blocks)>0),
 confirmed_at timestamptz,
 confirmed_by uuid references public.profiles(id),
 last_request_id uuid,
 last_expected_revision bigint,
 last_payload_hash text,
 check ((revision=0 and confirmed_at is null and confirmed_by is null and last_request_id is null and last_expected_revision is null and last_payload_hash is null)
 or (revision>0 and confirmed_at is not null and confirmed_by is not null and last_request_id is not null and last_expected_revision is not null and last_expected_revision=revision-1 and last_payload_hash is not null))
);
alter table public.party_weight_configurations enable row level security;
create policy "members read weights" on public.party_weight_configurations for select to authenticated using(public.is_party_member(party_id));
revoke all on public.party_weight_configurations from public, anon, authenticated;
grant select(party_id,revision,blocks,confirmed_at,confirmed_by,last_request_id,last_expected_revision) on public.party_weight_configurations to authenticated;
do $$ begin
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='party_weight_configurations') then
  alter publication supabase_realtime add table public.party_weight_configurations;
 end if;
end $$;

-- Source: 010_party_weights_functions.sql
-- Same lock order as join/close/confirm. Prevent a close between replacement and backfill.
lock table public.parties in share row exclusive mode;
lock table public.party_participants in share row exclusive mode;

create or replace function public.validate_party_weight_blocks(p_party_id uuid,p_blocks jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare b jsonb; m jsonb; ids uuid[]='{}'; id uuid; members jsonb;
begin
 if p_blocks is null or jsonb_typeof(p_blocks)<>'array' or jsonb_array_length(p_blocks)=0 then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
 for b in select value from jsonb_array_elements(p_blocks) loop
  if jsonb_typeof(b)<>'object' or jsonb_typeof(b->'weight') is distinct from 'number' then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
  if (b->>'weight')::numeric<1 or (b->>'weight')::numeric>9007199254740991 or trunc((b->>'weight')::numeric)<>(b->>'weight')::numeric then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
  if b->>'kind'='single' then
   if (select count(*) from jsonb_object_keys(b))<>3 or not(b ?& array['kind','accountId','weight']) then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
   members=jsonb_build_array(jsonb_build_object('accountId',b->'accountId','previousWeight',1));
  elsif b->>'kind'='pair' then
   if (select count(*) from jsonb_object_keys(b))<>3 or not(b ?& array['kind','members','weight']) or jsonb_typeof(b->'members') is distinct from 'array' then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
   members=b->'members';
   if jsonb_array_length(members)<>2 then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
  else raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
  for m in select value from jsonb_array_elements(members) loop
   if jsonb_typeof(m)<>'object' or (select count(*) from jsonb_object_keys(m))<>2 or not(m ?& array['accountId','previousWeight']) or jsonb_typeof(m->'accountId') is distinct from 'string' or jsonb_typeof(m->'previousWeight') is distinct from 'number' then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
   if (m->>'previousWeight')::numeric<1 or (m->>'previousWeight')::numeric>9007199254740991 or trunc((m->>'previousWeight')::numeric)<>(m->>'previousWeight')::numeric then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
   id=(m->>'accountId')::uuid;
   if m->>'accountId' <> id::text then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
   if id=any(ids) or not exists(select 1 from public.party_participants pp where pp.party_id=p_party_id and pp.account_id=id) then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
   ids=array_append(ids,id);
  end loop;
 end loop;
 if cardinality(ids)<>(select count(*) from public.party_participants where party_id=p_party_id) or not exists(select 1 from public.parties party where party.id=p_party_id and party.owner_id=any(ids)) then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'INVALID_CONFIGURATION' using errcode='22023';
end $$;
revoke all on function public.validate_party_weight_blocks(uuid,jsonb) from public,anon,authenticated;

create or replace function public.get_party_weights(p_party_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
 if not public.is_party_member(p_party_id) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 select jsonb_build_object(
 'partyId',p.id,'ownerId',p.owner_id,'phase',p.phase,
 'participants',(select jsonb_agg(jsonb_build_object('accountId',pp.account_id,'displayName',coalesce(pr.display_name,'Panita'),'joinedAt',pp.joined_at) order by pp.joined_at,pp.account_id) from public.party_participants pp join public.profiles pr on pr.id=pp.account_id where pp.party_id=p.id),
 'configuration',case when c.party_id is null then null else jsonb_build_object('partyId',c.party_id,'revision',c.revision,'blocks',c.blocks,'confirmedAt',c.confirmed_at,'confirmedBy',c.confirmed_by,'lastRequestId',c.last_request_id,'lastExpectedRevision',c.last_expected_revision) end)
 into result from public.parties p left join public.party_weight_configurations c on c.party_id=p.id where p.id=p_party_id;
 if result is null then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
 if result->>'phase'<>'WEIGHT_CONFIGURATION' then raise exception 'WRONG_PHASE' using errcode='22023'; end if;
 if result->'configuration'='null'::jsonb then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
 return result;
end $$;
revoke all on function public.get_party_weights(uuid) from public,anon;
grant execute on function public.get_party_weights(uuid) to authenticated;

create or replace function public.close_party(p_party_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare p public.parties%rowtype; b jsonb;
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
 select * into p from public.parties where id=p_party_id for update;
 if not found then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
 if p.owner_id<>auth.uid() then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p.phase='LOBBY_OPEN' then
  select jsonb_agg(jsonb_build_object('kind','single','accountId',account_id,'weight',1) order by joined_at,account_id) into b from public.party_participants where party_id=p_party_id;
  perform public.validate_party_weight_blocks(p_party_id,b);
  insert into public.party_weight_configurations(party_id,blocks) values(p_party_id,b);
  update public.parties set phase='WEIGHT_CONFIGURATION' where id=p_party_id;
 end if;
end $$;
revoke all on function public.close_party(uuid) from public,anon;
grant execute on function public.close_party(uuid) to authenticated;

create or replace function public.confirm_party_weights(p_party_id uuid,p_expected_revision bigint,p_request_id uuid,p_blocks jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.parties%rowtype; c public.party_weight_configurations%rowtype; fingerprint text;
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
 select * into p from public.parties where id=p_party_id for update;
 if not found then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
 if p.owner_id<>auth.uid() then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p.phase<>'WEIGHT_CONFIGURATION' then raise exception 'WRONG_PHASE' using errcode='22023'; end if;
 if p_request_id is null or p_expected_revision is null or p_expected_revision<0 or p_expected_revision>9007199254740991 then raise exception 'INVALID_REQUEST' using errcode='22023'; end if;
 select * into c from public.party_weight_configurations where party_id=p_party_id for update;
 if not found then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
 -- JSONB canonicalizes object keys but preserves arrays. Compare full canonical payload as well as request id.
 fingerprint=md5(p_blocks::text);
 if c.last_request_id=p_request_id then
  if c.last_expected_revision<>p_expected_revision or c.last_payload_hash is distinct from fingerprint or c.blocks is distinct from p_blocks then raise exception 'INVALID_REQUEST' using errcode='22023'; end if;
  return public.get_party_weights(p_party_id);
 end if;
 if c.revision<>p_expected_revision then raise exception 'VERSION_CONFLICT' using errcode='40001'; end if;
 perform public.validate_party_weight_blocks(p_party_id,p_blocks);
 if c.revision>=9007199254740991 then raise exception 'INVALID_REQUEST' using errcode='22023'; end if;
 update public.party_weight_configurations set blocks=p_blocks,revision=c.revision+1,confirmed_at=clock_timestamp(),confirmed_by=auth.uid(),last_request_id=p_request_id,last_expected_revision=p_expected_revision,last_payload_hash=fingerprint where party_id=p_party_id;
 return public.get_party_weights(p_party_id);
end $$;
revoke all on function public.confirm_party_weights(uuid,bigint,uuid,jsonb) from public,anon;
grant execute on function public.confirm_party_weights(uuid,bigint,uuid,jsonb) to authenticated;

insert into public.party_weight_configurations(party_id,blocks)
select p.id,jsonb_agg(jsonb_build_object('kind','single','accountId',pp.account_id,'weight',1) order by pp.joined_at,pp.account_id)
from public.parties p join public.party_participants pp on pp.party_id=p.id where p.phase='WEIGHT_CONFIGURATION'
group by p.id on conflict(party_id) do nothing;

-- Source: 011_profile_name_backfill.sql
-- Auth providers may send full_name/name instead of display_name.
-- Keep the profile constraint and preserve user-chosen aliases during backfill.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_display_name text := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'name'), '')
  );
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(v_display_name, 40))
  on conflict (id) do update set display_name = excluded.display_name;
  return new;
end;
$$;

insert into public.profiles (id, display_name)
select u.id, left(coalesce(
  nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
  nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
  nullif(btrim(u.raw_user_meta_data ->> 'name'), '')
), 40)
from auth.users u
on conflict (id) do nothing;

-- Source: 012_party_bills_tables.sql
create table public.party_bills (
 id uuid primary key default gen_random_uuid(),
 party_id uuid not null references public.parties(id) on delete cascade,
 title text not null check(char_length(btrim(title)) between 1 and 40),
 category text not null check(category in ('restaurant','arcade','transport','drinks','other')),
 base_cents bigint not null check(base_cents between 1 and 9007199254740991),
 charge_kind text not null check(charge_kind in ('none','tip','tax')),
 charge_mode text not null check(charge_mode in ('none','percent','fixed')),
 charge_value bigint not null check(charge_value between 0 and 9007199254740991),
 charge_cents bigint not null check(charge_cents between 0 and 9007199254740991),
 total_cents bigint not null check(total_cents between 1 and 9007199254740991),
 weight_revision bigint not null check(weight_revision>0),
 revision bigint not null default 1 check(revision>0),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 deleted_at timestamptz,
 unique(id,party_id),
 check(total_cents=base_cents+charge_cents),
 check((charge_kind='none' and charge_mode='none' and charge_value=0 and charge_cents=0) or (charge_kind<>'none' and charge_mode in ('percent','fixed')))
);
create index party_bills_party_created_idx on public.party_bills(party_id,created_at desc,id desc);
create table public.party_bill_allocations (
 party_id uuid not null,
 bill_id uuid not null,
 account_id uuid not null,
 amount_cents bigint not null check(amount_cents between 0 and 9007199254740991),
 weight_revision bigint not null check(weight_revision>0),
 primary key(bill_id,account_id),
 foreign key(bill_id,party_id) references public.party_bills(id,party_id) on delete cascade,
 foreign key(party_id,account_id) references public.party_participants(party_id,account_id) on delete cascade
);
create table public.party_bills_state (
 party_id uuid primary key references public.parties(id) on delete cascade,
 revision bigint not null default 0 check(revision>=0),
 updated_at timestamptz not null default now()
);
create table public.party_bill_notices (
 id uuid primary key default gen_random_uuid(),
 party_id uuid not null references public.parties(id) on delete cascade,
 recipient_id uuid not null references public.profiles(id) on delete cascade,
 bill_id uuid not null references public.party_bills(id) on delete cascade,
 bills_revision bigint not null,
 change_kind text not null check(change_kind in ('created','updated','deleted')),
 bill_title text not null,
 new_share_cents bigint not null check(new_share_cents>=0),
 previous_share_cents bigint check(previous_share_cents>=0),
 new_balance_cents bigint not null check(new_balance_cents>=0),
 created_at timestamptz not null default now(),
 read_at timestamptz
);
create index party_bill_notices_recipient_idx on public.party_bill_notices(recipient_id,read_at,created_at desc);
create table public.party_bill_requests (
 party_id uuid not null references public.parties(id) on delete cascade,
 request_id uuid not null,
 actor_id uuid not null references public.profiles(id),
 kind text not null,
 payload_hash text not null,
 expected_revision bigint not null,
 resulting_revision bigint not null,
 bill_id uuid,
 created_at timestamptz not null default now(),
 primary key(party_id,request_id)
);
do $$ declare t text; begin
 foreach t in array array['party_bills','party_bill_allocations','party_bills_state','party_bill_notices','party_bill_requests'] loop
  execute format('alter table public.%I enable row level security',t);
 end loop;
end $$;
create policy bills_member_read on public.party_bills for select to authenticated using(public.is_party_member(party_id));
create policy allocations_member_read on public.party_bill_allocations for select to authenticated using(public.is_party_member(party_id));
create policy bills_state_member_read on public.party_bills_state for select to authenticated using(public.is_party_member(party_id));
create policy notices_recipient_read on public.party_bill_notices for select to authenticated using(recipient_id=auth.uid());
create policy notices_recipient_update on public.party_bill_notices for update to authenticated using(recipient_id=auth.uid()) with check(recipient_id=auth.uid());
revoke all on public.party_bills,public.party_bill_allocations,public.party_bills_state,public.party_bill_notices,public.party_bill_requests from anon,authenticated;
grant select on public.party_bills,public.party_bill_allocations,public.party_bills_state to authenticated;
grant select on public.party_bill_notices to authenticated;
grant update(read_at) on public.party_bill_notices to authenticated;
do $$ begin
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='party_bills_state') then alter publication supabase_realtime add table public.party_bills_state; end if;
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='party_bill_notices') then alter publication supabase_realtime add table public.party_bill_notices; end if;
end $$;

-- Source: 013_party_bills_functions.sql
create or replace function public.get_party_bills(p_party_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
 if not public.is_party_member(p_party_id) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 select jsonb_build_object(
  'partyId',p.id,'ownerId',p.owner_id,'currencyCode',p.currency_code,
  'weightsRevision',coalesce(w.revision,0),'billsRevision',coalesce(s.revision,0),
  'participants',(select coalesce(jsonb_agg(jsonb_build_object('accountId',pp.account_id,'displayName',coalesce(pr.display_name,'Panita'),'joinedAt',pp.joined_at) order by pp.joined_at,pp.account_id),'[]') from public.party_participants pp join public.profiles pr on pr.id=pp.account_id where pp.party_id=p.id),
  'bills',(select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'partyId',b.party_id,'title',b.title,'category',b.category,'baseCents',b.base_cents,'charge',case when b.charge_kind='none' then jsonb_build_object('kind','none') when b.charge_mode='percent' then jsonb_build_object('kind',b.charge_kind,'mode','percent','basisPoints',b.charge_value) else jsonb_build_object('kind',b.charge_kind,'mode','fixed','fixedCents',b.charge_value) end,'chargeCents',b.charge_cents,'totalCents',b.total_cents,'weightRevision',b.weight_revision,'revision',b.revision,'createdAt',b.created_at,'updatedAt',b.updated_at,'deletedAt',b.deleted_at,'allocations',(select coalesce(jsonb_agg(jsonb_build_object('billId',a.bill_id,'accountId',a.account_id,'amountCents',a.amount_cents,'weightRevision',a.weight_revision)),'[]') from public.party_bill_allocations a where a.bill_id=b.id)) order by b.created_at desc,b.id desc),'[]') from public.party_bills b where b.party_id=p.id and b.deleted_at is null),
  'balances',(select coalesce(jsonb_agg(jsonb_build_object('accountId',pp.account_id,'amountCents',coalesce(x.amount,0)) order by pp.joined_at,pp.account_id),'[]') from public.party_participants pp left join (select a.account_id,sum(a.amount_cents)::bigint amount from public.party_bill_allocations a join public.party_bills b on b.id=a.bill_id where b.party_id=p.id and b.deleted_at is null group by a.account_id) x on x.account_id=pp.account_id where pp.party_id=p.id),
  'notices',(select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'partyId',n.party_id,'recipientId',n.recipient_id,'billId',n.bill_id,'billsRevision',n.bills_revision,'changeKind',n.change_kind,'billTitle',n.bill_title,'newShareCents',n.new_share_cents,'previousShareCents',n.previous_share_cents,'newBalanceCents',n.new_balance_cents,'createdAt',n.created_at,'readAt',n.read_at) order by n.created_at desc),'[]') from public.party_bill_notices n where n.party_id=p.id and n.recipient_id=auth.uid()),
  'unreadCount',(select count(*) from public.party_bill_notices n where n.party_id=p.id and n.recipient_id=auth.uid() and n.read_at is null)
 ) into result from public.parties p left join public.party_weight_configurations w on w.party_id=p.id left join public.party_bills_state s on s.party_id=p.id where p.id=p_party_id;
 if result is null then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
 if coalesce((result->>'weightsRevision')::bigint,0)=0 then raise exception 'WEIGHTS_UNCONFIRMED' using errcode='22023'; end if;
 return result;
end $$;
revoke all on function public.get_party_bills(uuid) from public,anon;
grant execute on function public.get_party_bills(uuid) to authenticated;

create or replace function public.mark_party_bill_notices_read(p_party_id uuid,p_notice_ids uuid[])
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
 if not public.is_party_member(p_party_id) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 update public.party_bill_notices set read_at=coalesce(read_at,clock_timestamp()) where party_id=p_party_id and recipient_id=auth.uid() and id=any(p_notice_ids);
 return public.get_party_bills(p_party_id);
end $$;
revoke all on function public.mark_party_bill_notices_read(uuid,uuid[]) from public,anon;
grant execute on function public.mark_party_bill_notices_read(uuid,uuid[]) to authenticated;

create or replace function public.mutate_party_bill(p_party_id uuid,p_request_id uuid,p_expected_bills_revision bigint,p_kind text,p_bill_id uuid,p_draft jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); p public.parties%rowtype; w public.party_weight_configurations%rowtype; st public.party_bills_state%rowtype;
 b public.party_bills%rowtype; new_id uuid; rev bigint; title_value text; cat text; base bigint; ck text; cm text; cv bigint; cc bigint; total bigint; payload text; old jsonb; person record; share bigint;
begin
 if actor is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
 select * into p from public.parties where id=p_party_id for update;
 if not found then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
 if p.owner_id<>actor then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 select * into w from public.party_weight_configurations where party_id=p_party_id for update;
 if not found or w.revision=0 or w.confirmed_at is null then raise exception 'WEIGHTS_UNCONFIRMED' using errcode='22023'; end if;
 insert into public.party_bills_state(party_id) values(p_party_id) on conflict do nothing;
 select * into st from public.party_bills_state where party_id=p_party_id for update;
 payload=coalesce(p_draft::text,'null')||':'||coalesce(p_bill_id::text,'');
 if exists(select 1 from public.party_bill_requests r where r.party_id=p_party_id and r.request_id=p_request_id) then
  if not exists(select 1 from public.party_bill_requests r where r.party_id=p_party_id and r.request_id=p_request_id and r.actor_id=actor and r.kind=p_kind and r.payload_hash=md5(payload) and r.expected_revision=p_expected_bills_revision) then raise exception 'INVALID_REQUEST' using errcode='22023'; end if;
  return jsonb_build_object('snapshot',public.get_party_bills(p_party_id),'replay',true);
 end if;
 if p_expected_bills_revision<>st.revision then raise exception 'VERSION_CONFLICT' using errcode='40001'; end if;
 if p_kind not in ('create','update','delete') or p_request_id is null or p_expected_bills_revision is null then raise exception 'INVALID_REQUEST' using errcode='22023'; end if;
 if p_kind='create' then
  if p_draft is null or p_bill_id is not null then raise exception 'INVALID_BILL' using errcode='22023'; end if;
  new_id=gen_random_uuid();
 else
  select * into b from public.party_bills where id=p_bill_id and party_id=p_party_id and deleted_at is null for update;
  if not found then raise exception 'BILL_NOT_FOUND' using errcode='P0002'; end if;
  new_id=b.id;
 end if;
 if p_kind<>'delete' then
  title_value=btrim(p_draft->>'title'); cat=p_draft->>'category'; base=(p_draft->>'baseCents')::bigint;
  ck=p_draft#>>'{charge,kind}'; cm=coalesce(p_draft#>>'{charge,mode}','none');
  if cm='percent' then cv=(p_draft#>>'{charge,basisPoints}')::bigint; cc=floor((base::numeric*cv+5000)/10000)::bigint;
  elsif cm='fixed' then cv=(p_draft#>>'{charge,fixedCents}')::bigint; cc=cv;
  else cv=0;cc=0;cm='none'; end if;
  total=base+cc;
  if char_length(title_value) not between 1 and 40 or cat not in ('restaurant','arcade','transport','drinks','other') or base<1 or base>9007199254740991 or ck not in ('none','tip','tax') or cm not in ('none','percent','fixed') or cv<0 or (cm='percent' and cv>10000) or total>9007199254740991 then raise exception 'INVALID_BILL' using errcode='22023'; end if;
  if p_kind='create' then insert into public.party_bills(id,party_id,title,category,base_cents,charge_kind,charge_mode,charge_value,charge_cents,total_cents,weight_revision) values(new_id,p_party_id,title_value,cat,base,ck,cm,cv,cc,total,w.revision);
  else update public.party_bills set title=title_value,category=cat,base_cents=base,charge_kind=ck,charge_mode=cm,charge_value=cv,charge_cents=cc,total_cents=total,revision=revision+1,updated_at=clock_timestamp() where id=new_id; end if;
  delete from public.party_bill_allocations where bill_id=new_id;
  with people as (
   select pp.account_id,pp.joined_at,
    (select case when block->>'kind'='single' then (block->>'weight')::numeric*2 else (block->>'weight')::numeric end from jsonb_array_elements(w.blocks) block where (block->>'kind'='single' and block->>'accountId'=pp.account_id::text) or (block->>'kind'='pair' and exists(select 1 from jsonb_array_elements(block->'members') m where m->>'accountId'=pp.account_id::text))) units,
    (select sum((block->>'weight')::numeric) from jsonb_array_elements(w.blocks) block)*2 denom
   from public.party_participants pp where pp.party_id=p_party_id
  ), calc as (select *,floor(total*units/denom)::bigint flo,(total*units/denom-floor(total*units/denom)) rem from people), ranked as (select *,row_number() over(order by rem desc,joined_at,account_id) rn,sum(flo) over() flo_sum from calc)
  insert into public.party_bill_allocations(party_id,bill_id,account_id,amount_cents,weight_revision)
  select p_party_id,new_id,account_id,flo+case when rn<=total-flo_sum then 1 else 0 end,w.revision from ranked;
 else
  update public.party_bills set deleted_at=clock_timestamp(),updated_at=clock_timestamp(),revision=revision+1 where id=new_id;
 end if;
 rev=st.revision+1;update public.party_bills_state set revision=rev,updated_at=clock_timestamp() where party_id=p_party_id;
 for person in select account_id from public.party_participants where party_id=p_party_id loop
  select coalesce(a.amount_cents,0) into share from public.party_bill_allocations a where a.bill_id=new_id and a.account_id=person.account_id;
  insert into public.party_bill_notices(party_id,recipient_id,bill_id,bills_revision,change_kind,bill_title,new_share_cents,new_balance_cents)
  select p_party_id,person.account_id,new_id,rev,case p_kind when 'create' then 'created' when 'update' then 'updated' else 'deleted' end,coalesce((select title from public.party_bills where id=new_id),b.title),case when p_kind='delete' then 0 else coalesce(share,0) end,coalesce((select sum(a.amount_cents) from public.party_bill_allocations a join public.party_bills x on x.id=a.bill_id where x.party_id=p_party_id and x.deleted_at is null and a.account_id=person.account_id),0);
 end loop;
 insert into public.party_bill_requests(party_id,request_id,actor_id,kind,payload_hash,expected_revision,resulting_revision,bill_id) values(p_party_id,p_request_id,actor,p_kind,md5(payload),p_expected_bills_revision,rev,new_id);
 return jsonb_build_object('snapshot',public.get_party_bills(p_party_id),'replay',false);
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'INVALID_BILL' using errcode='22023';
end $$;
revoke all on function public.mutate_party_bill(uuid,uuid,bigint,text,uuid,jsonb) from public,anon;
grant execute on function public.mutate_party_bill(uuid,uuid,bigint,text,uuid,jsonb) to authenticated;

-- Source: 014_freeze_party_weights_after_bills.sql
create or replace function public.confirm_party_weights(p_party_id uuid,p_expected_revision bigint,p_request_id uuid,p_blocks jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.parties%rowtype; c public.party_weight_configurations%rowtype; fingerprint text;
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
 select * into p from public.parties where id=p_party_id for update;
 if not found then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
 if p.owner_id<>auth.uid() then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p.phase<>'WEIGHT_CONFIGURATION' then raise exception 'WRONG_PHASE' using errcode='22023'; end if;
 if exists(select 1 from public.party_bills where party_id=p_party_id) then raise exception 'BILLS_EXIST' using errcode='22023'; end if;
 if p_request_id is null or p_expected_revision is null or p_expected_revision<0 or p_expected_revision>9007199254740991 then raise exception 'INVALID_REQUEST' using errcode='22023'; end if;
 select * into c from public.party_weight_configurations where party_id=p_party_id for update;
 if not found then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
 fingerprint=md5(p_blocks::text);
 if c.last_request_id=p_request_id then
  if c.last_expected_revision<>p_expected_revision or c.last_payload_hash is distinct from fingerprint or c.blocks is distinct from p_blocks then raise exception 'INVALID_REQUEST' using errcode='22023'; end if;
  return public.get_party_weights(p_party_id);
 end if;
 if c.revision<>p_expected_revision then raise exception 'VERSION_CONFLICT' using errcode='40001'; end if;
 perform public.validate_party_weight_blocks(p_party_id,p_blocks);
 if c.revision>=9007199254740991 then raise exception 'INVALID_REQUEST' using errcode='22023'; end if;
 update public.party_weight_configurations set blocks=p_blocks,revision=c.revision+1,confirmed_at=clock_timestamp(),confirmed_by=auth.uid(),last_request_id=p_request_id,last_expected_revision=p_expected_revision,last_payload_hash=fingerprint where party_id=p_party_id;
 return public.get_party_weights(p_party_id);
end $$;
revoke all on function public.confirm_party_weights(uuid,bigint,uuid,jsonb) from public,anon;
grant execute on function public.confirm_party_weights(uuid,bigint,uuid,jsonb) to authenticated;

-- Source: 015_party_bill_participants.sql
-- NULL preserves the original all-participants behavior for existing bills.
alter table public.party_bills add column included_participant_ids uuid[];
alter table public.party_bills add constraint party_bills_nonempty_participants
 check (included_participant_ids is null or cardinality(included_participant_ids) > 0);

create or replace function public.get_party_bills(p_party_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
 if not public.is_party_member(p_party_id) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 select jsonb_build_object(
  'partyId',p.id,'ownerId',p.owner_id,'currencyCode',p.currency_code,
  'weightsRevision',coalesce(w.revision,0),'billsRevision',coalesce(s.revision,0),
  'participants',(select coalesce(jsonb_agg(jsonb_build_object('accountId',pp.account_id,'displayName',coalesce(pr.display_name,'Panita'),'joinedAt',pp.joined_at) order by pp.joined_at,pp.account_id),'[]') from public.party_participants pp join public.profiles pr on pr.id=pp.account_id where pp.party_id=p.id),
  'bills',(select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'partyId',b.party_id,'title',b.title,'category',b.category,'baseCents',b.base_cents,'charge',case when b.charge_kind='none' then jsonb_build_object('kind','none') when b.charge_mode='percent' then jsonb_build_object('kind',b.charge_kind,'mode','percent','basisPoints',b.charge_value) else jsonb_build_object('kind',b.charge_kind,'mode','fixed','fixedCents',b.charge_value) end,'chargeCents',b.charge_cents,'totalCents',b.total_cents,'weightRevision',b.weight_revision,'revision',b.revision,'createdAt',b.created_at,'updatedAt',b.updated_at,'deletedAt',b.deleted_at,'includedParticipantIds',b.included_participant_ids,'allocations',(select coalesce(jsonb_agg(jsonb_build_object('billId',a.bill_id,'accountId',a.account_id,'amountCents',a.amount_cents,'weightRevision',a.weight_revision)),'[]') from public.party_bill_allocations a where a.bill_id=b.id)) order by b.created_at desc,b.id desc),'[]') from public.party_bills b where b.party_id=p.id and b.deleted_at is null),
  'balances',(select coalesce(jsonb_agg(jsonb_build_object('accountId',pp.account_id,'amountCents',coalesce(x.amount,0)) order by pp.joined_at,pp.account_id),'[]') from public.party_participants pp left join (select a.account_id,sum(a.amount_cents)::bigint amount from public.party_bill_allocations a join public.party_bills b on b.id=a.bill_id where b.party_id=p.id and b.deleted_at is null group by a.account_id) x on x.account_id=pp.account_id where pp.party_id=p.id),
  'notices',(select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'partyId',n.party_id,'recipientId',n.recipient_id,'billId',n.bill_id,'billsRevision',n.bills_revision,'changeKind',n.change_kind,'billTitle',n.bill_title,'newShareCents',n.new_share_cents,'previousShareCents',n.previous_share_cents,'newBalanceCents',n.new_balance_cents,'createdAt',n.created_at,'readAt',n.read_at) order by n.created_at desc),'[]') from public.party_bill_notices n where n.party_id=p.id and n.recipient_id=auth.uid()),
  'unreadCount',(select count(*) from public.party_bill_notices n where n.party_id=p.id and n.recipient_id=auth.uid() and n.read_at is null)
 ) into result from public.parties p left join public.party_weight_configurations w on w.party_id=p.id left join public.party_bills_state s on s.party_id=p.id where p.id=p_party_id;
 if result is null then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
 if coalesce((result->>'weightsRevision')::bigint,0)=0 then raise exception 'WEIGHTS_UNCONFIRMED' using errcode='22023'; end if;
 return result;
end $$;
revoke all on function public.get_party_bills(uuid) from public,anon;
grant execute on function public.get_party_bills(uuid) to authenticated;

create or replace function public.mutate_party_bill(p_party_id uuid,p_request_id uuid,p_expected_bills_revision bigint,p_kind text,p_bill_id uuid,p_draft jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); p public.parties%rowtype; w public.party_weight_configurations%rowtype; st public.party_bills_state%rowtype;
 b public.party_bills%rowtype; new_id uuid; rev bigint; title_value text; cat text; base bigint; ck text; cm text; cv bigint; cc bigint; total bigint; payload text;
 selected_ids uuid[]; previous_ids uuid[]; previous_shares jsonb;
begin
 if actor is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
 select * into p from public.parties where id=p_party_id for update;
 if not found then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
 if p.owner_id<>actor then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 select * into w from public.party_weight_configurations where party_id=p_party_id for update;
 if not found or w.revision=0 or w.confirmed_at is null then raise exception 'WEIGHTS_UNCONFIRMED' using errcode='22023'; end if;
 insert into public.party_bills_state(party_id) values(p_party_id) on conflict do nothing;
 select * into st from public.party_bills_state where party_id=p_party_id for update;
 payload=coalesce(p_draft::text,'null')||':'||coalesce(p_bill_id::text,'');
 if exists(select 1 from public.party_bill_requests r where r.party_id=p_party_id and r.request_id=p_request_id) then
  if not exists(select 1 from public.party_bill_requests r where r.party_id=p_party_id and r.request_id=p_request_id and r.actor_id=actor and r.kind=p_kind and r.payload_hash=md5(payload) and r.expected_revision=p_expected_bills_revision) then raise exception 'INVALID_REQUEST' using errcode='22023'; end if;
  return jsonb_build_object('snapshot',public.get_party_bills(p_party_id),'replay',true);
 end if;
 if p_expected_bills_revision<>st.revision then raise exception 'VERSION_CONFLICT' using errcode='40001'; end if;
 if p_kind not in ('create','update','delete') or p_request_id is null or p_expected_bills_revision is null then raise exception 'INVALID_REQUEST' using errcode='22023'; end if;
 if p_kind='create' then
  if p_draft is null or p_bill_id is not null then raise exception 'INVALID_BILL' using errcode='22023'; end if;
  new_id=gen_random_uuid();
 else
  select * into b from public.party_bills where id=p_bill_id and party_id=p_party_id and deleted_at is null for update;
  if not found then raise exception 'BILL_NOT_FOUND' using errcode='P0002'; end if;
  new_id=b.id;
  previous_ids=b.included_participant_ids;
  select jsonb_object_agg(account_id::text, amount_cents) into previous_shares
   from public.party_bill_allocations where bill_id=new_id;
 end if;
 if p_kind<>'delete' then
  -- A legacy edit omits this field. Explicit JSON null restores all participants.
  selected_ids=previous_ids;
  if p_draft ? 'includedParticipantIds' then
   if p_draft->'includedParticipantIds' = 'null'::jsonb then
    selected_ids=null;
   else
    if jsonb_typeof(p_draft->'includedParticipantIds') <> 'array' then
     raise exception 'INVALID_BILL' using errcode='22023';
    end if;
    select array(select value::uuid from jsonb_array_elements_text(p_draft->'includedParticipantIds')) into selected_ids;
   end if;
  end if;
  if selected_ids is not null and (
    cardinality(selected_ids)=0 or
    cardinality(selected_ids)<>(select count(*) from public.party_participants pp
      where pp.party_id=p_party_id and pp.account_id=any(selected_ids))
  ) then
   raise exception 'INVALID_BILL' using errcode='22023';
  end if;
  title_value=btrim(p_draft->>'title'); cat=p_draft->>'category'; base=(p_draft->>'baseCents')::bigint;
  ck=p_draft#>>'{charge,kind}'; cm=coalesce(p_draft#>>'{charge,mode}','none');
  if cm='percent' then cv=(p_draft#>>'{charge,basisPoints}')::bigint; cc=floor((base::numeric*cv+5000)/10000)::bigint;
  elsif cm='fixed' then cv=(p_draft#>>'{charge,fixedCents}')::bigint; cc=cv;
  else cv=0;cc=0;cm='none'; end if;
  total=base+cc;
  if char_length(title_value) not between 1 and 40 or cat not in ('restaurant','arcade','transport','drinks','other') or base<1 or base>9007199254740991 or ck not in ('none','tip','tax') or cm not in ('none','percent','fixed') or cv<0 or (cm='percent' and cv>10000) or total>9007199254740991 then raise exception 'INVALID_BILL' using errcode='22023'; end if;
  if p_kind='create' then insert into public.party_bills(id,party_id,title,category,base_cents,charge_kind,charge_mode,charge_value,charge_cents,total_cents,weight_revision,included_participant_ids) values(new_id,p_party_id,title_value,cat,base,ck,cm,cv,cc,total,w.revision,selected_ids);
  else update public.party_bills set title=title_value,category=cat,base_cents=base,charge_kind=ck,charge_mode=cm,charge_value=cv,charge_cents=cc,total_cents=total,included_participant_ids=selected_ids,revision=revision+1,updated_at=clock_timestamp() where id=new_id; end if;
  delete from public.party_bill_allocations where bill_id=new_id;
  with blocks as (
   select block from jsonb_array_elements(w.blocks) as entries(block)
  ), candidates as (
   select (block->>'accountId')::uuid as account_id, (block->>'weight')::numeric * 2 as units
   from blocks where block->>'kind'='single'
   union all
   select (member->>'accountId')::uuid,
    case when selected_ids is null or not exists (
      select 1 from jsonb_array_elements(block->'members') as siblings(sibling)
      where not ((sibling->>'accountId')::uuid=any(selected_ids))
    ) then (block->>'weight')::numeric
    else (member->>'previousWeight')::numeric * 2 end
   from (select block from blocks where block->>'kind'='pair') as pairs
   cross join lateral jsonb_array_elements(pairs.block->'members') as members(member)
  ), included as (
   select pp.account_id,pp.joined_at,candidates.units,sum(candidates.units) over() as denom
   from candidates join public.party_participants pp on pp.account_id=candidates.account_id
   where pp.party_id=p_party_id and (selected_ids is null or pp.account_id=any(selected_ids))
  ), portions as (
   select *,div(total*units,denom)::bigint as flo,mod(total*units,denom) as rem from included
  ), ranked as (
   select *,row_number() over(order by rem desc,joined_at,account_id) as rn,sum(flo) over() as flo_sum
   from portions
  )
  insert into public.party_bill_allocations(party_id,bill_id,account_id,amount_cents,weight_revision)
  select p_party_id,new_id,pp.account_id,
   coalesce(ranked.flo + case when ranked.rn<=total-ranked.flo_sum then 1 else 0 end,0),w.revision
  from public.party_participants pp left join ranked on ranked.account_id=pp.account_id
  where pp.party_id=p_party_id;
 else
  update public.party_bills set deleted_at=clock_timestamp(),updated_at=clock_timestamp(),revision=revision+1 where id=new_id;
 end if;
 rev=st.revision+1;update public.party_bills_state set revision=rev,updated_at=clock_timestamp() where party_id=p_party_id;
 with recipients as (
  select pp.account_id,
   (p_kind<>'create' and (previous_ids is null or pp.account_id=any(previous_ids))) as was_included,
   (p_kind<>'delete' and (selected_ids is null or pp.account_id=any(selected_ids))) as is_included
  from public.party_participants pp where pp.party_id=p_party_id
 ), balances as (
  select a.account_id,sum(a.amount_cents) as amount
  from public.party_bill_allocations a join public.party_bills bill on bill.id=a.bill_id
  where bill.party_id=p_party_id and bill.deleted_at is null group by a.account_id
 )
 insert into public.party_bill_notices(
  party_id,recipient_id,bill_id,bills_revision,change_kind,bill_title,
  new_share_cents,previous_share_cents,new_balance_cents
 )
 select p_party_id,r.account_id,new_id,rev,
  case p_kind when 'create' then 'created' when 'update' then 'updated' else 'deleted' end,
  coalesce(title_value,b.title),
  case when r.is_included then coalesce(a.amount_cents,0) else 0 end,
  case when r.was_included then coalesce((previous_shares->>r.account_id::text)::bigint,0) end,
  coalesce(balances.amount,0)
 from recipients r
 left join balances on balances.account_id=r.account_id
 left join public.party_bill_allocations a on a.bill_id=new_id and a.account_id=r.account_id
 where r.was_included or r.is_included;
 insert into public.party_bill_requests(party_id,request_id,actor_id,kind,payload_hash,expected_revision,resulting_revision,bill_id) values(p_party_id,p_request_id,actor,p_kind,md5(payload),p_expected_bills_revision,rev,new_id);
 return jsonb_build_object('snapshot',public.get_party_bills(p_party_id),'replay',false);
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'INVALID_BILL' using errcode='22023';
end $$;
revoke all on function public.mutate_party_bill(uuid,uuid,bigint,text,uuid,jsonb) from public,anon;
grant execute on function public.mutate_party_bill(uuid,uuid,bigint,text,uuid,jsonb) to authenticated;

notify pgrst, 'reload schema';

-- Source: 016_hierarchical_party_bill_weights.sql
create or replace function public.validate_party_weight_blocks(p_party_id uuid,p_blocks jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare b jsonb; m jsonb; ids uuid[]='{}'; id uuid; members jsonb;
begin
 if p_blocks is null or jsonb_typeof(p_blocks)<>'array' or jsonb_array_length(p_blocks)=0 then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
 for b in select value from jsonb_array_elements(p_blocks) loop
  if jsonb_typeof(b)<>'object' or jsonb_typeof(b->'weight') is distinct from 'number' then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
  if (b->>'weight')::numeric<1 or (b->>'weight')::numeric>9007199254740991 or trunc((b->>'weight')::numeric)<>(b->>'weight')::numeric then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
  if b->>'kind'='single' then
   if (select count(*) from jsonb_object_keys(b))<>3 or not(b ?& array['kind','accountId','weight']) then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
   members=jsonb_build_array(jsonb_build_object('accountId',b->'accountId','previousWeight',1));
  elsif b->>'kind'='pair' then
   if (select count(*) from jsonb_object_keys(b))<>3 or not(b ?& array['kind','members','weight']) or jsonb_typeof(b->'members') is distinct from 'array' then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
   members=b->'members';
   if jsonb_array_length(members)<>2 then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
  else raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
  for m in select value from jsonb_array_elements(members) loop
   if jsonb_typeof(m)<>'object' or (select count(*) from jsonb_object_keys(m))<>(case when m ? 'internalWeight' then 3 else 2 end) or not(m ?& array['accountId','previousWeight']) or jsonb_typeof(m->'accountId') is distinct from 'string' or jsonb_typeof(m->'previousWeight') is distinct from 'number' then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
   if (m->>'previousWeight')::numeric<1 or (m->>'previousWeight')::numeric>9007199254740991 or trunc((m->>'previousWeight')::numeric)<>(m->>'previousWeight')::numeric then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
   if m ? 'internalWeight' then
    if jsonb_typeof(m->'internalWeight') is distinct from 'number' then
     raise exception 'INVALID_CONFIGURATION' using errcode='22023';
    end if;
    if (m->>'internalWeight')::numeric<1 or (m->>'internalWeight')::numeric>9007199254740991
      or trunc((m->>'internalWeight')::numeric)<>(m->>'internalWeight')::numeric then
     raise exception 'INVALID_CONFIGURATION' using errcode='22023';
    end if;
   end if;
   id=(m->>'accountId')::uuid;
   if m->>'accountId' <> id::text then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
   if id=any(ids) or not exists(select 1 from public.party_participants pp where pp.party_id=p_party_id and pp.account_id=id) then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
   ids=array_append(ids,id);
  end loop;
 end loop;
 if cardinality(ids)<>(select count(*) from public.party_participants where party_id=p_party_id) or not exists(select 1 from public.parties party where party.id=p_party_id and party.owner_id=any(ids)) then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'INVALID_CONFIGURATION' using errcode='22023';
end $$;
revoke all on function public.validate_party_weight_blocks(uuid,jsonb) from public,anon,authenticated;


-- External cents belong to blocks. Only the second pass uses internal weights.
create function public.allocate_party_bill_cents(
 p_party_id uuid, p_blocks jsonb, p_included_ids uuid[], p_total_cents bigint
)
returns table(account_id uuid, amount_cents bigint)
language sql stable set search_path='' as $$
 with blocks as (
  select block, block_no, (block->>'weight')::numeric as group_weight
  from jsonb_array_elements(p_blocks) with ordinality as entries(block, block_no)
 ), members as (
  select block_no, group_weight, (block->>'accountId')::uuid as account_id, 1::numeric as internal_weight
  from blocks where block->>'kind'='single'
  union all
  select block_no, group_weight, (member->>'accountId')::uuid,
   coalesce((member->>'internalWeight')::numeric,1)
  from blocks
  cross join lateral jsonb_array_elements(block->'members') as entries(member)
  where block->>'kind'='pair'
 ), active as (
  select m.*, pp.joined_at
  from members m join public.party_participants pp on pp.account_id=m.account_id
  where pp.party_id=p_party_id and (p_included_ids is null or pp.account_id=any(p_included_ids))
 ), active_blocks as (
  -- Use the earliest active member as the tie-break for the block.
  select distinct on (block_no) block_no,group_weight,joined_at,account_id
  from active order by block_no,joined_at,account_id
 ), group_units as (
  select *,sum(group_weight) over() as total_group_weight from active_blocks
 ), group_quotients as (
  select *,div(p_total_cents*group_weight,total_group_weight) as whole,
    mod(p_total_cents*group_weight,total_group_weight) as remainder
  from group_units
 ), group_ranked as (
  select *,row_number() over(order by remainder desc,joined_at,account_id) as rank,
    sum(whole) over() as distributed
  from group_quotients
 ), group_cents as (
  select block_no,whole+case when rank<=p_total_cents-distributed then 1 else 0 end as cents
  from group_ranked
 ), member_units as (
  select active.*,group_cents.cents,sum(active.internal_weight) over(partition by active.block_no) as internal_total
  from active join group_cents using (block_no)
 ), member_quotients as (
  select *,div(cents*internal_weight,internal_total) as whole,
    mod(cents*internal_weight,internal_total) as remainder
  from member_units
 ), member_ranked as (
  select *,row_number() over(partition by block_no order by remainder desc,joined_at,account_id) as rank,
    sum(whole) over(partition by block_no) as distributed
  from member_quotients
 )
 select pp.account_id,coalesce((r.whole+case when r.rank<=r.cents-r.distributed then 1 else 0 end)::bigint,0)
 from public.party_participants pp left join member_ranked r on r.account_id=pp.account_id
 where pp.party_id=p_party_id;
$$;
revoke all on function public.allocate_party_bill_cents(uuid,jsonb,uuid[],bigint) from public,anon,authenticated;

create or replace function public.mutate_party_bill(p_party_id uuid,p_request_id uuid,p_expected_bills_revision bigint,p_kind text,p_bill_id uuid,p_draft jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); p public.parties%rowtype; w public.party_weight_configurations%rowtype; st public.party_bills_state%rowtype;
 b public.party_bills%rowtype; new_id uuid; rev bigint; title_value text; cat text; base bigint; ck text; cm text; cv bigint; cc bigint; total bigint; payload text;
 selected_ids uuid[]; previous_ids uuid[]; previous_shares jsonb;
begin
 if actor is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
 select * into p from public.parties where id=p_party_id for update;
 if not found then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
 if p.owner_id<>actor then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 select * into w from public.party_weight_configurations where party_id=p_party_id for update;
 if not found or w.revision=0 or w.confirmed_at is null then raise exception 'WEIGHTS_UNCONFIRMED' using errcode='22023'; end if;
 insert into public.party_bills_state(party_id) values(p_party_id) on conflict do nothing;
 select * into st from public.party_bills_state where party_id=p_party_id for update;
 payload=coalesce(p_draft::text,'null')||':'||coalesce(p_bill_id::text,'');
 if exists(select 1 from public.party_bill_requests r where r.party_id=p_party_id and r.request_id=p_request_id) then
  if not exists(select 1 from public.party_bill_requests r where r.party_id=p_party_id and r.request_id=p_request_id and r.actor_id=actor and r.kind=p_kind and r.payload_hash=md5(payload) and r.expected_revision=p_expected_bills_revision) then raise exception 'INVALID_REQUEST' using errcode='22023'; end if;
  return jsonb_build_object('snapshot',public.get_party_bills(p_party_id),'replay',true);
 end if;
 if p_expected_bills_revision<>st.revision then raise exception 'VERSION_CONFLICT' using errcode='40001'; end if;
 if p_kind not in ('create','update','delete') or p_request_id is null or p_expected_bills_revision is null then raise exception 'INVALID_REQUEST' using errcode='22023'; end if;
 if p_kind='create' then
  if p_draft is null or p_bill_id is not null then raise exception 'INVALID_BILL' using errcode='22023'; end if;
  new_id=gen_random_uuid();
 else
  select * into b from public.party_bills where id=p_bill_id and party_id=p_party_id and deleted_at is null for update;
  if not found then raise exception 'BILL_NOT_FOUND' using errcode='P0002'; end if;
  new_id=b.id;
  previous_ids=b.included_participant_ids;
  select jsonb_object_agg(account_id::text, amount_cents) into previous_shares
   from public.party_bill_allocations where bill_id=new_id;
 end if;
 if p_kind<>'delete' then
  -- A legacy edit omits this field. Explicit JSON null restores all participants.
  selected_ids=previous_ids;
  if p_draft ? 'includedParticipantIds' then
   if p_draft->'includedParticipantIds' = 'null'::jsonb then
    selected_ids=null;
   else
    if jsonb_typeof(p_draft->'includedParticipantIds') <> 'array' then
     raise exception 'INVALID_BILL' using errcode='22023';
    end if;
    select array(select value::uuid from jsonb_array_elements_text(p_draft->'includedParticipantIds')) into selected_ids;
   end if;
  end if;
  if selected_ids is not null and (
    cardinality(selected_ids)=0 or
    cardinality(selected_ids)<>(select count(*) from public.party_participants pp
      where pp.party_id=p_party_id and pp.account_id=any(selected_ids))
  ) then
   raise exception 'INVALID_BILL' using errcode='22023';
  end if;
  title_value=btrim(p_draft->>'title'); cat=p_draft->>'category'; base=(p_draft->>'baseCents')::bigint;
  ck=p_draft#>>'{charge,kind}'; cm=coalesce(p_draft#>>'{charge,mode}','none');
  if cm='percent' then cv=(p_draft#>>'{charge,basisPoints}')::bigint; cc=floor((base::numeric*cv+5000)/10000)::bigint;
  elsif cm='fixed' then cv=(p_draft#>>'{charge,fixedCents}')::bigint; cc=cv;
  else cv=0;cc=0;cm='none'; end if;
  total=base+cc;
  if char_length(title_value) not between 1 and 40 or cat not in ('restaurant','arcade','transport','drinks','other') or base<1 or base>9007199254740991 or ck not in ('none','tip','tax') or cm not in ('none','percent','fixed') or cv<0 or (cm='percent' and cv>10000) or total>9007199254740991 then raise exception 'INVALID_BILL' using errcode='22023'; end if;
  if p_kind='create' then insert into public.party_bills(id,party_id,title,category,base_cents,charge_kind,charge_mode,charge_value,charge_cents,total_cents,weight_revision,included_participant_ids) values(new_id,p_party_id,title_value,cat,base,ck,cm,cv,cc,total,w.revision,selected_ids);
  else update public.party_bills set title=title_value,category=cat,base_cents=base,charge_kind=ck,charge_mode=cm,charge_value=cv,charge_cents=cc,total_cents=total,included_participant_ids=selected_ids,revision=revision+1,updated_at=clock_timestamp() where id=new_id; end if;
  delete from public.party_bill_allocations where bill_id=new_id;
  insert into public.party_bill_allocations(party_id,bill_id,account_id,amount_cents,weight_revision)
  select p_party_id,new_id,a.account_id,a.amount_cents,w.revision
  from public.allocate_party_bill_cents(p_party_id,w.blocks,selected_ids,total) a;
 else
  update public.party_bills set deleted_at=clock_timestamp(),updated_at=clock_timestamp(),revision=revision+1 where id=new_id;
 end if;
 rev=st.revision+1;update public.party_bills_state set revision=rev,updated_at=clock_timestamp() where party_id=p_party_id;
 with recipients as (
  select pp.account_id,
   (p_kind<>'create' and (previous_ids is null or pp.account_id=any(previous_ids))) as was_included,
   (p_kind<>'delete' and (selected_ids is null or pp.account_id=any(selected_ids))) as is_included
  from public.party_participants pp where pp.party_id=p_party_id
 ), balances as (
  select a.account_id,sum(a.amount_cents) as amount
  from public.party_bill_allocations a join public.party_bills bill on bill.id=a.bill_id
  where bill.party_id=p_party_id and bill.deleted_at is null group by a.account_id
 )
 insert into public.party_bill_notices(
  party_id,recipient_id,bill_id,bills_revision,change_kind,bill_title,
  new_share_cents,previous_share_cents,new_balance_cents
 )
 select p_party_id,r.account_id,new_id,rev,
  case p_kind when 'create' then 'created' when 'update' then 'updated' else 'deleted' end,
  coalesce(title_value,b.title),
  case when r.is_included then coalesce(a.amount_cents,0) else 0 end,
  case when r.was_included then coalesce((previous_shares->>r.account_id::text)::bigint,0) end,
  coalesce(balances.amount,0)
 from recipients r
 left join balances on balances.account_id=r.account_id
 left join public.party_bill_allocations a on a.bill_id=new_id and a.account_id=r.account_id
 where r.was_included or r.is_included;
 insert into public.party_bill_requests(party_id,request_id,actor_id,kind,payload_hash,expected_revision,resulting_revision,bill_id) values(p_party_id,p_request_id,actor,p_kind,md5(payload),p_expected_bills_revision,rev,new_id);
 return jsonb_build_object('snapshot',public.get_party_bills(p_party_id),'replay',false);
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'INVALID_BILL' using errcode='22023';
end $$;
revoke all on function public.mutate_party_bill(uuid,uuid,bigint,text,uuid,jsonb) from public,anon;
grant execute on function public.mutate_party_bill(uuid,uuid,bigint,text,uuid,jsonb) to authenticated;

notify pgrst, 'reload schema';

-- Source: 017_party_settlement.sql
alter table public.parties drop constraint parties_phase_check;
alter table public.parties add column finalized_at timestamptz, add column final_total_cents text;
alter table public.parties add constraint parties_phase_check check (
  (phase in ('LOBBY_OPEN','WEIGHT_CONFIGURATION') and finalized_at is null and final_total_cents is null)
  or (phase = 'FINALIZED' and finalized_at is not null and final_total_cents is not null and final_total_cents ~ '^[0-9]+$')
);
create table public.party_settlement_state (
  party_id uuid primary key references public.parties on delete cascade,
  revision bigint not null default 0 check (revision >= 0),
  updated_at timestamptz not null default now()
);
create table public.party_payment_events (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null,
  account_id uuid not null,
  revision bigint not null,
  amount_cents numeric not null check (amount_cents >= 0 and amount_cents = trunc(amount_cents)),
  status text not null check (status in ('pending','reported','paid')),
  actor_id uuid not null,
  reason text not null,
  created_at timestamptz not null default now(),
  unique (party_id, account_id, revision),
  foreign key (party_id, account_id) references public.party_participants,
  foreign key (party_id, actor_id) references public.party_participants
);
create table public.party_coverages (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null,
  payer_id uuid not null,
  scope text not null check (scope in ('person','pair','bill','party')),
  target_id uuid[] not null,
  status text not null default 'pending' check (status in ('pending','confirmed','rejected','cancelled','expired')),
  offered_at timestamptz not null default now(),
  resolved_at timestamptz,
  revision bigint not null,
  unique (id, party_id),
  foreign key (party_id, payer_id) references public.party_participants
);
create table public.party_coverage_lines (
  party_id uuid not null,
  coverage_id uuid not null,
  bill_id uuid not null,
  beneficiary_id uuid not null,
  cents bigint not null check (cents > 0),
  activated_at timestamptz,
  invalidated_at timestamptz,
  primary key(coverage_id, bill_id, beneficiary_id),
  foreign key (coverage_id, party_id) references public.party_coverages(id, party_id),
  foreign key (bill_id, party_id) references public.party_bills(id, party_id),
  foreign key (party_id, beneficiary_id) references public.party_participants
);
create unique index settlement_single_transfer on public.party_coverage_lines(bill_id,beneficiary_id)
where activated_at is not null and invalidated_at is null;
create table public.party_coverage_decisions (
  party_id uuid not null,
  coverage_id uuid not null,
  actor_id uuid not null,
  decision text not null check(decision in ('accept','reject','cancel')),
  capacity text not null check(capacity in ('beneficiary','host','payer')),
  created_at timestamptz not null default now(),
  primary key (coverage_id,actor_id),
  foreign key (coverage_id,party_id) references public.party_coverages(id,party_id),
  foreign key (party_id,actor_id) references public.party_participants
);
create table public.party_settlement_notices (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null,
  recipient_id uuid not null,
  revision bigint not null,
  kind text not null,
  actor_id uuid not null,
  coverage_id uuid not null,
  details jsonb not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  foreign key (party_id,recipient_id) references public.party_participants,
  foreign key (party_id,actor_id) references public.party_participants,
  foreign key (coverage_id,party_id) references public.party_coverages(id,party_id)
);
create index settlement_notices_recipient on public.party_settlement_notices(party_id,recipient_id,created_at desc);
create table public.party_settlement_requests (
  party_id uuid not null,
  request_id uuid not null,
  actor_id uuid not null,
  kind text not null,
  payload_hash text not null,
  resulting_revision bigint not null,
  result_id uuid,
  primary key(party_id,request_id),
  foreign key (party_id,actor_id) references public.party_participants
);
create table public.party_final_snapshots (
  party_id uuid primary key references public.parties,
  revision bigint not null,
  finalized_at timestamptz not null,
  schema_version integer not null default 1,
  detail jsonb not null
);

do $$
declare t text;
begin
  foreach t in array array['party_settlement_state','party_payment_events','party_coverages',
    'party_coverage_lines','party_coverage_decisions','party_settlement_notices',
    'party_settlement_requests','party_final_snapshots'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
  end loop;
end $$;
grant select on public.party_settlement_state,public.party_settlement_notices to authenticated;
create policy settlement_member_revision on public.party_settlement_state for select to authenticated
using (public.is_party_member(party_id));
create policy settlement_notice_recipient on public.party_settlement_notices for select to authenticated
using (recipient_id = auth.uid() and public.is_party_member(party_id));
alter publication supabase_realtime add table public.party_settlement_state,public.party_settlement_notices;

insert into public.party_settlement_state(party_id) select id from public.parties;

create function public.bump_party_settlement() returns trigger
language plpgsql security definer set search_path = '' as $$
declare id uuid; 
begin
  if TG_TABLE_NAME = 'parties' then id := new.id;
  else id := new.party_id; end if;
  insert into public.party_settlement_state(party_id) values(id)
  on conflict (party_id) do update set revision = public.party_settlement_state.revision + 1, updated_at = clock_timestamp();
  return new;
end $$;
revoke all on function public.bump_party_settlement() from public,anon,authenticated;
create trigger settlement_on_party after insert on public.parties for each row execute function public.bump_party_settlement();
create trigger settlement_on_member after insert on public.party_participants for each row execute function public.bump_party_settlement();
create trigger settlement_on_weights after insert or update on public.party_weight_configurations for each row execute function public.bump_party_settlement();
create trigger settlement_on_bills after update on public.party_bills_state for each row execute function public.bump_party_settlement();

create function public.settlement_rows(p_id uuid)
returns table(account_id uuid, name text, original numeric, assigned numeric, due numeric, status text)
language sql stable set search_path = '' as $$
  with original as (
    select a.account_id, sum(a.amount_cents) cents
    from public.party_bill_allocations a join public.party_bills b on b.id=a.bill_id
    where a.party_id=p_id and b.deleted_at is null group by a.account_id
  ), shifts as (
    select c.payer_id id, l.cents::numeric cents from public.party_coverage_lines l
    join public.party_coverages c on c.id=l.coverage_id
    where l.party_id=p_id and l.activated_at is not null and l.invalidated_at is null
    union all
    select l.beneficiary_id, -l.cents::numeric from public.party_coverage_lines l
    where l.party_id=p_id and l.activated_at is not null and l.invalidated_at is null
  ), delta as (select id,sum(cents) cents from shifts group by id),
  amounts as (
    select pp.account_id, pf.display_name, pp.joined_at, p.owner_id,
      coalesce(o.cents,0) original, coalesce(o.cents,0)+coalesce(d.cents,0) assigned,
      coalesce((select e.status from public.party_payment_events e where e.party_id=p_id
        and e.account_id=pp.account_id order by e.revision desc limit 1),'pending') status
    from public.party_participants pp join public.parties p on p.id=pp.party_id
    join public.profiles pf on pf.id=pp.account_id left join original o on o.account_id=pp.account_id
    left join delta d on d.id=pp.account_id where pp.party_id=p_id
  )
  select account_id, display_name, original, assigned,
    case when account_id=owner_id or status='paid' then 0 else assigned end, status
  from amounts order by joined_at, account_id
$$;
revoke all on function public.settlement_rows(uuid) from public,anon,authenticated;

create function public.settlement_detail(p_id uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'party', jsonb_build_object('id',p.id,'name',p.name,'ownerId',p.owner_id,'currencyCode',p.currency_code,
      'createdAt',p.created_at,'phase',p.phase,'finalizedAt',p.finalized_at),
    'revision', s.revision::text, 'billsRevision', coalesce(bs.revision,0)::text,
    'totalCents', (select coalesce(sum(total_cents),0)::text from public.party_bills where party_id=p.id and deleted_at is null),
    'receivableCents', (select coalesce(sum(due),0)::text from public.settlement_rows(p.id)),
    'participants', (select coalesce(jsonb_agg(jsonb_build_object('accountId',r.account_id,
      'displayName',r.name,'originalCents',r.original::text,'assignedCents',r.assigned::text,
      'dueCents',r.due::text,'paymentStatus',r.status)), '[]') from public.settlement_rows(p.id) r),
    'bills', (select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'title',b.title,
      'totalCents',b.total_cents::text,'allocations',(select coalesce(jsonb_object_agg(a.account_id,a.amount_cents::text),'{}')
        from public.party_bill_allocations a where a.bill_id=b.id)) order by b.created_at,b.id),'[]')
      from public.party_bills b where b.party_id=p.id and b.deleted_at is null),
    'pairs', (select coalesce(jsonb_agg((select jsonb_agg(m->>'accountId') from jsonb_array_elements(bl->'members') m)),'[]')
      from public.party_weight_configurations w cross join lateral jsonb_array_elements(w.blocks) bl
      where w.party_id=p.id and w.confirmed_at is not null and bl->>'kind'='pair'),
    'weights', (select w.blocks from public.party_weight_configurations w where w.party_id=p.id and w.confirmed_at is not null),
    'coverages', (select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'payerId',c.payer_id,'scope',c.scope,
      'target',c.target_id,'status',c.status,'lines',(select coalesce(jsonb_agg(jsonb_build_object('billId',l.bill_id,
        'beneficiaryId',l.beneficiary_id,'cents',l.cents::text,'invalidated',l.invalidated_at is not null)
        order by l.bill_id,l.beneficiary_id),'[]') from public.party_coverage_lines l where l.coverage_id=c.id),
      'approvals',(select coalesce(jsonb_agg(d.actor_id),'[]') from public.party_coverage_decisions d
        where d.coverage_id=c.id and d.decision='accept')) order by c.offered_at,c.id),'[]')
      from public.party_coverages c where c.party_id=p.id),
    'paymentHistory', (select coalesce(jsonb_agg(jsonb_build_object('accountId',e.account_id,'actorId',e.actor_id,
      'status',e.status,'amountCents',e.amount_cents::text,'reason',e.reason,'createdAt',e.created_at)
      order by e.revision),'[]') from public.party_payment_events e where e.party_id=p.id)
  ) from public.parties p join public.party_settlement_state s on s.party_id=p.id
  left join public.party_bills_state bs on bs.party_id=p.id where p.id=p_id
$$;
revoke all on function public.settlement_detail(uuid) from public,anon,authenticated;

create function public.get_party_settlement(p_party_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_party_member(p_party_id) or auth.uid() is null then raise exception 'FORBIDDEN'; end if;
  return coalesce((select detail from public.party_final_snapshots where party_id=p_party_id),
    public.settlement_detail(p_party_id));
end $$;
revoke all on function public.get_party_settlement(uuid) from public,anon;
grant execute on function public.get_party_settlement(uuid) to authenticated;



create function public.settlement_lines(p_id uuid,p_payer uuid,p_scope text,p_target uuid[])
returns table(bill_id uuid,beneficiary_id uuid,cents bigint)
language sql stable set search_path='' as $$
  select a.bill_id,a.account_id,a.amount_cents
  from public.party_bill_allocations a join public.party_bills b on b.id=a.bill_id
  where b.party_id=p_id and b.deleted_at is null and a.account_id<>p_payer and a.amount_cents>0
    and (p_scope='party' or (p_scope='bill' and a.bill_id=p_target[1])
      or (p_scope in ('person','pair') and a.account_id=any(p_target)))
  order by a.bill_id,a.account_id
$$;
create function public.settlement_notice(p_coverage uuid,p_kind text,p_actor uuid,p_revision bigint)
returns void language sql set search_path='' as $$
  insert into public.party_settlement_notices(party_id,recipient_id,revision,kind,actor_id,coverage_id,details)
  select c.party_id, r.id, p_revision, p_kind, p_actor,c.id,jsonb_build_object(
    'scope',c.scope,'cents',(select sum(l.cents)::text from public.party_coverage_lines l where l.coverage_id=c.id))
  from public.party_coverages c join public.parties p on p.id=c.party_id
  cross join lateral (
    select c.payer_id id union select p.owner_id union
    select l.beneficiary_id from public.party_coverage_lines l where l.coverage_id=c.id
  ) r where c.id=p_coverage
$$;
create function public.settlement_coverage_conflict(p_coverage uuid) returns text
language sql stable set search_path='' as $$
  select case when exists(
    (select bill_id,beneficiary_id,cents from public.settlement_lines(c.party_id,c.payer_id,c.scope,c.target_id)
     except select bill_id,beneficiary_id,cents from public.party_coverage_lines where coverage_id=c.id)
    union all
    (select bill_id,beneficiary_id,cents from public.party_coverage_lines where coverage_id=c.id
     except select bill_id,beneficiary_id,cents from public.settlement_lines(c.party_id,c.payer_id,c.scope,c.target_id))
  ) then 'VERSION_CONFLICT'
  when exists(select 1 from public.party_coverage_lines l join public.party_coverage_lines other
    on other.bill_id=l.bill_id and other.beneficiary_id=l.beneficiary_id and other.coverage_id<>c.id
    where l.coverage_id=c.id and other.activated_at is not null and other.invalidated_at is null)
  then 'COVERAGE_CONFLICT'
  when exists(select 1 from public.settlement_rows(c.party_id) r where r.status<>'pending' and
    (r.account_id=c.payer_id or exists(select 1 from public.party_coverage_lines l where l.coverage_id=c.id and l.beneficiary_id=r.account_id)))
  then 'PAYMENT_LOCKED' end
  from public.party_coverages c where c.id=p_coverage
$$;
create function public.expire_party_coverages(p_id uuid,p_actor uuid,p_revision bigint,p_all boolean default false)
returns void language plpgsql set search_path='' as $$
declare changed uuid;
begin
  for changed in update public.party_coverages c set status='expired',resolved_at=clock_timestamp(),revision=p_revision
    where c.party_id=p_id and c.status='pending' and (p_all or public.settlement_coverage_conflict(c.id) is not null)
    returning c.id
  loop
    perform public.settlement_notice(changed,'expired',p_actor,p_revision);
  end loop;
end $$;
revoke all on function public.settlement_lines(uuid,uuid,text,uuid[]),
  public.settlement_notice(uuid,text,uuid,bigint),public.settlement_coverage_conflict(uuid),
  public.expire_party_coverages(uuid,uuid,bigint,boolean) from public,anon,authenticated;

create function public.command_party_settlement(p_party_id uuid,p_request_id uuid,p_expected_revision bigint,p_action jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  party public.parties;
  previous public.party_settlement_requests;
  c public.party_coverages;
  person record;
  rev bigint;
  operation text := p_action->>'kind';
  action text := p_action->>'action';
  scope text := p_action->>'scope';
  target uuid[];
  account uuid;
  result uuid;
  next_status text;
  problem text;
  representative boolean;
  beneficiary boolean;
  finished timestamptz;
begin
  if actor is null then raise exception 'UNAUTHENTICATED'; end if;
  select * into party from public.parties where id=p_party_id for update;
  if not found or not public.is_party_member(p_party_id) then raise exception 'FORBIDDEN'; end if;
  if p_request_id is null or p_expected_revision is null or operation is null then raise exception 'INVALID_REQUEST'; end if;
  select * into previous from public.party_settlement_requests where party_id=p_party_id and request_id=p_request_id;
  if found then
    if previous.actor_id<>actor or previous.payload_hash<>jsonb_build_array(p_action,p_expected_revision)::text then
      raise exception 'REQUEST_CONFLICT';
    end if;
    return jsonb_build_object('requestId',p_request_id,'resultingRevision',previous.resulting_revision::text,'resultId',previous.result_id);
  end if;
  if operation='finalize' and actor<>party.owner_id then raise exception 'FORBIDDEN'; end if;
  if party.phase='FINALIZED' then
    if operation='finalize' then
      return jsonb_build_object('requestId',p_request_id,'resultingRevision',
        (select revision::text from public.party_final_snapshots where party_id=p_party_id));
    end if;
    raise exception 'PARTY_FINALIZED';
  end if;
  select revision into rev from public.party_settlement_state where party_id=p_party_id for update;
  if rev<>p_expected_revision then raise exception 'VERSION_CONFLICT'; end if;
  rev := rev+1;

  if operation='payment' then
    account := (p_action->>'accountId')::uuid;
    if (action='report' and actor is distinct from account)
      or (action in ('confirm','reset') and actor<>party.owner_id) then raise exception 'FORBIDDEN'; end if;
    select * into person from public.settlement_rows(p_party_id) r where r.account_id=account;
    if not found or account=party.owner_id or person.assigned<=0 then raise exception 'INVALID_TRANSITION'; end if;
    next_status := case
      when action='report' and person.status='pending' then 'reported'
      when action='confirm' and person.status='reported' then 'paid'
      when action='reset' and person.status in ('reported','paid') then 'pending' end;
    if next_status is null then raise exception 'INVALID_TRANSITION'; end if;
    insert into public.party_payment_events(party_id,account_id,revision,amount_cents,status,actor_id,reason)
      values(p_party_id,account,rev,person.assigned,next_status,actor,action);
    perform public.expire_party_coverages(p_party_id,actor,rev);
  elsif operation='offer' then
    target := array(select value::uuid from jsonb_array_elements_text(p_action->'target') order by value);
    if scope is null or not (case scope
      when 'party' then cardinality(target)=0
      when 'bill' then cardinality(target)=1 and exists(select 1 from public.party_bills where party_id=p_party_id and id=target[1] and deleted_at is null)
      when 'person' then cardinality(target)=1 and exists(select 1 from public.party_participants where party_id=p_party_id and account_id=target[1])
      when 'pair' then cardinality(target)=2 and exists(select 1 from public.party_weight_configurations w
        cross join lateral jsonb_array_elements(w.blocks) b where w.party_id=p_party_id and w.confirmed_at is not null
        and b->>'kind'='pair' and array(select (m->>'accountId')::uuid from jsonb_array_elements(b->'members') m order by m->>'accountId')=target)
      else false end) then raise exception 'INVALID_SCOPE'; end if;
    insert into public.party_coverages(party_id,payer_id,scope,target_id,revision)
      values(p_party_id,actor,scope,target,rev) returning id into result;
    insert into public.party_coverage_lines(party_id,coverage_id,bill_id,beneficiary_id,cents)
      select p_party_id,result,l.bill_id,l.beneficiary_id,l.cents from public.settlement_lines(p_party_id,actor,scope,target) l;
    if not found then raise exception 'INVALID_SCOPE'; end if;
    problem := public.settlement_coverage_conflict(result);
    if problem is not null then raise exception '%',problem; end if;
    perform public.settlement_notice(result,'received',actor,rev);
  elsif operation='decision' then
    result := (p_action->>'coverageId')::uuid;
    select * into c from public.party_coverages where id=result and party_id=p_party_id;
    if not found then raise exception 'INVALID_SCOPE'; end if;
    representative := coalesce((p_action->>'asHost')::boolean,false) and actor=party.owner_id and actor<>c.payer_id;
    beneficiary := exists(select 1 from public.party_coverage_lines where coverage_id=result and beneficiary_id=actor);
    if not coalesce((action='cancel' and actor=c.payer_id) or
      (action in ('accept','reject') and actor<>c.payer_id and (representative or beneficiary)),false)
      then raise exception 'FORBIDDEN'; end if;
    if c.status='expired' then raise exception 'COVERAGE_EXPIRED'; end if;
    if c.status<>'pending' then raise exception 'INVALID_TRANSITION'; end if;
    if action='accept' and public.settlement_coverage_conflict(result) is not null then
      perform public.expire_party_coverages(p_party_id,actor,rev);
    else
      if action='accept' and exists(select 1 from public.party_coverage_decisions
        where coverage_id=result and actor_id=actor and decision='accept') and not representative then
        raise exception 'INVALID_TRANSITION';
      end if;
      insert into public.party_coverage_decisions(party_id,coverage_id,actor_id,decision,capacity)
        values(p_party_id,result,actor,action,case when representative then 'host' when action='cancel' then 'payer' else 'beneficiary' end)
        on conflict(coverage_id,actor_id) do update set decision=excluded.decision, capacity=excluded.capacity,created_at=clock_timestamp();
      if action='accept' then
        perform public.settlement_notice(result,'accepted',actor,rev);
        if representative or not exists(select 1 from public.party_coverage_lines l where l.coverage_id=result and not exists(
          select 1 from public.party_coverage_decisions d where d.coverage_id=result and d.actor_id=l.beneficiary_id and d.decision='accept'))
        then
          next_status := 'confirmed';
          update public.party_coverage_lines set activated_at=clock_timestamp() where coverage_id=result;
        end if;
      else
        next_status := case when action='reject' then 'rejected' else 'cancelled' end;
      end if;
      if next_status is not null then
        update public.party_coverages set status=next_status,resolved_at=clock_timestamp(),revision=rev where id=result;
        perform public.settlement_notice(result,next_status,actor,rev);
        if next_status='confirmed' then perform public.expire_party_coverages(p_party_id,actor,rev); end if;
      end if;
    end if;
  elsif operation='finalize' then
    finished := clock_timestamp();
    perform public.expire_party_coverages(p_party_id,actor,rev,true);
    update public.parties set phase='FINALIZED',finalized_at=finished,final_total_cents=(
      select coalesce(sum(total_cents),0)::text from public.party_bills where party_id=p_party_id and deleted_at is null
    ) where id=p_party_id;
  else
    raise exception 'INVALID_REQUEST';
  end if;
  update public.party_settlement_state set revision=rev,updated_at=clock_timestamp() where party_id=p_party_id;
  if operation='finalize' then
    insert into public.party_final_snapshots(party_id,revision,finalized_at,detail)
      values(p_party_id,rev,finished,public.settlement_detail(p_party_id));
  end if;
  insert into public.party_settlement_requests(party_id,request_id,actor_id,kind,payload_hash,resulting_revision,result_id)
    values(p_party_id,p_request_id,actor,operation,jsonb_build_array(p_action,p_expected_revision)::text,rev,result);
  return jsonb_build_object('requestId',p_request_id,'resultingRevision',rev::text,'resultId',result);
end $$;
revoke all on function public.command_party_settlement(uuid,uuid,bigint,jsonb) from public,anon;
grant execute on function public.command_party_settlement(uuid,uuid,bigint,jsonb) to authenticated;

create function public.list_settlement_notices(p_party_id uuid,p_before jsonb default null) returns jsonb
language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'recipientId',n.recipient_id,'actorId',n.actor_id,
    'kind',n.kind,'coverageId',n.coverage_id,'scope',n.details->>'scope','cents',n.details->>'cents','readAt',n.read_at)
    order by n.created_at desc,n.id desc),'[]')
  from public.party_settlement_notices n where n.party_id=p_party_id and n.recipient_id=auth.uid()
    and (p_before is null or (n.created_at,n.id) < ((p_before->>'createdAt')::timestamptz,(p_before->>'id')::uuid))
$$;
create function public.read_settlement_notice(p_party_id uuid,p_notice_id uuid) returns void
language sql security definer set search_path='' as $$
  update public.party_settlement_notices set read_at=clock_timestamp()
  where id=p_notice_id and party_id=p_party_id and recipient_id=auth.uid()
    and public.is_party_member(p_party_id) and read_at is null
$$;
revoke all on function public.list_settlement_notices(uuid,jsonb),public.read_settlement_notice(uuid,uuid) from public,anon;
grant execute on function public.list_settlement_notices(uuid,jsonb),public.read_settlement_notice(uuid,uuid) to authenticated;


create function public.set_party_payment(p_party_id uuid,p_request_id uuid,p_expected_revision bigint,p_account_id uuid,p_action text)
returns jsonb language sql set search_path='' as $$
  select public.command_party_settlement(p_party_id,p_request_id,p_expected_revision,
    jsonb_build_object('kind','payment','accountId',p_account_id,'action',p_action))
$$;
create function public.offer_party_coverage(p_party_id uuid,p_request_id uuid,p_expected_revision bigint,p_scope text,p_target jsonb)
returns jsonb language sql set search_path='' as $$
  select public.command_party_settlement(p_party_id,p_request_id,p_expected_revision,
    jsonb_build_object('kind','offer','scope',p_scope,'target',
      case jsonb_typeof(p_target) when 'string' then jsonb_build_array(p_target)
        when 'array' then p_target else '[]'::jsonb end))
$$;
create function public.decide_party_coverage(p_party_id uuid,p_request_id uuid,p_expected_revision bigint,p_coverage_id uuid,p_action text,p_capacity text)
returns jsonb language sql set search_path='' as $$
  select public.command_party_settlement(p_party_id,p_request_id,p_expected_revision,
    jsonb_build_object('kind','decision','coverageId',p_coverage_id,'action',p_action,'asHost',p_capacity='host'))
$$;
create function public.finalize_party(p_party_id uuid,p_request_id uuid,p_expected_revision bigint)
returns jsonb language sql set search_path='' as $$
  select public.command_party_settlement(p_party_id,p_request_id,p_expected_revision,'{"kind":"finalize"}')
$$;
revoke all on function public.set_party_payment(uuid,uuid,bigint,uuid,text),public.offer_party_coverage(uuid,uuid,bigint,text,jsonb),
  public.decide_party_coverage(uuid,uuid,bigint,uuid,text,text),public.finalize_party(uuid,uuid,bigint) from public,anon;
grant execute on function public.set_party_payment(uuid,uuid,bigint,uuid,text),public.offer_party_coverage(uuid,uuid,bigint,text,jsonb),
  public.decide_party_coverage(uuid,uuid,bigint,uuid,text,text),public.finalize_party(uuid,uuid,bigint) to authenticated;

alter function public.mutate_party_bill(uuid,uuid,bigint,text,uuid,jsonb) rename to mutate_party_bill_before_settlement;
revoke all on function public.mutate_party_bill_before_settlement(uuid,uuid,bigint,text,uuid,jsonb) from public,anon,authenticated;

create function public.reconcile_settlement_bill(p_party_id uuid,p_before jsonb,p_actor uuid) returns jsonb
language plpgsql set search_path='' as $$
declare
  rev bigint;
  coverage uuid;
  affected jsonb := '[]';
  transfers jsonb := '[]';
  resets jsonb := '[]';
  expired jsonb;
  row record;
begin
  select revision into rev from public.party_settlement_state where party_id=p_party_id;
  with changed as (
      update public.party_coverage_lines l set invalidated_at=clock_timestamp()
      where l.party_id=p_party_id and l.activated_at is not null and l.invalidated_at is null
        and not exists(select 1 from public.party_bill_allocations a join public.party_bills b on b.id=a.bill_id
          where a.bill_id=l.bill_id and a.account_id=l.beneficiary_id and a.amount_cents=l.cents and b.deleted_at is null)
      returning coverage_id, beneficiary_id, cents
    )
    select coalesce(jsonb_agg(distinct ch.coverage_id),'[]'),
      coalesce(jsonb_agg(jsonb_build_object('payerId',c.payer_id,'beneficiaryId',ch.beneficiary_id,'cents',ch.cents::text)),'[]')
      into affected,transfers from changed ch join public.party_coverages c on c.id=ch.coverage_id;
  for coverage in select value::uuid from jsonb_array_elements_text(affected)
  loop
    perform public.settlement_notice(coverage,'adjusted',p_actor,rev);
  end loop;
  for row in select r.*, prior.value as old from public.settlement_rows(p_party_id) r
    join jsonb_array_elements(p_before) prior on prior.value->>'accountId'=r.account_id::text
    where r.assigned<>(prior.value->>'assignedCents')::numeric and r.account_id<>p_actor
  loop
    if row.old->>'paymentStatus'<>'pending' then
      resets := resets || jsonb_build_object('accountId',row.account_id,'before',row.old->>'assignedCents','after',row.assigned::text);
    end if;
    insert into public.party_payment_events(party_id,account_id,revision,amount_cents,status,actor_id,reason)
      values(p_party_id,row.account_id,rev,row.assigned,'pending',p_actor,'bill_changed');
  end loop;
  perform public.expire_party_coverages(p_party_id,p_actor,rev);
  select coalesce(jsonb_agg(id order by id),'[]') into expired from public.party_coverages
    where party_id=p_party_id and revision=rev and status='expired';
  return jsonb_build_object('invalidatedCoverages',affected,'affectedTransfers',transfers,'resetPayments',resets,'expiredOffers',expired);
end $$;
revoke all on function public.reconcile_settlement_bill(uuid,jsonb,uuid) from public,anon,authenticated;

create function public.mutate_party_bill(p_party_id uuid,p_request_id uuid,p_expected_bills_revision bigint,p_kind text,
  p_bill_id uuid,p_draft jsonb,p_impact_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  party public.parties;
  actor uuid := auth.uid();
  before_detail jsonb;
  impact jsonb;
  token text;
  response jsonb;
begin
  if actor is null then raise exception 'UNAUTHENTICATED'; end if;
  select * into party from public.parties where id=p_party_id for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  if actor<>party.owner_id then raise exception 'FORBIDDEN'; end if;
  if exists(select 1 from public.party_bill_requests where party_id=p_party_id and request_id=p_request_id) then
    return public.mutate_party_bill_before_settlement(p_party_id,p_request_id,p_expected_bills_revision,p_kind,p_bill_id,p_draft);
  end if;
  if party.phase='FINALIZED' then raise exception 'PARTY_FINALIZED'; end if;
  before_detail := public.settlement_detail(p_party_id);
  token := md5(jsonb_build_array(actor,p_party_id,p_expected_bills_revision,before_detail->>'revision',p_kind,p_bill_id,p_draft)::text);
  response := public.mutate_party_bill_before_settlement(p_party_id,p_request_id,p_expected_bills_revision,p_kind,p_bill_id,p_draft);
  impact := public.reconcile_settlement_bill(p_party_id,before_detail->'participants',actor);
  if (impact->'invalidatedCoverages'<>'[]' or impact->'resetPayments'<>'[]' or impact->'expiredOffers'<>'[]')
    and p_impact_token is distinct from token then
    raise exception 'IMPACT_REQUIRED' using detail=(impact || jsonb_build_object('impactToken',token))::text;
  end if;
  return response;
end $$;
create function public.mutate_party_bill(p_party_id uuid,p_request_id uuid,p_expected_bills_revision bigint,p_kind text,
  p_bill_id uuid,p_draft jsonb)
returns jsonb language sql set search_path='' as $$
  select public.mutate_party_bill(p_party_id,p_request_id,p_expected_bills_revision,p_kind,p_bill_id,p_draft,null)
$$;
create function public.preview_party_bill_impact(p_party_id uuid,p_expected_bills_revision bigint,p_expected_revision bigint,
  p_kind text,p_bill_id uuid,p_draft jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare impact text; actual bigint; party public.parties;
begin
  select * into party from public.parties where id=p_party_id for update;
  if not found or auth.uid() is distinct from party.owner_id then raise exception 'FORBIDDEN'; end if;
  select revision into actual from public.party_settlement_state where party_id=p_party_id;
  if actual is distinct from p_expected_revision then raise exception 'VERSION_CONFLICT'; end if;
  begin
    perform public.mutate_party_bill(p_party_id,gen_random_uuid(),p_expected_bills_revision,p_kind,p_bill_id,p_draft,null);
    raise exception using errcode='PT001',message='NO_IMPACT';
  exception when sqlstate 'PT001' then
    return jsonb_build_object('invalidatedCoverages','[]'::jsonb,'resetPayments','[]'::jsonb,'expiredOffers','[]'::jsonb);
  when raise_exception then
    if sqlerrm<>'IMPACT_REQUIRED' then raise; end if;
    get stacked diagnostics impact=pg_exception_detail;
    return impact::jsonb;
  end;
end $$;
revoke all on function public.mutate_party_bill(uuid,uuid,bigint,text,uuid,jsonb,text),
  public.mutate_party_bill(uuid,uuid,bigint,text,uuid,jsonb),
  public.preview_party_bill_impact(uuid,bigint,bigint,text,uuid,jsonb) from public,anon;
grant execute on function public.mutate_party_bill(uuid,uuid,bigint,text,uuid,jsonb,text),
  public.mutate_party_bill(uuid,uuid,bigint,text,uuid,jsonb),
  public.preview_party_bill_impact(uuid,bigint,bigint,text,uuid,jsonb) to authenticated;
create or replace function public.close_party(p_party_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare party public.parties; blocks jsonb;
begin
  if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
  select * into party from public.parties where id=p_party_id for update;
  if not found then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
  if party.owner_id<>auth.uid() then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if party.phase='FINALIZED' then raise exception 'PARTY_FINALIZED'; end if;
  if party.phase='LOBBY_OPEN' then
    select jsonb_agg(jsonb_build_object('kind','single','accountId',account_id,'weight',1) order by joined_at,account_id)
      into blocks from public.party_participants where party_id=p_party_id;
    perform public.validate_party_weight_blocks(p_party_id,blocks);
    insert into public.party_weight_configurations(party_id,blocks) values(p_party_id,blocks);
    update public.parties set phase='WEIGHT_CONFIGURATION' where id=p_party_id;
  end if;
end $$;

notify pgrst, 'reload schema';

-- Source: 018_restore_party_bill_error_codes.sql
-- Restore the SQLSTATE contract of mutate_party_bill from migration 016.
-- The six-argument RPC delegates to this settlement-aware overload.


create or replace function public.mutate_party_bill(p_party_id uuid,p_request_id uuid,p_expected_bills_revision bigint,p_kind text,
  p_bill_id uuid,p_draft jsonb,p_impact_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  party public.parties;
  actor uuid := auth.uid();
  before_detail jsonb;
  impact jsonb;
  token text;
  response jsonb;
begin
  if actor is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
  select * into party from public.parties where id=p_party_id for update;
  if not found then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
  if actor<>party.owner_id then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if exists(select 1 from public.party_bill_requests where party_id=p_party_id and request_id=p_request_id) then
    return public.mutate_party_bill_before_settlement(p_party_id,p_request_id,p_expected_bills_revision,p_kind,p_bill_id,p_draft);
  end if;
  if party.phase='FINALIZED' then raise exception 'PARTY_FINALIZED'; end if;
  before_detail := public.settlement_detail(p_party_id);
  token := md5(jsonb_build_array(actor,p_party_id,p_expected_bills_revision,before_detail->>'revision',p_kind,p_bill_id,p_draft)::text);
  response := public.mutate_party_bill_before_settlement(p_party_id,p_request_id,p_expected_bills_revision,p_kind,p_bill_id,p_draft);
  impact := public.reconcile_settlement_bill(p_party_id,before_detail->'participants',actor);
  if (impact->'invalidatedCoverages'<>'[]' or impact->'resetPayments'<>'[]' or impact->'expiredOffers'<>'[]')
    and p_impact_token is distinct from token then
    raise exception 'IMPACT_REQUIRED' using detail=(impact || jsonb_build_object('impactToken',token))::text;
  end if;
  return response;
end $$;

notify pgrst, 'reload schema';

notify pgrst, 'reload schema';
commit;
-- Verification (expected: existe = true on every row).

-- Read-only check. Run in the SQL Editor of the Panitas Supabase project.
-- Does not read account data, modify the schema, or require sharing credentials.
with required_tables(nombre) as (
 values ('profiles'), ('parties'), ('party_participants'), ('party_weight_configurations'), ('party_bills'), ('party_bill_allocations'), ('party_bills_state'), ('party_bill_notices'), ('party_bill_requests'), ('party_settlement_state'), ('party_payment_events'), ('party_coverages'), ('party_coverage_lines'), ('party_coverage_decisions'), ('party_settlement_notices'), ('party_settlement_requests'), ('party_final_snapshots')
), required_functions(nombre) as (
 values ('create_party'), ('join_party'), ('close_party'), ('get_party_weights'), ('confirm_party_weights'), ('get_party_bills'), ('mutate_party_bill'), ('mark_party_bill_notices_read'), ('get_party_settlement'), ('set_party_payment'), ('offer_party_coverage'), ('decide_party_coverage'), ('finalize_party'), ('list_settlement_notices'), ('read_settlement_notice'), ('preview_party_bill_impact')
)
select 'tabla' as tipo, t.nombre,
       to_regclass('public.' || t.nombre) is not null as existe,
       null::text as argumentos
from required_tables t
union all
select 'funcion' as tipo, f.nombre,
       exists (
         select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = f.nombre
       ) as existe,
       (
         select string_agg(pg_get_function_identity_arguments(p.oid), '; ' order by p.oid)
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = f.nombre
       ) as argumentos
from required_functions f
union all
select 'columna', 'party_bills.included_participant_ids',
       exists (
         select 1 from information_schema.columns
         where table_schema = 'public' and table_name = 'party_bills'
           and column_name = 'included_participant_ids' and udt_name = '_uuid'
       ),
       null::text
order by tipo, nombre;

