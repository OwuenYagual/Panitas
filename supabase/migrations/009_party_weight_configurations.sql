begin;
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
commit;

