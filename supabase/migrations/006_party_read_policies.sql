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

