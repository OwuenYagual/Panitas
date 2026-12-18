begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values
('20000000-0000-4000-8000-000000000001','authenticated','authenticated','weights-host@example.test','',now(),'{}','{"display_name":"Host"}',now(),now()),
('20000000-0000-4000-8000-000000000002','authenticated','authenticated','weights-guest@example.test','',now(),'{}','{"display_name":"Guest"}',now(),now()),
('20000000-0000-4000-8000-000000000003','authenticated','authenticated','weights-external@example.test','',now(),'{}','{"display_name":"External"}',now(),now()) on conflict(id) do nothing;
insert into public.parties(id,owner_id,name,currency_code,starts_at,room_code)
values('30000000-0000-4000-8000-000000000009','20000000-0000-4000-8000-000000000001','Weights test','USD',now(),'987619');
insert into public.party_participants(party_id,account_id) values
('30000000-0000-4000-8000-000000000009','20000000-0000-4000-8000-000000000001'),
('30000000-0000-4000-8000-000000000009','20000000-0000-4000-8000-000000000002');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',true);
select throws_ok($$select public.get_party_weights('30000000-0000-4000-8000-000000000009')$$,'22023','WRONG_PHASE','open lobby cannot load weights');
select lives_ok($$select public.close_party('30000000-0000-4000-8000-000000000009')$$,'host closes');
select lives_ok($$select public.close_party('30000000-0000-4000-8000-000000000009')$$,'second close is idempotent');
select is((public.get_party_weights('30000000-0000-4000-8000-000000000009')->'configuration'->>'revision')::bigint,0::bigint,'initial revision');
select is(jsonb_array_length(public.get_party_weights('30000000-0000-4000-8000-000000000009')->'configuration'->'blocks'),2,'all members initialized');
select throws_ok($$update public.party_weight_configurations set revision=8$$,'42501',null,'direct update denied');
select throws_ok($$select last_payload_hash from public.party_weight_configurations$$,'42501',null,'internal hash cannot be read directly');
select throws_ok($$select public.confirm_party_weights('30000000-0000-4000-8000-000000000009',0,'40000000-0000-4000-8000-000000000001','[]')$$,'22023','INVALID_CONFIGURATION','empty rejected');
select throws_ok($$select public.confirm_party_weights('30000000-0000-4000-8000-000000000009',0,'40000000-0000-4000-8000-000000000001','[{"kind":"single","accountId":"20000000-0000-4000-8000-000000000001","weight":0.5}]')$$,'22023','INVALID_CONFIGURATION','fractional rejected');
select throws_ok($$select public.confirm_party_weights('30000000-0000-4000-8000-000000000009',0,'40000000-0000-4000-8000-000000000001','[{"kind":"pair","weight":1,"members":[{"accountId":"20000000-0000-4000-8000-000000000001","previousWeight":1},{"accountId":"20000000-0000-4000-8000-000000000001","previousWeight":1}]}]')$$,'22023','INVALID_CONFIGURATION','duplicate pair rejected');
select lives_ok($$select public.confirm_party_weights('30000000-0000-4000-8000-000000000009',0,'40000000-0000-4000-8000-000000000001','[{"kind":"pair","weight":1,"members":[{"accountId":"20000000-0000-4000-8000-000000000001","previousWeight":2},{"accountId":"20000000-0000-4000-8000-000000000002","previousWeight":3}]}]')$$,'pair confirmed');
select lives_ok($$select public.confirm_party_weights('30000000-0000-4000-8000-000000000009',0,'40000000-0000-4000-8000-000000000001','[{"kind":"pair","weight":1,"members":[{"accountId":"20000000-0000-4000-8000-000000000001","previousWeight":2},{"accountId":"20000000-0000-4000-8000-000000000002","previousWeight":3}]}]')$$,'identical retry succeeds');
select is((public.get_party_weights('30000000-0000-4000-8000-000000000009')->'configuration'->>'revision')::bigint,1::bigint,'retry increments once');
select throws_ok($$select public.confirm_party_weights('30000000-0000-4000-8000-000000000009',0,'40000000-0000-4000-8000-000000000001','[{"kind":"single","accountId":"20000000-0000-4000-8000-000000000001","weight":2}]')$$,'22023','INVALID_REQUEST','request id cannot be reused with different content');
select throws_ok($$select public.confirm_party_weights('30000000-0000-4000-8000-000000000009',0,'40000000-0000-4000-8000-000000000002','[{"kind":"pair","weight":1,"members":[{"accountId":"20000000-0000-4000-8000-000000000001","previousWeight":2},{"accountId":"20000000-0000-4000-8000-000000000002","previousWeight":3}]}]')$$,'40001','VERSION_CONFLICT','stale version rejected');
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',true);
select lives_ok($$select public.get_party_weights('30000000-0000-4000-8000-000000000009')$$,'member reads');
select throws_ok($$select public.confirm_party_weights('30000000-0000-4000-8000-000000000009',1,'40000000-0000-4000-8000-000000000003','[]')$$,'42501','FORBIDDEN','guest cannot confirm');
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000003',true);
select throws_ok($$select public.get_party_weights('30000000-0000-4000-8000-000000000009')$$,'42501','FORBIDDEN','external cannot read');
select is((select count(party_id) from public.party_weight_configurations),0::bigint,'RLS hides other rooms');
select * from finish();
rollback;
