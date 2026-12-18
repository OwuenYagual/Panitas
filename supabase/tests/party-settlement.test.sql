-- Run with psql -v ON_ERROR_STOP=1 in an isolated database migrated through 017.
begin;
insert into auth.users(id,email,raw_user_meta_data) values
('42000000-0000-4000-8000-000000000001','settlement-host@example.test','{"display_name":"Alex"}'),
('42000000-0000-4000-8000-000000000002','settlement-ana@example.test','{"display_name":"Ana"}'),
('42000000-0000-4000-8000-000000000003','settlement-luis@example.test','{"display_name":"Luis"}'),
('42000000-0000-4000-8000-000000000004','settlement-other@example.test','{"display_name":"Other"}');

insert into public.parties(id,owner_id,name,currency_code,starts_at,room_code) values
('43000000-0000-4000-8000-000000000001','42000000-0000-4000-8000-000000000001','Settlement','USD',now(),'836225'),
('43000000-0000-4000-8000-000000000002','42000000-0000-4000-8000-000000000001','Empty','USD',now(),'836226');
insert into public.party_participants(party_id,account_id)
select '43000000-0000-4000-8000-000000000001',id from auth.users
where id in ('42000000-0000-4000-8000-000000000001','42000000-0000-4000-8000-000000000002','42000000-0000-4000-8000-000000000003');
insert into public.party_participants values
('43000000-0000-4000-8000-000000000002','42000000-0000-4000-8000-000000000001',now());

create function pg_temp.actor(id uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',id::text,true)
$$;
create function pg_temp.rev(id uuid) returns bigint language sql as $$
  select (public.get_party_settlement(id)->>'revision')::bigint
$$;
create function pg_temp.assigned(id uuid, person uuid) returns text language sql as $$
  select value->>'assignedCents' from jsonb_array_elements(public.get_party_settlement(id)->'participants')
  where value->>'accountId'=person::text
$$;
set local role authenticated;
do $$
declare
  p constant uuid := '43000000-0000-4000-8000-000000000001';
  empty constant uuid := '43000000-0000-4000-8000-000000000002';
  host constant uuid := '42000000-0000-4000-8000-000000000001';
  ana constant uuid := '42000000-0000-4000-8000-000000000002';
  luis constant uuid := '42000000-0000-4000-8000-000000000003';
  outsider constant uuid := '42000000-0000-4000-8000-000000000004';
  first_bill jsonb := '{"title":"Comida","category":"other","baseCents":1001,"charge":{"kind":"none"}}';
  second_bill jsonb := '{"title":"Taxi","category":"other","baseCents":300,"charge":{"kind":"none"}}'
    || jsonb_build_object('includedParticipantIds',array[host,ana]);
  second_id uuid;
  offer uuid;
  competing uuid;
  req uuid;
  revision bigint;
  before_close jsonb;
  impact jsonb;
begin
  perform pg_temp.actor(host);
  perform public.close_party(p);
  perform public.confirm_party_weights(p,0,gen_random_uuid(),jsonb_build_array(
    jsonb_build_object('kind','single','weight',1,'accountId',host),
    jsonb_build_object('kind','pair','weight',2,'members',jsonb_build_array(
      jsonb_build_object('accountId',ana,'previousWeight',1,'internalWeight',1),
      jsonb_build_object('accountId',luis,'previousWeight',2,'internalWeight',2)))));
  perform public.mutate_party_bill(p,gen_random_uuid(),0,'create',null,first_bill);
  select (x->>'id')::uuid into second_id from jsonb_array_elements(
    public.mutate_party_bill(p,gen_random_uuid(),1,'create',null,second_bill)->'snapshot'->'bills') x
    where x->>'title'='Taxi';
  if public.get_party_settlement(p)->>'totalCents'<>'1301' or pg_temp.assigned(p,host)<>'434'
     or pg_temp.assigned(p,ana)<>'422' or pg_temp.assigned(p,luis)<>'445'
     or public.get_party_settlement(p)->>'receivableCents'<>'867' then raise exception 'Incorrect exact settlement'; end if;

  perform pg_temp.actor(ana);
  revision := pg_temp.rev(p);
  req := gen_random_uuid();
  perform public.set_party_payment(p,req,revision,ana,'report');
  perform public.set_party_payment(p,req,revision,ana,'report');
  if pg_temp.rev(p)<>revision+1 or public.get_party_settlement(p)->>'receivableCents'<>'867'
    then raise exception 'Incorrect report or retry'; end if;
  perform pg_temp.actor(host);
  perform public.set_party_payment(p,gen_random_uuid(),pg_temp.rev(p),ana,'confirm');
  if public.get_party_settlement(p)->>'receivableCents'<>'445' then raise exception 'Incorrect payment confirmation'; end if;
  perform public.set_party_payment(p,gen_random_uuid(),pg_temp.rev(p),ana,'reset');

  -- Scenarios use subtransactions to keep the base fixture for later assertions.
  begin
    perform pg_temp.actor(luis);
    offer := (public.offer_party_coverage(p,gen_random_uuid(),pg_temp.rev(p),'bill',to_jsonb(second_id))->>'resultId')::uuid;
    perform pg_temp.actor(host);
    perform public.decide_party_coverage(p,gen_random_uuid(),pg_temp.rev(p),offer,'accept','host');
    if pg_temp.assigned(p,luis)<>'745' or pg_temp.assigned(p,ana)<>'222' or pg_temp.assigned(p,host)<>'334'
      then raise exception 'Partial bill coverage changed unrelated dues'; end if;
    raise sqlstate 'PT002';
  exception when sqlstate 'PT002' then null;
  end;
  begin
    perform pg_temp.actor(luis);
    offer := (public.offer_party_coverage(p,gen_random_uuid(),pg_temp.rev(p),'party',null)->>'resultId')::uuid;
    perform public.decide_party_coverage(p,gen_random_uuid(),pg_temp.rev(p),offer,'cancel','payer');
    if pg_temp.assigned(p,luis)<>'445' then raise exception 'Cancelled offer changed dues'; end if;
    offer := (public.offer_party_coverage(p,gen_random_uuid(),pg_temp.rev(p),'party',null)->>'resultId')::uuid;
    perform pg_temp.actor(host);
    perform public.decide_party_coverage(p,gen_random_uuid(),pg_temp.rev(p),offer,'accept','host');
    if pg_temp.assigned(p,luis)<>'1301' or pg_temp.assigned(p,host)<>'0' or pg_temp.assigned(p,ana)<>'0'
      then raise exception 'Wrong whole-party coverage'; end if;
    raise sqlstate 'PT002';
  exception when sqlstate 'PT002' then null;
  end;
  perform pg_temp.actor(host);
  -- Host offer requires both beneficiaries.
  offer := (public.offer_party_coverage(p,gen_random_uuid(),pg_temp.rev(p),'pair',to_jsonb(array[ana,luis]))->>'resultId')::uuid;
  begin
    perform public.decide_party_coverage(p,gen_random_uuid(),pg_temp.rev(p),offer,'accept','host');
    raise exception 'Expected no self-approval';
  exception when raise_exception then if sqlerrm<>'FORBIDDEN' then raise; end if; end;
  perform pg_temp.actor(ana);
  perform public.decide_party_coverage(p,gen_random_uuid(),pg_temp.rev(p),offer,'accept','beneficiary');
  if pg_temp.assigned(p,ana)<>'422' then raise exception 'Partial approval transferred cents'; end if;
  perform pg_temp.actor(luis);
  begin
    perform public.decide_party_coverage(p,gen_random_uuid(),pg_temp.rev(p),offer,'accept','beneficiary');
    if pg_temp.assigned(p,host)<>'1301' or public.get_party_settlement(p)->>'receivableCents'<>'0'
      then raise exception 'Wrong group coverage'; end if;
    raise sqlstate 'PT002';
  exception when sqlstate 'PT002' then null;
  end;
  perform public.decide_party_coverage(p,gen_random_uuid(),pg_temp.rev(p),offer,'reject','beneficiary');
  if pg_temp.assigned(p,ana)<>'422' then raise exception 'Rejection transferred cents'; end if;

  offer := (public.offer_party_coverage(p,gen_random_uuid(),pg_temp.rev(p),'person',to_jsonb(ana))->>'resultId')::uuid;
  perform pg_temp.actor(host);
  competing := (public.offer_party_coverage(p,gen_random_uuid(),pg_temp.rev(p),'person',to_jsonb(ana))->>'resultId')::uuid;
  perform pg_temp.actor(ana);
  perform public.decide_party_coverage(p,gen_random_uuid(),pg_temp.rev(p),offer,'accept','beneficiary');
  if pg_temp.assigned(p,ana)<>'0' or pg_temp.assigned(p,luis)<>'867' then raise exception 'Incorrect transfer'; end if;
  begin
    perform public.decide_party_coverage(p,gen_random_uuid(),pg_temp.rev(p),competing,'accept','beneficiary');
    raise exception 'Expected expiry';
  exception when raise_exception then if sqlerrm<>'COVERAGE_EXPIRED' then raise; end if; end;
  if public.list_settlement_notices(p)='[]' then raise exception 'Missing notices'; end if;
  if exists(select 1 from public.party_settlement_notices where recipient_id<>ana) then raise exception 'Leaked notices'; end if;

  perform pg_temp.actor(host);
  second_bill := second_bill || '{"baseCents":600}';
  impact := public.preview_party_bill_impact(p,2,pg_temp.rev(p),'update',second_id,second_bill);
  if not (impact->'invalidatedCoverages' @> jsonb_build_array(offer)) or pg_temp.assigned(p,ana)<>'0'
    then raise exception 'Invalid preview or preview wrote data'; end if;
  begin
    perform public.mutate_party_bill(p,gen_random_uuid(),2,'update',second_id,second_bill);
    raise exception 'Expected review';
  exception when raise_exception then if sqlerrm<>'IMPACT_REQUIRED' then raise; end if; end;
  perform public.mutate_party_bill(p,gen_random_uuid(),2,'update',second_id,second_bill,impact->>'impactToken');
  if pg_temp.assigned(p,ana)<>'400' or pg_temp.assigned(p,luis)<>'667' then raise exception 'Wrong line invalidation'; end if;

  -- Editing the included roster must remove only this bill's share and reset affected payments.
  perform pg_temp.actor(ana);
  perform public.set_party_payment(p,gen_random_uuid(),pg_temp.rev(p),ana,'report');
  perform pg_temp.actor(host);
  second_bill := second_bill || jsonb_build_object('includedParticipantIds',array[host]);
  impact := public.preview_party_bill_impact(p,3,pg_temp.rev(p),'update',second_id,second_bill);
  if not (impact->'resetPayments' @> jsonb_build_array(jsonb_build_object('accountId',ana,'before','400','after','0')))
    or pg_temp.assigned(p,ana)<>'400' then raise exception 'Wrong participant edit preview'; end if;
  perform public.mutate_party_bill(p,gen_random_uuid(),3,'update',second_id,second_bill,impact->>'impactToken');
  if pg_temp.assigned(p,ana)<>'0' or pg_temp.assigned(p,luis)<>'667' or pg_temp.assigned(p,host)<>'934'
    then raise exception 'Excluded participant kept a share or an unrelated transfer was removed'; end if;

  perform pg_temp.actor(outsider);
  begin
    perform public.get_party_settlement(p);
    raise exception 'Expected unauthorized read to fail';
  exception when raise_exception then if sqlerrm<>'FORBIDDEN' then raise; end if; end;
  perform pg_temp.actor(host);
  perform public.finalize_party(p,gen_random_uuid(),pg_temp.rev(p));
  before_close := public.get_party_settlement(p);
  if before_close#>>'{party,phase}'<>'FINALIZED' or before_close->>'totalCents'<>'1601'
    then raise exception 'Bad close snapshot'; end if;
  perform public.finalize_party(p,gen_random_uuid(),pg_temp.rev(p));
  begin
    perform public.mutate_party_bill(p,gen_random_uuid(),3,'delete',second_id,null);
    raise exception 'Expected closed write to fail';
  exception when raise_exception then if sqlerrm<>'PARTY_FINALIZED' then raise; end if; end;
  if public.get_party_settlement(p)<>before_close then raise exception 'Snapshot changed'; end if;
  perform public.finalize_party(empty,gen_random_uuid(),pg_temp.rev(empty));
  if public.get_party_settlement(empty)->>'totalCents'<>'0' then raise exception 'Wrong empty total'; end if;
end $$;
rollback;
