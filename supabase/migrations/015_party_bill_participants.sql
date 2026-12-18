begin;

-- NULL preserves the original all-participants behavior for existing bills.
alter table public.party_bills add column included_participant_ids uuid[];
alter table public.party_bills add constraint party_bills_nonempty_participants
 check (included_participant_ids is null or cardinality(included_participant_ids) > 0);

create or replace function public.get_party_bills(p_party_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
 if not public.is_party_member(p_party_id) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 select jsonb_build_object(
  'partyId',p.id,'ownerId',p.owner_id,'currencyCode',p.currency_code,
  'weightsRevision',coalesce(w.revision,0),'billsRevision',coalesce(s.revision,0),
  'participants',(select coalesce(jsonb_agg(jsonb_build_object('accountId',pp.account_id,'displayName',coalesce(pr.display_name,'Panita'),'joinedAt',pp.joined_at) order by pp.joined_at,pp.account_id),'[]') from public.party_participants pp join public.profiles pr on pr.id=pp.account_id where pp.party_id=p.id),
  'bills',(select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'partyId',b.party_id,'title',b.title,'category',b.category,'baseCents',b.base_cents,'charge',case when b.charge_kind='none' then jsonb_build_object('kind','none') when b.charge_mode='percent' then jsonb_build_object('kind',b.charge_kind,'mode','percent','basisPoints',b.charge_value) else jsonb_build_object('kind',b.charge_kind,'mode','fixed','fixedCents',b.charge_value) end,'chargeCents',b.charge_cents,'totalCents',b.total_cents,'weightRevision',b.weight_revision,'revision',b.revision,'createdAt',b.created_at,'updatedAt',b.updated_at,'deletedAt',b.deleted_at,'includedParticipantIds',b.included_participant_ids,'allocations',(select coalesce(jsonb_agg(jsonb_build_object('billId',a.bill_id,'accountId',a.account_id,'amountCents',a.amount_cents,'weightRevision',a.weight_revision)),'[]') from public.party_bill_allocations a where a.bill_id=b.id)) order by b.created_at desc,b.id desc),'[]') from public.party_bills b where b.party_id=p.id and b.deleted_at is null),
  'balances',(select coalesce(jsonb_agg(jsonb_build_object('accountId',pp.account_id,'amountCents',coalesce(x.amount,0)) order by pp.joined_at,pp.account_id),'[]') from public.party_participants pp left join (select a.account_id,sum(a.amount_cents)::bigint amount from public.party_bill_allocations a join public.party_bills b on b.id=a.bill_id where b.party_id=p.id and b.deleted_at is null group by a.account_id) x on x.account_id=pp.account_id where pp.party_id=p.id),
  'notices',(select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'partyId',n.party_id,'recipientId',n.recipient_id,'billId',n.bill_id,'billsRevision',n.bills_revision,'changeKind',n.change_kind,'billTitle',n.bill_title,'newShareCents',n.new_share_cents,'previousShareCents',n.previous_share_cents,'newBalanceCents',n.new_balance_cents,'createdAt',n.created_at,'readAt',n.read_at) order by n.created_at desc),'[]') from public.party_bill_notices n where n.party_id=p.id and n.recipient_id=auth.uid()),
  'unreadCount',(select count(*) from public.party_bill_notices n where n.party_id=p.id and n.recipient_id=auth.uid() and n.read_at is null)
 ) into result from public.parties p left join public.party_weight_configurations w on w.party_id=p.id left join public.party_bills_state s on s.party_id=p.id where p.id=p_party_id;
 if result is null then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
 if coalesce((result->>'weightsRevision')::bigint,0)=0 then raise exception 'WEIGHTS_UNCONFIRMED' using errcode='22023'; end if;
 return result;
end $$;
revoke all on function public.get_party_bills(uuid) from public,anon;
grant execute on function public.get_party_bills(uuid) to authenticated;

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
  with blocks as (
   select block from jsonb_array_elements(w.blocks) as entries(block)
  ), candidates as (
   select (block->>'accountId')::uuid as account_id, (block->>'weight')::numeric * 2 as units
   from blocks where block->>'kind'='single'
   union all
   select (member->>'accountId')::uuid,
    case when selected_ids is null or not exists (
      select 1 from jsonb_array_elements(block->'members') as siblings(sibling)
      where not ((sibling->>'accountId')::uuid=any(selected_ids))
    ) then (block->>'weight')::numeric
    else (member->>'previousWeight')::numeric * 2 end
   from (select block from blocks where block->>'kind'='pair') as pairs
   cross join lateral jsonb_array_elements(pairs.block->'members') as members(member)
  ), included as (
   select pp.account_id,pp.joined_at,candidates.units,sum(candidates.units) over() as denom
   from candidates join public.party_participants pp on pp.account_id=candidates.account_id
   where pp.party_id=p_party_id and (selected_ids is null or pp.account_id=any(selected_ids))
  ), portions as (
   select *,div(total*units,denom)::bigint as flo,mod(total*units,denom) as rem from included
  ), ranked as (
   select *,row_number() over(order by rem desc,joined_at,account_id) as rn,sum(flo) over() as flo_sum
   from portions
  )
  insert into public.party_bill_allocations(party_id,bill_id,account_id,amount_cents,weight_revision)
  select p_party_id,new_id,pp.account_id,
   coalesce(ranked.flo + case when ranked.rn<=total-ranked.flo_sum then 1 else 0 end,0),w.revision
  from public.party_participants pp left join ranked on ranked.account_id=pp.account_id
  where pp.party_id=p_party_id;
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
