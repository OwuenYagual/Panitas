begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

insert into auth.users(id,aud,role,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values
('91000000-0000-4000-8000-000000000001','authenticated','authenticated','profile-sync-1@example.test','{}','{"full_name":"Nombre Proveedor"}',now(),now()),
('91000000-0000-4000-8000-000000000002','authenticated','authenticated','profile-sync-2@example.test','{}','{"display_name":"Alias","full_name":"Nombre Proveedor"}',now(),now()),
('91000000-0000-4000-8000-000000000003','authenticated','authenticated','profile-sync-3@example.test','{}',jsonb_build_object('name',repeat('A',60)),now(),now()),
('91000000-0000-4000-8000-000000000004','authenticated','authenticated','profile-sync-4@example.test','{}','{}',now(),now());

select is((select display_name from public.profiles where id='91000000-0000-4000-8000-000000000001'),'Nombre Proveedor','provider full_name becomes profile name');
select is((select display_name from public.profiles where id='91000000-0000-4000-8000-000000000002'),'Alias','display_name takes precedence');
select is((select char_length(display_name) from public.profiles where id='91000000-0000-4000-8000-000000000003'),40,'provider name respects profile length');
select is((select display_name from public.profiles where id='91000000-0000-4000-8000-000000000004'),null::text,'unnamed accounts still require profile completion');
update auth.users set raw_user_meta_data='{"display_name":"Nuevo alias"}' where id='91000000-0000-4000-8000-000000000001';
select is((select display_name from public.profiles where id='91000000-0000-4000-8000-000000000001'),'Nuevo alias','metadata changes update the profile');

select * from finish();
rollback;
