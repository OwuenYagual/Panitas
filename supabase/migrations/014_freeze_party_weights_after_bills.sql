begin;
create or replace function public.confirm_party_weights(p_party_id uuid,p_expected_revision bigint,p_request_id uuid,p_blocks jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.parties%rowtype; c public.party_weight_configurations%rowtype; fingerprint text;
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
 select * into p from public.parties where id=p_party_id for update;
 if not found then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
 if p.owner_id<>auth.uid() then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p.phase<>'WEIGHT_CONFIGURATION' then raise exception 'WRONG_PHASE' using errcode='22023'; end if;
 if exists(select 1 from public.party_bills where party_id=p_party_id) then raise exception 'BILLS_EXIST' using errcode='22023'; end if;
 if p_request_id is null or p_expected_revision is null or p_expected_revision<0 or p_expected_revision>9007199254740991 then raise exception 'INVALID_REQUEST' using errcode='22023'; end if;
 select * into c from public.party_weight_configurations where party_id=p_party_id for update;
 if not found then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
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
commit;

