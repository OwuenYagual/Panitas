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
