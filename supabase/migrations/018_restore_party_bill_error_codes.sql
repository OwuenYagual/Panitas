-- Restore the SQLSTATE contract of mutate_party_bill from migration 016.
-- The six-argument RPC delegates to this settlement-aware overload.
begin;

create or replace function public.mutate_party_bill(p_party_id uuid,p_request_id uuid,p_expected_bills_revision bigint,p_kind text,
  p_bill_id uuid,p_draft jsonb,p_impact_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  party public.parties;
  actor uuid := auth.uid();
  before_detail jsonb;
  impact jsonb;
  token text;
  response jsonb;
begin
  if actor is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
  select * into party from public.parties where id=p_party_id for update;
  if not found then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
  if actor<>party.owner_id then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if exists(select 1 from public.party_bill_requests where party_id=p_party_id and request_id=p_request_id) then
    return public.mutate_party_bill_before_settlement(p_party_id,p_request_id,p_expected_bills_revision,p_kind,p_bill_id,p_draft);
  end if;
  if party.phase='FINALIZED' then raise exception 'PARTY_FINALIZED'; end if;
  before_detail := public.settlement_detail(p_party_id);
  token := md5(jsonb_build_array(actor,p_party_id,p_expected_bills_revision,before_detail->>'revision',p_kind,p_bill_id,p_draft)::text);
  response := public.mutate_party_bill_before_settlement(p_party_id,p_request_id,p_expected_bills_revision,p_kind,p_bill_id,p_draft);
  impact := public.reconcile_settlement_bill(p_party_id,before_detail->'participants',actor);
  if (impact->'invalidatedCoverages'<>'[]' or impact->'resetPayments'<>'[]' or impact->'expiredOffers'<>'[]')
    and p_impact_token is distinct from token then
    raise exception 'IMPACT_REQUIRED' using detail=(impact || jsonb_build_object('impactToken',token))::text;
  end if;
  return response;
end $$;

notify pgrst, 'reload schema';
commit;
