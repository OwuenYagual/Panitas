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
