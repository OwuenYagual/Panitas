begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
 ('10000000-0000-4000-8000-000000000001','authenticated','authenticated','profile-a@example.test','',now(),'{}','{"display_name":"Profile A"}',now(),now()),
 ('10000000-0000-4000-8000-000000000002','authenticated','authenticated','profile-b@example.test','',now(),'{}','{"display_name":"Profile B"}',now(),now())
on conflict (id) do nothing;

set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select is((select count(*) from public.profiles where id='10000000-0000-4000-8000-000000000001'),1::bigint,'account can read its profile');
select is((select count(*) from public.profiles where id='10000000-0000-4000-8000-000000000002'),0::bigint,'account cannot read an unrelated profile');
with changed as (update public.profiles set display_name='Hijack' where id='10000000-0000-4000-8000-000000000002' returning id)
select is((select count(*) from changed),0::bigint,'account cannot update an unrelated profile');
select * from finish();
rollback;
