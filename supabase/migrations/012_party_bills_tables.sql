begin;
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
commit;

