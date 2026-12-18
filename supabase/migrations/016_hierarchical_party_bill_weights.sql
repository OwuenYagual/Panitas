begin;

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
   if jsonb_typeof(m)<>'object' or (select count(*) from jsonb_object_keys(m))<>(case when m ? 'internalWeight' then 3 else 2 end) or not(m ?& array['accountId','previousWeight']) or jsonb_typeof(m->'accountId') is distinct from 'string' or jsonb_typeof(m->'previousWeight') is distinct from 'number' then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
   if (m->>'previousWeight')::numeric<1 or (m->>'previousWeight')::numeric>9007199254740991 or trunc((m->>'previousWeight')::numeric)<>(m->>'previousWeight')::numeric then raise exception 'INVALID_CONFIGURATION' using errcode='22023'; end if;
   if m ? 'internalWeight' then
    if jsonb_typeof(m->'internalWeight') is distinct from 'number' then
     raise exception 'INVALID_CONFIGURATION' using errcode='22023';
    end if;
    if (m->>'internalWeight')::numeric<1 or (m->>'internalWeight')::numeric>9007199254740991
      or trunc((m->>'internalWeight')::numeric)<>(m->>'internalWeight')::numeric then
     raise exception 'INVALID_CONFIGURATION' using errcode='22023';
    end if;
   end if;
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


-- External cents belong to blocks. Only the second pass uses internal weights.
create function public.allocate_party_bill_cents(
 p_party_id uuid, p_blocks jsonb, p_included_ids uuid[], p_total_cents bigint
)
returns table(account_id uuid, amount_cents bigint)
language sql stable set search_path='' as $$
 with blocks as (
  select block, block_no, (block->>'weight')::numeric as group_weight
  from jsonb_array_elements(p_blocks) with ordinality as entries(block, block_no)
 ), members as (
  select block_no, group_weight, (block->>'accountId')::uuid as account_id, 1::numeric as internal_weight
  from blocks where block->>'kind'='single'
  union all
  select block_no, group_weight, (member->>'accountId')::uuid,
   coalesce((member->>'internalWeight')::numeric,1)
  from blocks
  cross join lateral jsonb_array_elements(block->'members') as entries(member)
  where block->>'kind'='pair'
 ), active as (
  select m.*, pp.joined_at
  from members m join public.party_participants pp on pp.account_id=m.account_id
  where pp.party_id=p_party_id and (p_included_ids is null or pp.account_id=any(p_included_ids))
 ), active_blocks as (
  -- Use the earliest active member as the tie-break for the block.
  select distinct on (block_no) block_no,group_weight,joined_at,account_id
  from active order by block_no,joined_at,account_id
 ), group_units as (
  select *,sum(group_weight) over() as total_group_weight from active_blocks
 ), group_quotients as (
  select *,div(p_total_cents*group_weight,total_group_weight) as whole,
    mod(p_total_cents*group_weight,total_group_weight) as remainder
  from group_units
 ), group_ranked as (
  select *,row_number() over(order by remainder desc,joined_at,account_id) as rank,
    sum(whole) over() as distributed
  from group_quotients
 ), group_cents as (
  select block_no,whole+case when rank<=p_total_cents-distributed then 1 else 0 end as cents
  from group_ranked
 ), member_units as (
  select active.*,group_cents.cents,sum(active.internal_weight) over(partition by active.block_no) as internal_total
  from active join group_cents using (block_no)
 ), member_quotients as (
  select *,div(cents*internal_weight,internal_total) as whole,
    mod(cents*internal_weight,internal_total) as remainder
  from member_units
 ), member_ranked as (
  select *,row_number() over(partition by block_no order by remainder desc,joined_at,account_id) as rank,
    sum(whole) over(partition by block_no) as distributed
  from member_quotients
 )
 select pp.account_id,coalesce((r.whole+case when r.rank<=r.cents-r.distributed then 1 else 0 end)::bigint,0)
 from public.party_participants pp left join member_ranked r on r.account_id=pp.account_id
 where pp.party_id=p_party_id;
$$;
revoke all on function public.allocate_party_bill_cents(uuid,jsonb,uuid[],bigint) from public,anon,authenticated;

create or replace function public.mutate_party_bill(p_party_id uuid,p_request_id uuid,p_expected_bills_revision bigint,p_kind text,p_bill_id uuid,p_draft jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); p public.parties%rowtype; w public.party_weight_configurations%rowtype; st public.party_bills_state%rowtype;
 b public.party_bills%rowtype; new_id uuid; rev bigint; title_value text; cat text; base bigint; ck text; cm text; cv bigint; cc bigint; total bigint; payload text;
 selected_ids uuid[]; previous_ids uuid[]; previous_shares jsonb;
begin
 if actor is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
 select * into p from public.parties where id=p_party_id for update;
 if not found then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
 if p.owner_id<>actor then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 select * into w from public.party_weight_configurations where party_id=p_party_id for update;
 if not found or w.revision=0 or w.confirmed_at is null then raise exception 'WEIGHTS_UNCONFIRMED' using errcode='22023'; end if;
 insert into public.party_bills_state(party_id) values(p_party_id) on conflict do nothing;
 select * into st from public.party_bills_state where party_id=p_party_id for update;
 payload=coalesce(p_draft::text,'null')||':'||coalesce(p_bill_id::text,'');
 if exists(select 1 from public.party_bill_requests r where r.party_id=p_party_id and r.request_id=p_request_id) then
  if not exists(select 1 from public.party_bill_requests r where r.party_id=p_party_id and r.request_id=p_request_id and r.actor_id=actor and r.kind=p_kind and r.payload_hash=md5(payload) and r.expected_revision=p_expected_bills_revision) then raise exception 'INVALID_REQUEST' using errcode='22023'; end if;
  return jsonb_build_object('snapshot',public.get_party_bills(p_party_id),'replay',true);
 end if;
 if p_expected_bills_revision<>st.revision then raise exception 'VERSION_CONFLICT' using errcode='40001'; end if;
 if p_kind not in ('create','update','delete') or p_request_id is null or p_expected_bills_revision is null then raise exception 'INVALID_REQUEST' using errcode='22023'; end if;
 if p_kind='create' then
  if p_draft is null or p_bill_id is not null then raise exception 'INVALID_BILL' using errcode='22023'; end if;
  new_id=gen_random_uuid();
 else
  select * into b from public.party_bills where id=p_bill_id and party_id=p_party_id and deleted_at is null for update;
  if not found then raise exception 'BILL_NOT_FOUND' using errcode='P0002'; end if;
  new_id=b.id;
  previous_ids=b.included_participant_ids;
  select jsonb_object_agg(account_id::text, amount_cents) into previous_shares
   from public.party_bill_allocations where bill_id=new_id;
 end if;
 if p_kind<>'delete' then
  -- A legacy edit omits this field. Explicit JSON null restores all participants.
  selected_ids=previous_ids;
  if p_draft ? 'includedParticipantIds' then
   if p_draft->'includedParticipantIds' = 'null'::jsonb then
    selected_ids=null;
   else
    if jsonb_typeof(p_draft->'includedParticipantIds') <> 'array' then
     raise exception 'INVALID_BILL' using errcode='22023';
    end if;
    select array(select value::uuid from jsonb_array_elements_text(p_draft->'includedParticipantIds')) into selected_ids;
   end if;
  end if;
  if selected_ids is not null and (
    cardinality(selected_ids)=0 or
    cardinality(selected_ids)<>(select count(*) from public.party_participants pp
      where pp.party_id=p_party_id and pp.account_id=any(selected_ids))
  ) then
   raise exception 'INVALID_BILL' using errcode='22023';
  end if;
  title_value=btrim(p_draft->>'title'); cat=p_draft->>'category'; base=(p_draft->>'baseCents')::bigint;
  ck=p_draft#>>'{charge,kind}'; cm=coalesce(p_draft#>>'{charge,mode}','none');
  if cm='percent' then cv=(p_draft#>>'{charge,basisPoints}')::bigint; cc=floor((base::numeric*cv+5000)/10000)::bigint;
  elsif cm='fixed' then cv=(p_draft#>>'{charge,fixedCents}')::bigint; cc=cv;
  else cv=0;cc=0;cm='none'; end if;
  total=base+cc;
  if char_length(title_value) not between 1 and 40 or cat not in ('restaurant','arcade','transport','drinks','other') or base<1 or base>9007199254740991 or ck not in ('none','tip','tax') or cm not in ('none','percent','fixed') or cv<0 or (cm='percent' and cv>10000) or total>9007199254740991 then raise exception 'INVALID_BILL' using errcode='22023'; end if;
  if p_kind='create' then insert into public.party_bills(id,party_id,title,category,base_cents,charge_kind,charge_mode,charge_value,charge_cents,total_cents,weight_revision,included_participant_ids) values(new_id,p_party_id,title_value,cat,base,ck,cm,cv,cc,total,w.revision,selected_ids);
  else update public.party_bills set title=title_value,category=cat,base_cents=base,charge_kind=ck,charge_mode=cm,charge_value=cv,charge_cents=cc,total_cents=total,included_participant_ids=selected_ids,revision=revision+1,updated_at=clock_timestamp() where id=new_id; end if;
  delete from public.party_bill_allocations where bill_id=new_id;
  insert into public.party_bill_allocations(party_id,bill_id,account_id,amount_cents,weight_revision)
  select p_party_id,new_id,a.account_id,a.amount_cents,w.revision
  from public.allocate_party_bill_cents(p_party_id,w.blocks,selected_ids,total) a;
 else
  update public.party_bills set deleted_at=clock_timestamp(),updated_at=clock_timestamp(),revision=revision+1 where id=new_id;
 end if;
 rev=st.revision+1;update public.party_bills_state set revision=rev,updated_at=clock_timestamp() where party_id=p_party_id;
 with recipients as (
  select pp.account_id,
   (p_kind<>'create' and (previous_ids is null or pp.account_id=any(previous_ids))) as was_included,
   (p_kind<>'delete' and (selected_ids is null or pp.account_id=any(selected_ids))) as is_included
  from public.party_participants pp where pp.party_id=p_party_id
 ), balances as (
  select a.account_id,sum(a.amount_cents) as amount
  from public.party_bill_allocations a join public.party_bills bill on bill.id=a.bill_id
  where bill.party_id=p_party_id and bill.deleted_at is null group by a.account_id
 )
 insert into public.party_bill_notices(
  party_id,recipient_id,bill_id,bills_revision,change_kind,bill_title,
  new_share_cents,previous_share_cents,new_balance_cents
 )
 select p_party_id,r.account_id,new_id,rev,
  case p_kind when 'create' then 'created' when 'update' then 'updated' else 'deleted' end,
  coalesce(title_value,b.title),
  case when r.is_included then coalesce(a.amount_cents,0) else 0 end,
  case when r.was_included then coalesce((previous_shares->>r.account_id::text)::bigint,0) end,
  coalesce(balances.amount,0)
 from recipients r
 left join balances on balances.account_id=r.account_id
 left join public.party_bill_allocations a on a.bill_id=new_id and a.account_id=r.account_id
 where r.was_included or r.is_included;
 insert into public.party_bill_requests(party_id,request_id,actor_id,kind,payload_hash,expected_revision,resulting_revision,bill_id) values(p_party_id,p_request_id,actor,p_kind,md5(payload),p_expected_bills_revision,rev,new_id);
 return jsonb_build_object('snapshot',public.get_party_bills(p_party_id),'replay',false);
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'INVALID_BILL' using errcode='22023';
end $$;
revoke all on function public.mutate_party_bill(uuid,uuid,bigint,text,uuid,jsonb) from public,anon;
grant execute on function public.mutate_party_bill(uuid,uuid,bigint,text,uuid,jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
