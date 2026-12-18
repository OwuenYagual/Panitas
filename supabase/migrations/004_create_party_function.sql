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
