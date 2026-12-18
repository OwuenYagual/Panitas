-- Runs against a test database with migrations 001–016. Fixtures roll back.
begin;

insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('20000000-0000-4000-8000-000000000031','authenticated','authenticated','selection-host@example.test','',now(),'{}','{"display_name":"Host"}',now(),now()),
('20000000-0000-4000-8000-000000000032','authenticated','authenticated','selection-guest@example.test','',now(),'{}','{"display_name":"Guest"}',now(),now()),
('20000000-0000-4000-8000-000000000033','authenticated','authenticated','selection-single@example.test','',now(),'{}','{"display_name":"Single"}',now(),now());

insert into public.parties(id,owner_id,name,currency_code,starts_at,room_code) values
('30000000-0000-4000-8000-000000000031','20000000-0000-4000-8000-000000000031','Selection test','USD',now(),'987631');
insert into public.party_participants(party_id,account_id) values
('30000000-0000-4000-8000-000000000031','20000000-0000-4000-8000-000000000031'),
('30000000-0000-4000-8000-000000000031','20000000-0000-4000-8000-000000000032'),
('30000000-0000-4000-8000-000000000031','20000000-0000-4000-8000-000000000033');

set local role authenticated;
do $test$
declare
 host_id constant uuid := '20000000-0000-4000-8000-000000000031';
 guest_id constant uuid := '20000000-0000-4000-8000-000000000032';
 single_id constant uuid := '20000000-0000-4000-8000-000000000033';
 party_id constant uuid := '30000000-0000-4000-8000-000000000031';
 draft constant jsonb := '{"title":"Cena","category":"other","baseCents":1001,"charge":{"kind":"none"}}';
 limited constant jsonb := draft || jsonb_build_object('includedParticipantIds',array[host_id,single_id]);
 snapshot jsonb;
 bill_id uuid;
 invalid jsonb;
begin
 perform set_config('request.jwt.claim.sub',host_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',host_id,'role','authenticated')::text,true);
 perform public.close_party(party_id);
 perform public.confirm_party_weights(party_id,0,gen_random_uuid(),jsonb_build_array(
   jsonb_build_object('kind','pair','weight',1,'members',jsonb_build_array(
     jsonb_build_object('accountId',host_id,'previousWeight',3),
     jsonb_build_object('accountId',guest_id,'previousWeight',1))),
   jsonb_build_object('kind','single','accountId',single_id,'weight',2)
 ));

 foreach invalid in array array['[]'::jsonb,to_jsonb(array[host_id,host_id]),
   to_jsonb(array[host_id,gen_random_uuid()]),'[null]'::jsonb,'"bad"'::jsonb] loop
  begin
   perform public.mutate_party_bill(party_id,gen_random_uuid(),0,'create',null,
    draft || jsonb_build_object('includedParticipantIds',invalid));
   raise exception 'Expected invalid selection: %', invalid;
  exception when sqlstate '22023' then
   if sqlerrm <> 'INVALID_BILL' then raise; end if;
  end;
 end loop;

 snapshot := public.mutate_party_bill(party_id,gen_random_uuid(),0,'create',null,limited)->'snapshot';
 bill_id := (snapshot#>>'{bills,0,id}')::uuid;
 if snapshot#>'{bills,0,includedParticipantIds}' is distinct from to_jsonb(array[host_id,single_id])
   or not (snapshot->'balances' @> jsonb_build_array(
    jsonb_build_object('accountId',host_id,'amountCents',334),
    jsonb_build_object('accountId',guest_id,'amountCents',0),
    jsonb_build_object('accountId',single_id,'amountCents',667))) then
  raise exception 'Unexpected saved selection or balance: %', snapshot;
 end if;

 perform set_config('request.jwt.claim.sub',guest_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',guest_id,'role','authenticated')::text,true);
 if public.get_party_bills(party_id)->'notices' is distinct from '[]'::jsonb then
  raise exception 'Excluded guest received a create notice';
 end if;
 perform set_config('request.jwt.claim.sub',host_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',host_id,'role','authenticated')::text,true);

 snapshot := public.mutate_party_bill(party_id,gen_random_uuid(),1,'update',bill_id,draft)->'snapshot';
 if snapshot#>'{bills,0,includedParticipantIds}' is distinct from to_jsonb(array[host_id,single_id]) then
  raise exception 'Legacy update erased the selection';
 end if;
 snapshot := public.mutate_party_bill(party_id,gen_random_uuid(),2,'update',bill_id,
  draft || '{"includedParticipantIds":null}')->'snapshot';
 if snapshot#>'{bills,0,includedParticipantIds}' is distinct from 'null'::jsonb
   or not (snapshot->'balances' @> jsonb_build_array(
    jsonb_build_object('accountId',host_id,'amountCents',167),
    jsonb_build_object('accountId',guest_id,'amountCents',167),
    jsonb_build_object('accountId',single_id,'amountCents',667))) then
  raise exception 'Full selection did not restore 50/50: %', snapshot;
 end if;
 perform public.mutate_party_bill(party_id,gen_random_uuid(),3,'update',bill_id,limited);
 perform public.mutate_party_bill(party_id,gen_random_uuid(),4,'delete',bill_id,null);

 perform set_config('request.jwt.claim.sub',guest_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',guest_id,'role','authenticated')::text,true);
 snapshot := public.get_party_bills(party_id);
 if jsonb_array_length(snapshot->'notices') <> 2 or not (
   snapshot->'notices' @> '[{"billsRevision":3,"newShareCents":167},
     {"billsRevision":4,"newShareCents":0,"previousShareCents":167,"newBalanceCents":0}]'
  ) then
  raise exception 'Unexpected notices for excluded guest: %', snapshot->'notices';
 end if;
end
$test$;
reset role;

-- Three separate confirmed configurations let the bill RPC exercise each ratio.
insert into public.parties(id,owner_id,name,currency_code,starts_at,room_code)
select ('30000000-0000-4000-8000-00000000004' || n)::uuid,
 '20000000-0000-4000-8000-000000000031','Hierarchical test','USD',now(),'98764' || n
from generate_series(1,3) n;

insert into public.party_participants(party_id,account_id)
select p.id,u.id from public.parties p
cross join auth.users u
where p.name='Hierarchical test'
 and u.id in ('20000000-0000-4000-8000-000000000031','20000000-0000-4000-8000-000000000032',
  '20000000-0000-4000-8000-000000000033');

set local role authenticated;
do $test$
declare
 carlos constant uuid := '20000000-0000-4000-8000-000000000031';
 owen constant uuid := '20000000-0000-4000-8000-000000000032';
 milu constant uuid := '20000000-0000-4000-8000-000000000033';
 draft constant jsonb := '{"title":"Grupo A","category":"other","baseCents":9000,"charge":{"kind":"none"}}';
 amounts integer[][] := array[[1,1,3000,3000],[2,1,4000,2000],[10,5,4000,2000]];
 ratio integer[];
 room uuid;
 config jsonb;
 snapshot jsonb;
 idx integer := 0;
begin
 perform set_config('request.jwt.claim.sub',carlos::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',carlos,'role','authenticated')::text,true);
 foreach ratio slice 1 in array amounts loop
  idx := idx + 1;
  room := ('30000000-0000-4000-8000-00000000004' || idx)::uuid;
  perform public.close_party(room);
  config := jsonb_build_array(
   jsonb_build_object('kind','single','accountId',carlos,'weight',1),
   jsonb_build_object('kind','pair','weight',2,'members',jsonb_build_array(
    jsonb_build_object('accountId',owen,'previousWeight',7,'internalWeight',ratio[1]),
    jsonb_build_object('accountId',milu,'previousWeight',9,'internalWeight',ratio[2]))));
  begin
   perform public.confirm_party_weights(room,0,gen_random_uuid(),
    jsonb_set(config,'{1,members,0,internalWeight}','0'));
   raise exception 'Expected invalid internal weight';
  exception when sqlstate '22023' then
   if sqlerrm <> 'INVALID_CONFIGURATION' then raise; end if;
  end;
  perform public.confirm_party_weights(room,0,gen_random_uuid(),config);
  snapshot := public.mutate_party_bill(room,gen_random_uuid(),0,'create',null,draft)->'snapshot';
  if not (snapshot->'balances' @> jsonb_build_array(
   jsonb_build_object('accountId',carlos,'amountCents',3000),
   jsonb_build_object('accountId',owen,'amountCents',ratio[3]),
   jsonb_build_object('accountId',milu,'amountCents',ratio[4]))) then
   raise exception 'Unexpected hierarchical shares for ratio %: %', ratio, snapshot;
  end if;
  snapshot := public.mutate_party_bill(room,gen_random_uuid(),1,'update',
    (snapshot#>>'{bills,0,id}')::uuid,draft || '{"baseCents":4}')->'snapshot';
  if not (snapshot->'balances' @> jsonb_build_array(
   jsonb_build_object('accountId',carlos,'amountCents',1),
   jsonb_build_object('accountId',owen,'amountCents',2),
   jsonb_build_object('accountId',milu,'amountCents',1))) then
   raise exception 'Unexpected cent remainder for ratio %: %', ratio, snapshot;
  end if;
  snapshot := public.mutate_party_bill(room,gen_random_uuid(),2,'update',
    (snapshot#>>'{bills,0,id}')::uuid,draft || jsonb_build_object('includedParticipantIds',array[carlos]))->'snapshot';
  if not (snapshot->'balances' @> jsonb_build_array(
   jsonb_build_object('accountId',carlos,'amountCents',9000),
   jsonb_build_object('accountId',owen,'amountCents',0),
   jsonb_build_object('accountId',milu,'amountCents',0))) then
   raise exception 'Excluded group still affects external quota: %', snapshot;
  end if;
 end loop;
end
$test$;
reset role;
rollback;
