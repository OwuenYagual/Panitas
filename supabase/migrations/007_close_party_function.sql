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
