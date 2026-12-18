begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
create temp table party_bill_test_results(line text);
grant insert,select on party_bill_test_results to authenticated;
insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('20000000-0000-4000-8000-000000000021','authenticated','authenticated','bill-host@example.test','',now(),'{}','{"display_name":"Host"}',now(),now()),
('20000000-0000-4000-8000-000000000022','authenticated','authenticated','bill-guest@example.test','',now(),'{}','{"display_name":"Guest"}',now(),now()),
('20000000-0000-4000-8000-000000000023','authenticated','authenticated','bill-outsider@example.test','',now(),'{}','{"display_name":"Outsider"}',now(),now()) on conflict(id) do nothing;
insert into public.parties(id,owner_id,name,currency_code,starts_at,room_code) values('30000000-0000-4000-8000-000000000021','20000000-0000-4000-8000-000000000021','Bills test','USD',now(),'987621');
insert into public.party_participants(party_id,account_id) values
('30000000-0000-4000-8000-000000000021','20000000-0000-4000-8000-000000000021'),
('30000000-0000-4000-8000-000000000021','20000000-0000-4000-8000-000000000022');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000021',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000021","role":"authenticated"}',true);
select public.close_party('30000000-0000-4000-8000-000000000021');
select public.confirm_party_weights('30000000-0000-4000-8000-000000000021',0,'40000000-0000-4000-8000-000000000021','[{"kind":"single","accountId":"20000000-0000-4000-8000-000000000021","weight":1},{"kind":"single","accountId":"20000000-0000-4000-8000-000000000022","weight":1}]');
insert into party_bill_test_results select is((public.get_party_bills('30000000-0000-4000-8000-000000000021')->>'billsRevision')::bigint,0::bigint,'initial bills revision');
insert into party_bill_test_results select lives_ok($$select public.mutate_party_bill('30000000-0000-4000-8000-000000000021','40000000-0000-4000-8000-000000000022',0,'create',null,'{"title":"Cafe","category":"restaurant","baseCents":1000,"charge":{"kind":"tip","mode":"percent","basisPoints":1000}}')$$,'host creates bill atomically');
insert into party_bill_test_results select is((public.get_party_bills('30000000-0000-4000-8000-000000000021')->>'billsRevision')::bigint,1::bigint,'create increments revision');
insert into party_bill_test_results select is((public.get_party_bills('30000000-0000-4000-8000-000000000021')->'bills'->0->>'totalCents')::bigint,1100::bigint,'tip included in total');
insert into party_bill_test_results select is((select sum(amount_cents)::bigint from public.party_bill_allocations where party_id='30000000-0000-4000-8000-000000000021'),1100::bigint,'allocations sum to total');
insert into party_bill_test_results select is((select count(*) from public.party_bill_notices where party_id='30000000-0000-4000-8000-000000000021'),1::bigint,'host reads only own notice under RLS');
insert into party_bill_test_results select throws_ok($$select public.confirm_party_weights('30000000-0000-4000-8000-000000000021',1,'40000000-0000-4000-8000-000000000023','[]')$$,'22023','BILLS_EXIST','weights frozen after first bill');
insert into party_bill_test_results select throws_ok($$insert into public.party_bills(party_id,title,category,base_cents,charge_kind,charge_mode,charge_value,charge_cents,total_cents,weight_revision) values('30000000-0000-4000-8000-000000000021','Direct','other',100,'none','none',0,0,100,1)$$,'42501',null,'direct bill insert denied');
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000022',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000022","role":"authenticated"}',true);
insert into party_bill_test_results select is((select count(*) from public.party_bill_notices where party_id='30000000-0000-4000-8000-000000000021'),1::bigint,'participant sees only own notice');
insert into party_bill_test_results select throws_ok($$select public.mutate_party_bill('30000000-0000-4000-8000-000000000021','40000000-0000-4000-8000-000000000024',1,'delete',(public.get_party_bills('30000000-0000-4000-8000-000000000021')->'bills'->0->>'id')::uuid,null)$$,'42501','FORBIDDEN','guest cannot mutate');
insert into party_bill_test_results select throws_ok($$select public.mutate_party_bill('30000000-0000-4000-8000-000000000021','40000000-0000-4000-8000-000000000024',1,'delete',(public.get_party_bills('30000000-0000-4000-8000-000000000021')->'bills'->0->>'id')::uuid,null,null)$$,'42501','FORBIDDEN','guest cannot mutate using impact overload');
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000023',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000023","role":"authenticated"}',true);
insert into party_bill_test_results select throws_ok($$select public.get_party_bills('30000000-0000-4000-8000-000000000021')$$,'42501','FORBIDDEN','outsider cannot read');
insert into party_bill_test_results select throws_ok($$select public.mutate_party_bill('ffffffff-ffff-ffff-ffff-ffffffffffff',gen_random_uuid(),0,'create',null,null)$$,'P0002','ROOM_NOT_FOUND','missing room preserves SQLSTATE');
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claims','{}',true);
insert into party_bill_test_results select throws_ok($$select public.mutate_party_bill('30000000-0000-4000-8000-000000000021',gen_random_uuid(),0,'create',null,null)$$,'42501','UNAUTHENTICATED','missing identity preserves SQLSTATE');
select line from party_bill_test_results union all select * from finish();
rollback;











