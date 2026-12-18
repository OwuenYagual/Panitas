begin;
-- Same lock order as join/close/confirm. Prevent a close between replacement and backfill.
lock table public.parties in share row exclusive mode;
lock table public.party_participants in share row exclusive mode;

create or replace function public.validate_party_weight_blocks(p_party_id uuid,p_blocks jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare b jsonb; m jsonb; ids uuid[]='{}'; id uuid; members jsonb;
begin
 if p_blocks is null or jsonb_typeof(p_blocks)<>'array' or jsonb_array_length(p_blocks)=0 then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
 for b in select value from jsonb_array_elements(p_blocks) loop
  if jsonb_typeof(b)<>'object' or jsonb_typeof(b->'weight') is distinct from 'number' then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
  if (b->>'weight')::numeric<1 or (b->>'weight')::numeric>9007199254740991 or trunc((b->>'weight')::numeric)<>(b->>'weight')::numeric then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
  if b->>'kind'='single' then
   if (select count(*) from jsonb_object_keys(b))<>3 or not(b ?& array['kind','accountId','weight']) then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
   members=jsonb_build_array(jsonb_build_object('accountId',b->'accountId','previousWeight',1));
  elsif b->>'kind'='pair' then
   if (select count(*) from jsonb_object_keys(b))<>3 or not(b ?& array['kind','members','weight']) or jsonb_typeof(b->'members') is distinct from 'array' then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
   members=b->'members';
   if jsonb_array_length(members)<>2 then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
  else raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
  for m in select value from jsonb_array_elements(members) loop
   if jsonb_typeof(m)<>'object' or (select count(*) from jsonb_object_keys(m))<>2 or not(m ?& array['accountId','previousWeight']) or jsonb_typeof(m->'accountId') is distinct from 'string' or jsonb_typeof(m->'previousWeight') is distinct from 'number' then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
   if (m->>'previousWeight')::numeric<1 or (m->>'previousWeight')::numeric>9007199254740991 or trunc((m->>'previousWeight')::numeric)<>(m->>'previousWeight')::numeric then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
   id=(m->>'accountId')::uuid;
   if m->>'accountId' <> id::text then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
   if id=any(ids) or not exists(select 1 from public.party_participants pp where pp.party_id=p_party_id and pp.account_id=id) then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
   ids=array_append(ids,id);
  end loop;
 end loop;
 if cardinality(ids)<>(select count(*) from public.party_participants where party_id=p_party_id) or not exists(select 1 from public.parties party where party.id=p_party_id and party.owner_id=any(ids)) then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'INVALID_CONFIGURATION' using errcode='22023';
end $$;
revoke all on function public.validate_party_weight_blocks(uuid,jsonb) from public,anon,authenticated;

create or replace function public.get_party_weights(p_party_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
 if not public.is_party_member(p_party_id) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 select jsonb_build_object(
 'partyId',p.id,'ownerId',p.owner_id,'phase',p.phase,
 'participants',(select jsonb_agg(jsonb_build_object('accountId',pp.account_id,'displayName',coalesce(pr.display_name,'Panita'),'joinedAt',pp.joined_at) order by pp.joined_at,pp.account_id) from public.party_participants pp join public.profiles pr on pr.id=pp.account_id where pp.party_id=p.id),
 'configuration',case when c.party_id is null then null else jsonb_build_object('partyId',c.party_id,'revision',c.revision,'blocks',c.blocks,'confirmedAt',c.confirmed_at,'confirmedBy',c.confirmed_by,'lastRequestId',c.last_request_id,'lastExpectedRevision',c.last_expected_revision) end)
 into result from public.parties p left join public.party_weight_configurations c on c.party_id=p.id where p.id=p_party_id;
 if result is null then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
 if result->>'phase'<>'WEIGHT_CONFIGURATION' then raise exception 'WRONG_PHASE' using errcode='22023'; end if;
 if result->'configuration'='null'::jsonb then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
 return result;
end $$;
revoke all on function public.get_party_weights(uuid) from public,anon;
grant execute on function public.get_party_weights(uuid) to authenticated;

create or replace function public.close_party(p_party_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare p public.parties%rowtype; b jsonb;
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
 select * into p from public.parties where id=p_party_id for update;
 if not found then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
 if p.owner_id<>auth.uid() then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p.phase='LOBBY_OPEN' then
  select jsonb_agg(jsonb_build_object('kind','single','accountId',account_id,'weight',1) order by joined_at,account_id) into b from public.party_participants where party_id=p_party_id;
  perform public.validate_party_weight_blocks(p_party_id,b);
  insert into public.party_weight_configurations(party_id,blocks) values(p_party_id,b);
  update public.parties set phase='WEIGHT_CONFIGURATION' where id=p_party_id;
 end if;
end $$;
revoke all on function public.close_party(uuid) from public,anon;
grant execute on function public.close_party(uuid) to authenticated;

create or replace function public.confirm_party_weights(p_party_id uuid,p_expected_revision bigint,p_request_id uuid,p_blocks jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.parties%rowtype; c public.party_weight_configurations%rowtype; fingerprint text;
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
 select * into p from public.parties where id=p_party_id for update;
 if not found then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
 if p.owner_id<>auth.uid() then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p.phase<>'WEIGHT_CONFIGURATION' then raise exception 'WRONG_PHASE' using errcode='22023'; end if;
 if p_request_id is null or p_expected_revision is null or p_expected_revision<0 or p_expected_revision>9007199254740991 then raise exception 'INVALID_REQUEST' using errcode='22023'; end if;
 select * into c from public.party_weight_configurations where party_id=p_party_id for update;
 if not found then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
 -- JSONB canonicalizes object keys but preserves arrays. Compare full canonical payload as well as request id.
 fingerprint=md5(p_blocks::text);
 if c.last_request_id=p_request_id then
  if c.last_expected_revision<>p_expected_revision or c.last_payload_hash is distinct from fingerprint or c.blocks is distinct from p_blocks then raise exception 'INVALID_REQUEST' using errcode='22023'; end if;
  return public.get_party_weights(p_party_id);
 end if;
 if c.revision<>p_expected_revision then raise exception 'VERSION_CONFLICT' using errcode='40001'; end if;
 perform public.validate_party_weight_blocks(p_party_id,p_blocks);
 if c.revision>=9007199254740991 then raise exception 'INVALID_REQUEST' using errcode='22023'; end if;
 update public.party_weight_configurations set blocks=p_blocks,revision=c.revision+1,confirmed_at=clock_timestamp(),confirmed_by=auth.uid(),last_request_id=p_request_id,last_expected_revision=p_expected_revision,last_payload_hash=fingerprint where party_id=p_party_id;
 return public.get_party_weights(p_party_id);
end $$;
revoke all on function public.confirm_party_weights(uuid,bigint,uuid,jsonb) from public,anon;
grant execute on function public.confirm_party_weights(uuid,bigint,uuid,jsonb) to authenticated;

insert into public.party_weight_configurations(party_id,blocks)
select p.id,jsonb_agg(jsonb_build_object('kind','single','accountId',pp.account_id,'weight',1) order by pp.joined_at,pp.account_id)
from public.parties p join public.party_participants pp on pp.party_id=p.id where p.phase='WEIGHT_CONFIGURATION'
group by p.id on conflict(party_id) do nothing;
commit;


