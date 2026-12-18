begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values
 ('20000000-0000-4000-8000-000000000001','authenticated','authenticated','owner@example.test','',now(),'{}','{"display_name":"Owner"}',now(),now()),
 ('20000000-0000-4000-8000-000000000002','authenticated','authenticated','guest@example.test','',now(),'{}','{"display_name":"Guest"}',now(),now())
on conflict (id) do nothing;
insert into public.parties (id,owner_id,name,currency_code,starts_at,room_code)
values ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Policy test','USD',now(),'654321') on conflict do nothing;
insert into public.party_participants (party_id,account_id)
values ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001'),
 ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002') on conflict do nothing;

set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select is((select count(*) from public.parties where id='30000000-0000-4000-8000-000000000001'),1::bigint,'participant can read the party');
select is((select count(*) from public.party_participants where party_id='30000000-0000-4000-8000-000000000001'),2::bigint,'participant can read the lobby roster');
select throws_ok($$select public.close_party('30000000-0000-4000-8000-000000000001')$$,'42501',null,'non-host cannot close a party');
select * from finish();
rollback;
