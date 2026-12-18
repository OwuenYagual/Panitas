begin;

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

commit;
