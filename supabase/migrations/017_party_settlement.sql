begin;

alter table public.parties drop constraint parties_phase_check;
alter table public.parties add column finalized_at timestamptz, add column final_total_cents text;
alter table public.parties add constraint parties_phase_check check (
  (phase in ('LOBBY_OPEN','WEIGHT_CONFIGURATION') and finalized_at is null and final_total_cents is null)
  or (phase = 'FINALIZED' and finalized_at is not null and final_total_cents is not null and final_total_cents ~ '^[0-9]+$')
);
create table public.party_settlement_state (
  party_id uuid primary key references public.parties on delete cascade,
  revision bigint not null default 0 check (revision >= 0),
  updated_at timestamptz not null default now()
);
create table public.party_payment_events (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null,
  account_id uuid not null,
  revision bigint not null,
  amount_cents numeric not null check (amount_cents >= 0 and amount_cents = trunc(amount_cents)),
  status text not null check (status in ('pending','reported','paid')),
  actor_id uuid not null,
  reason text not null,
  created_at timestamptz not null default now(),
  unique (party_id, account_id, revision),
  foreign key (party_id, account_id) references public.party_participants,
  foreign key (party_id, actor_id) references public.party_participants
);
create table public.party_coverages (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null,
  payer_id uuid not null,
  scope text not null check (scope in ('person','pair','bill','party')),
  target_id uuid[] not null,
  status text not null default 'pending' check (status in ('pending','confirmed','rejected','cancelled','expired')),
  offered_at timestamptz not null default now(),
  resolved_at timestamptz,
  revision bigint not null,
  unique (id, party_id),
  foreign key (party_id, payer_id) references public.party_participants
);
create table public.party_coverage_lines (
  party_id uuid not null,
  coverage_id uuid not null,
  bill_id uuid not null,
  beneficiary_id uuid not null,
  cents bigint not null check (cents > 0),
  activated_at timestamptz,
  invalidated_at timestamptz,
  primary key(coverage_id, bill_id, beneficiary_id),
  foreign key (coverage_id, party_id) references public.party_coverages(id, party_id),
  foreign key (bill_id, party_id) references public.party_bills(id, party_id),
  foreign key (party_id, beneficiary_id) references public.party_participants
);
create unique index settlement_single_transfer on public.party_coverage_lines(bill_id,beneficiary_id)
where activated_at is not null and invalidated_at is null;
create table public.party_coverage_decisions (
  party_id uuid not null,
  coverage_id uuid not null,
  actor_id uuid not null,
  decision text not null check(decision in ('accept','reject','cancel')),
  capacity text not null check(capacity in ('beneficiary','host','payer')),
  created_at timestamptz not null default now(),
  primary key (coverage_id,actor_id),
  foreign key (coverage_id,party_id) references public.party_coverages(id,party_id),
  foreign key (party_id,actor_id) references public.party_participants
);
create table public.party_settlement_notices (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null,
  recipient_id uuid not null,
  revision bigint not null,
  kind text not null,
  actor_id uuid not null,
  coverage_id uuid not null,
  details jsonb not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  foreign key (party_id,recipient_id) references public.party_participants,
  foreign key (party_id,actor_id) references public.party_participants,
  foreign key (coverage_id,party_id) references public.party_coverages(id,party_id)
);
create index settlement_notices_recipient on public.party_settlement_notices(party_id,recipient_id,created_at desc);
create table public.party_settlement_requests (
  party_id uuid not null,
  request_id uuid not null,
  actor_id uuid not null,
  kind text not null,
  payload_hash text not null,
  resulting_revision bigint not null,
  result_id uuid,
  primary key(party_id,request_id),
  foreign key (party_id,actor_id) references public.party_participants
);
create table public.party_final_snapshots (
  party_id uuid primary key references public.parties,
  revision bigint not null,
  finalized_at timestamptz not null,
  schema_version integer not null default 1,
  detail jsonb not null
);

do $$
declare t text;
begin
  foreach t in array array['party_settlement_state','party_payment_events','party_coverages',
    'party_coverage_lines','party_coverage_decisions','party_settlement_notices',
    'party_settlement_requests','party_final_snapshots'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
  end loop;
end $$;
grant select on public.party_settlement_state,public.party_settlement_notices to authenticated;
create policy settlement_member_revision on public.party_settlement_state for select to authenticated
using (public.is_party_member(party_id));
create policy settlement_notice_recipient on public.party_settlement_notices for select to authenticated
using (recipient_id = auth.uid() and public.is_party_member(party_id));
alter publication supabase_realtime add table public.party_settlement_state,public.party_settlement_notices;

insert into public.party_settlement_state(party_id) select id from public.parties;

create function public.bump_party_settlement() returns trigger
language plpgsql security definer set search_path = '' as $$
declare id uuid; 
begin
  if TG_TABLE_NAME = 'parties' then id := new.id;
  else id := new.party_id; end if;
  insert into public.party_settlement_state(party_id) values(id)
  on conflict (party_id) do update set revision = public.party_settlement_state.revision + 1, updated_at = clock_timestamp();
  return new;
end $$;
revoke all on function public.bump_party_settlement() from public,anon,authenticated;
create trigger settlement_on_party after insert on public.parties for each row execute function public.bump_party_settlement();
create trigger settlement_on_member after insert on public.party_participants for each row execute function public.bump_party_settlement();
create trigger settlement_on_weights after insert or update on public.party_weight_configurations for each row execute function public.bump_party_settlement();
create trigger settlement_on_bills after update on public.party_bills_state for each row execute function public.bump_party_settlement();

create function public.settlement_rows(p_id uuid)
returns table(account_id uuid, name text, original numeric, assigned numeric, due numeric, status text)
language sql stable set search_path = '' as $$
  with original as (
    select a.account_id, sum(a.amount_cents) cents
    from public.party_bill_allocations a join public.party_bills b on b.id=a.bill_id
    where a.party_id=p_id and b.deleted_at is null group by a.account_id
  ), shifts as (
    select c.payer_id id, l.cents::numeric cents from public.party_coverage_lines l
    join public.party_coverages c on c.id=l.coverage_id
    where l.party_id=p_id and l.activated_at is not null and l.invalidated_at is null
    union all
    select l.beneficiary_id, -l.cents::numeric from public.party_coverage_lines l
    where l.party_id=p_id and l.activated_at is not null and l.invalidated_at is null
  ), delta as (select id,sum(cents) cents from shifts group by id),
  amounts as (
    select pp.account_id, pf.display_name, pp.joined_at, p.owner_id,
      coalesce(o.cents,0) original, coalesce(o.cents,0)+coalesce(d.cents,0) assigned,
      coalesce((select e.status from public.party_payment_events e where e.party_id=p_id
        and e.account_id=pp.account_id order by e.revision desc limit 1),'pending') status
    from public.party_participants pp join public.parties p on p.id=pp.party_id
    join public.profiles pf on pf.id=pp.account_id left join original o on o.account_id=pp.account_id
    left join delta d on d.id=pp.account_id where pp.party_id=p_id
  )
  select account_id, display_name, original, assigned,
    case when account_id=owner_id or status='paid' then 0 else assigned end, status
  from amounts order by joined_at, account_id
$$;
revoke all on function public.settlement_rows(uuid) from public,anon,authenticated;

create function public.settlement_detail(p_id uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'party', jsonb_build_object('id',p.id,'name',p.name,'ownerId',p.owner_id,'currencyCode',p.currency_code,
      'createdAt',p.created_at,'phase',p.phase,'finalizedAt',p.finalized_at),
    'revision', s.revision::text, 'billsRevision', coalesce(bs.revision,0)::text,
    'totalCents', (select coalesce(sum(total_cents),0)::text from public.party_bills where party_id=p.id and deleted_at is null),
    'receivableCents', (select coalesce(sum(due),0)::text from public.settlement_rows(p.id)),
    'participants', (select coalesce(jsonb_agg(jsonb_build_object('accountId',r.account_id,
      'displayName',r.name,'originalCents',r.original::text,'assignedCents',r.assigned::text,
      'dueCents',r.due::text,'paymentStatus',r.status)), '[]') from public.settlement_rows(p.id) r),
    'bills', (select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'title',b.title,
      'totalCents',b.total_cents::text,'allocations',(select coalesce(jsonb_object_agg(a.account_id,a.amount_cents::text),'{}')
        from public.party_bill_allocations a where a.bill_id=b.id)) order by b.created_at,b.id),'[]')
      from public.party_bills b where b.party_id=p.id and b.deleted_at is null),
    'pairs', (select coalesce(jsonb_agg((select jsonb_agg(m->>'accountId') from jsonb_array_elements(bl->'members') m)),'[]')
      from public.party_weight_configurations w cross join lateral jsonb_array_elements(w.blocks) bl
      where w.party_id=p.id and w.confirmed_at is not null and bl->>'kind'='pair'),
    'weights', (select w.blocks from public.party_weight_configurations w where w.party_id=p.id and w.confirmed_at is not null),
    'coverages', (select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'payerId',c.payer_id,'scope',c.scope,
      'target',c.target_id,'status',c.status,'lines',(select coalesce(jsonb_agg(jsonb_build_object('billId',l.bill_id,
        'beneficiaryId',l.beneficiary_id,'cents',l.cents::text,'invalidated',l.invalidated_at is not null)
        order by l.bill_id,l.beneficiary_id),'[]') from public.party_coverage_lines l where l.coverage_id=c.id),
      'approvals',(select coalesce(jsonb_agg(d.actor_id),'[]') from public.party_coverage_decisions d
        where d.coverage_id=c.id and d.decision='accept')) order by c.offered_at,c.id),'[]')
      from public.party_coverages c where c.party_id=p.id),
    'paymentHistory', (select coalesce(jsonb_agg(jsonb_build_object('accountId',e.account_id,'actorId',e.actor_id,
      'status',e.status,'amountCents',e.amount_cents::text,'reason',e.reason,'createdAt',e.created_at)
      order by e.revision),'[]') from public.party_payment_events e where e.party_id=p.id)
  ) from public.parties p join public.party_settlement_state s on s.party_id=p.id
  left join public.party_bills_state bs on bs.party_id=p.id where p.id=p_id
$$;
revoke all on function public.settlement_detail(uuid) from public,anon,authenticated;

create function public.get_party_settlement(p_party_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_party_member(p_party_id) or auth.uid() is null then raise exception 'FORBIDDEN'; end if;
  return coalesce((select detail from public.party_final_snapshots where party_id=p_party_id),
    public.settlement_detail(p_party_id));
end $$;
revoke all on function public.get_party_settlement(uuid) from public,anon;
grant execute on function public.get_party_settlement(uuid) to authenticated;



create function public.settlement_lines(p_id uuid,p_payer uuid,p_scope text,p_target uuid[])
returns table(bill_id uuid,beneficiary_id uuid,cents bigint)
language sql stable set search_path='' as $$
  select a.bill_id,a.account_id,a.amount_cents
  from public.party_bill_allocations a join public.party_bills b on b.id=a.bill_id
  where b.party_id=p_id and b.deleted_at is null and a.account_id<>p_payer and a.amount_cents>0
    and (p_scope='party' or (p_scope='bill' and a.bill_id=p_target[1])
      or (p_scope in ('person','pair') and a.account_id=any(p_target)))
  order by a.bill_id,a.account_id
$$;
create function public.settlement_notice(p_coverage uuid,p_kind text,p_actor uuid,p_revision bigint)
returns void language sql set search_path='' as $$
  insert into public.party_settlement_notices(party_id,recipient_id,revision,kind,actor_id,coverage_id,details)
  select c.party_id, r.id, p_revision, p_kind, p_actor,c.id,jsonb_build_object(
    'scope',c.scope,'cents',(select sum(l.cents)::text from public.party_coverage_lines l where l.coverage_id=c.id))
  from public.party_coverages c join public.parties p on p.id=c.party_id
  cross join lateral (
    select c.payer_id id union select p.owner_id union
    select l.beneficiary_id from public.party_coverage_lines l where l.coverage_id=c.id
  ) r where c.id=p_coverage
$$;
create function public.settlement_coverage_conflict(p_coverage uuid) returns text
language sql stable set search_path='' as $$
  select case when exists(
    (select bill_id,beneficiary_id,cents from public.settlement_lines(c.party_id,c.payer_id,c.scope,c.target_id)
     except select bill_id,beneficiary_id,cents from public.party_coverage_lines where coverage_id=c.id)
    union all
    (select bill_id,beneficiary_id,cents from public.party_coverage_lines where coverage_id=c.id
     except select bill_id,beneficiary_id,cents from public.settlement_lines(c.party_id,c.payer_id,c.scope,c.target_id))
  ) then 'VERSION_CONFLICT'
  when exists(select 1 from public.party_coverage_lines l join public.party_coverage_lines other
    on other.bill_id=l.bill_id and other.beneficiary_id=l.beneficiary_id and other.coverage_id<>c.id
    where l.coverage_id=c.id and other.activated_at is not null and other.invalidated_at is null)
  then 'COVERAGE_CONFLICT'
  when exists(select 1 from public.settlement_rows(c.party_id) r where r.status<>'pending' and
    (r.account_id=c.payer_id or exists(select 1 from public.party_coverage_lines l where l.coverage_id=c.id and l.beneficiary_id=r.account_id)))
  then 'PAYMENT_LOCKED' end
  from public.party_coverages c where c.id=p_coverage
$$;
create function public.expire_party_coverages(p_id uuid,p_actor uuid,p_revision bigint,p_all boolean default false)
returns void language plpgsql set search_path='' as $$
declare changed uuid;
begin
  for changed in update public.party_coverages c set status='expired',resolved_at=clock_timestamp(),revision=p_revision
    where c.party_id=p_id and c.status='pending' and (p_all or public.settlement_coverage_conflict(c.id) is not null)
    returning c.id
  loop
    perform public.settlement_notice(changed,'expired',p_actor,p_revision);
  end loop;
end $$;
revoke all on function public.settlement_lines(uuid,uuid,text,uuid[]),
  public.settlement_notice(uuid,text,uuid,bigint),public.settlement_coverage_conflict(uuid),
  public.expire_party_coverages(uuid,uuid,bigint,boolean) from public,anon,authenticated;

create function public.command_party_settlement(p_party_id uuid,p_request_id uuid,p_expected_revision bigint,p_action jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  party public.parties;
  previous public.party_settlement_requests;
  c public.party_coverages;
  person record;
  rev bigint;
  operation text := p_action->>'kind';
  action text := p_action->>'action';
  scope text := p_action->>'scope';
  target uuid[];
  account uuid;
  result uuid;
  next_status text;
  problem text;
  representative boolean;
  beneficiary boolean;
  finished timestamptz;
begin
  if actor is null then raise exception 'UNAUTHENTICATED'; end if;
  select * into party from public.parties where id=p_party_id for update;
  if not found or not public.is_party_member(p_party_id) then raise exception 'FORBIDDEN'; end if;
  if p_request_id is null or p_expected_revision is null or operation is null then raise exception 'INVALID_REQUEST'; end if;
  select * into previous from public.party_settlement_requests where party_id=p_party_id and request_id=p_request_id;
  if found then
    if previous.actor_id<>actor or previous.payload_hash<>jsonb_build_array(p_action,p_expected_revision)::text then
      raise exception 'REQUEST_CONFLICT';
    end if;
    return jsonb_build_object('requestId',p_request_id,'resultingRevision',previous.resulting_revision::text,'resultId',previous.result_id);
  end if;
  if operation='finalize' and actor<>party.owner_id then raise exception 'FORBIDDEN'; end if;
  if party.phase='FINALIZED' then
    if operation='finalize' then
      return jsonb_build_object('requestId',p_request_id,'resultingRevision',
        (select revision::text from public.party_final_snapshots where party_id=p_party_id));
    end if;
    raise exception 'PARTY_FINALIZED';
  end if;
  select revision into rev from public.party_settlement_state where party_id=p_party_id for update;
  if rev<>p_expected_revision then raise exception 'VERSION_CONFLICT'; end if;
  rev := rev+1;

  if operation='payment' then
    account := (p_action->>'accountId')::uuid;
    if (action='report' and actor is distinct from account)
      or (action in ('confirm','reset') and actor<>party.owner_id) then raise exception 'FORBIDDEN'; end if;
    select * into person from public.settlement_rows(p_party_id) r where r.account_id=account;
    if not found or account=party.owner_id or person.assigned<=0 then raise exception 'INVALID_TRANSITION'; end if;
    next_status := case
      when action='report' and person.status='pending' then 'reported'
      when action='confirm' and person.status='reported' then 'paid'
      when action='reset' and person.status in ('reported','paid') then 'pending' end;
    if next_status is null then raise exception 'INVALID_TRANSITION'; end if;
    insert into public.party_payment_events(party_id,account_id,revision,amount_cents,status,actor_id,reason)
      values(p_party_id,account,rev,person.assigned,next_status,actor,action);
    perform public.expire_party_coverages(p_party_id,actor,rev);
  elsif operation='offer' then
    target := array(select value::uuid from jsonb_array_elements_text(p_action->'target') order by value);
    if scope is null or not (case scope
      when 'party' then cardinality(target)=0
      when 'bill' then cardinality(target)=1 and exists(select 1 from public.party_bills where party_id=p_party_id and id=target[1] and deleted_at is null)
      when 'person' then cardinality(target)=1 and exists(select 1 from public.party_participants where party_id=p_party_id and account_id=target[1])
      when 'pair' then cardinality(target)=2 and exists(select 1 from public.party_weight_configurations w
        cross join lateral jsonb_array_elements(w.blocks) b where w.party_id=p_party_id and w.confirmed_at is not null
        and b->>'kind'='pair' and array(select (m->>'accountId')::uuid from jsonb_array_elements(b->'members') m order by m->>'accountId')=target)
      else false end) then raise exception 'INVALID_SCOPE'; end if;
    insert into public.party_coverages(party_id,payer_id,scope,target_id,revision)
      values(p_party_id,actor,scope,target,rev) returning id into result;
    insert into public.party_coverage_lines(party_id,coverage_id,bill_id,beneficiary_id,cents)
      select p_party_id,result,l.bill_id,l.beneficiary_id,l.cents from public.settlement_lines(p_party_id,actor,scope,target) l;
    if not found then raise exception 'INVALID_SCOPE'; end if;
    problem := public.settlement_coverage_conflict(result);
    if problem is not null then raise exception '%',problem; end if;
    perform public.settlement_notice(result,'received',actor,rev);
  elsif operation='decision' then
    result := (p_action->>'coverageId')::uuid;
    select * into c from public.party_coverages where id=result and party_id=p_party_id;
    if not found then raise exception 'INVALID_SCOPE'; end if;
    representative := coalesce((p_action->>'asHost')::boolean,false) and actor=party.owner_id and actor<>c.payer_id;
    beneficiary := exists(select 1 from public.party_coverage_lines where coverage_id=result and beneficiary_id=actor);
    if not coalesce((action='cancel' and actor=c.payer_id) or
      (action in ('accept','reject') and actor<>c.payer_id and (representative or beneficiary)),false)
      then raise exception 'FORBIDDEN'; end if;
    if c.status='expired' then raise exception 'COVERAGE_EXPIRED'; end if;
    if c.status<>'pending' then raise exception 'INVALID_TRANSITION'; end if;
    if action='accept' and public.settlement_coverage_conflict(result) is not null then
      perform public.expire_party_coverages(p_party_id,actor,rev);
    else
      if action='accept' and exists(select 1 from public.party_coverage_decisions
        where coverage_id=result and actor_id=actor and decision='accept') and not representative then
        raise exception 'INVALID_TRANSITION';
      end if;
      insert into public.party_coverage_decisions(party_id,coverage_id,actor_id,decision,capacity)
        values(p_party_id,result,actor,action,case when representative then 'host' when action='cancel' then 'payer' else 'beneficiary' end)
        on conflict(coverage_id,actor_id) do update set decision=excluded.decision, capacity=excluded.capacity,created_at=clock_timestamp();
      if action='accept' then
        perform public.settlement_notice(result,'accepted',actor,rev);
        if representative or not exists(select 1 from public.party_coverage_lines l where l.coverage_id=result and not exists(
          select 1 from public.party_coverage_decisions d where d.coverage_id=result and d.actor_id=l.beneficiary_id and d.decision='accept'))
        then
          next_status := 'confirmed';
          update public.party_coverage_lines set activated_at=clock_timestamp() where coverage_id=result;
        end if;
      else
        next_status := case when action='reject' then 'rejected' else 'cancelled' end;
      end if;
      if next_status is not null then
        update public.party_coverages set status=next_status,resolved_at=clock_timestamp(),revision=rev where id=result;
        perform public.settlement_notice(result,next_status,actor,rev);
        if next_status='confirmed' then perform public.expire_party_coverages(p_party_id,actor,rev); end if;
      end if;
    end if;
  elsif operation='finalize' then
    finished := clock_timestamp();
    perform public.expire_party_coverages(p_party_id,actor,rev,true);
    update public.parties set phase='FINALIZED',finalized_at=finished,final_total_cents=(
      select coalesce(sum(total_cents),0)::text from public.party_bills where party_id=p_party_id and deleted_at is null
    ) where id=p_party_id;
  else
    raise exception 'INVALID_REQUEST';
  end if;
  update public.party_settlement_state set revision=rev,updated_at=clock_timestamp() where party_id=p_party_id;
  if operation='finalize' then
    insert into public.party_final_snapshots(party_id,revision,finalized_at,detail)
      values(p_party_id,rev,finished,public.settlement_detail(p_party_id));
  end if;
  insert into public.party_settlement_requests(party_id,request_id,actor_id,kind,payload_hash,resulting_revision,result_id)
    values(p_party_id,p_request_id,actor,operation,jsonb_build_array(p_action,p_expected_revision)::text,rev,result);
  return jsonb_build_object('requestId',p_request_id,'resultingRevision',rev::text,'resultId',result);
end $$;
revoke all on function public.command_party_settlement(uuid,uuid,bigint,jsonb) from public,anon;
grant execute on function public.command_party_settlement(uuid,uuid,bigint,jsonb) to authenticated;

create function public.list_settlement_notices(p_party_id uuid,p_before jsonb default null) returns jsonb
language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'recipientId',n.recipient_id,'actorId',n.actor_id,
    'kind',n.kind,'coverageId',n.coverage_id,'scope',n.details->>'scope','cents',n.details->>'cents','readAt',n.read_at)
    order by n.created_at desc,n.id desc),'[]')
  from public.party_settlement_notices n where n.party_id=p_party_id and n.recipient_id=auth.uid()
    and (p_before is null or (n.created_at,n.id) < ((p_before->>'createdAt')::timestamptz,(p_before->>'id')::uuid))
$$;
create function public.read_settlement_notice(p_party_id uuid,p_notice_id uuid) returns void
language sql security definer set search_path='' as $$
  update public.party_settlement_notices set read_at=clock_timestamp()
  where id=p_notice_id and party_id=p_party_id and recipient_id=auth.uid()
    and public.is_party_member(p_party_id) and read_at is null
$$;
revoke all on function public.list_settlement_notices(uuid,jsonb),public.read_settlement_notice(uuid,uuid) from public,anon;
grant execute on function public.list_settlement_notices(uuid,jsonb),public.read_settlement_notice(uuid,uuid) to authenticated;


create function public.set_party_payment(p_party_id uuid,p_request_id uuid,p_expected_revision bigint,p_account_id uuid,p_action text)
returns jsonb language sql set search_path='' as $$
  select public.command_party_settlement(p_party_id,p_request_id,p_expected_revision,
    jsonb_build_object('kind','payment','accountId',p_account_id,'action',p_action))
$$;
create function public.offer_party_coverage(p_party_id uuid,p_request_id uuid,p_expected_revision bigint,p_scope text,p_target jsonb)
returns jsonb language sql set search_path='' as $$
  select public.command_party_settlement(p_party_id,p_request_id,p_expected_revision,
    jsonb_build_object('kind','offer','scope',p_scope,'target',
      case jsonb_typeof(p_target) when 'string' then jsonb_build_array(p_target)
        when 'array' then p_target else '[]'::jsonb end))
$$;
create function public.decide_party_coverage(p_party_id uuid,p_request_id uuid,p_expected_revision bigint,p_coverage_id uuid,p_action text,p_capacity text)
returns jsonb language sql set search_path='' as $$
  select public.command_party_settlement(p_party_id,p_request_id,p_expected_revision,
    jsonb_build_object('kind','decision','coverageId',p_coverage_id,'action',p_action,'asHost',p_capacity='host'))
$$;
create function public.finalize_party(p_party_id uuid,p_request_id uuid,p_expected_revision bigint)
returns jsonb language sql set search_path='' as $$
  select public.command_party_settlement(p_party_id,p_request_id,p_expected_revision,'{"kind":"finalize"}')
$$;
revoke all on function public.set_party_payment(uuid,uuid,bigint,uuid,text),public.offer_party_coverage(uuid,uuid,bigint,text,jsonb),
  public.decide_party_coverage(uuid,uuid,bigint,uuid,text,text),public.finalize_party(uuid,uuid,bigint) from public,anon;
grant execute on function public.set_party_payment(uuid,uuid,bigint,uuid,text),public.offer_party_coverage(uuid,uuid,bigint,text,jsonb),
  public.decide_party_coverage(uuid,uuid,bigint,uuid,text,text),public.finalize_party(uuid,uuid,bigint) to authenticated;

alter function public.mutate_party_bill(uuid,uuid,bigint,text,uuid,jsonb) rename to mutate_party_bill_before_settlement;
revoke all on function public.mutate_party_bill_before_settlement(uuid,uuid,bigint,text,uuid,jsonb) from public,anon,authenticated;

create function public.reconcile_settlement_bill(p_party_id uuid,p_before jsonb,p_actor uuid) returns jsonb
language plpgsql set search_path='' as $$
declare
  rev bigint;
  coverage uuid;
  affected jsonb := '[]';
  transfers jsonb := '[]';
  resets jsonb := '[]';
  expired jsonb;
  row record;
begin
  select revision into rev from public.party_settlement_state where party_id=p_party_id;
  with changed as (
      update public.party_coverage_lines l set invalidated_at=clock_timestamp()
      where l.party_id=p_party_id and l.activated_at is not null and l.invalidated_at is null
        and not exists(select 1 from public.party_bill_allocations a join public.party_bills b on b.id=a.bill_id
          where a.bill_id=l.bill_id and a.account_id=l.beneficiary_id and a.amount_cents=l.cents and b.deleted_at is null)
      returning coverage_id, beneficiary_id, cents
    )
    select coalesce(jsonb_agg(distinct ch.coverage_id),'[]'),
      coalesce(jsonb_agg(jsonb_build_object('payerId',c.payer_id,'beneficiaryId',ch.beneficiary_id,'cents',ch.cents::text)),'[]')
      into affected,transfers from changed ch join public.party_coverages c on c.id=ch.coverage_id;
  for coverage in select value::uuid from jsonb_array_elements_text(affected)
  loop
    perform public.settlement_notice(coverage,'adjusted',p_actor,rev);
  end loop;
  for row in select r.*, prior.value as old from public.settlement_rows(p_party_id) r
    join jsonb_array_elements(p_before) prior on prior.value->>'accountId'=r.account_id::text
    where r.assigned<>(prior.value->>'assignedCents')::numeric and r.account_id<>p_actor
  loop
    if row.old->>'paymentStatus'<>'pending' then
      resets := resets || jsonb_build_object('accountId',row.account_id,'before',row.old->>'assignedCents','after',row.assigned::text);
    end if;
    insert into public.party_payment_events(party_id,account_id,revision,amount_cents,status,actor_id,reason)
      values(p_party_id,row.account_id,rev,row.assigned,'pending',p_actor,'bill_changed');
  end loop;
  perform public.expire_party_coverages(p_party_id,p_actor,rev);
  select coalesce(jsonb_agg(id order by id),'[]') into expired from public.party_coverages
    where party_id=p_party_id and revision=rev and status='expired';
  return jsonb_build_object('invalidatedCoverages',affected,'affectedTransfers',transfers,'resetPayments',resets,'expiredOffers',expired);
end $$;
revoke all on function public.reconcile_settlement_bill(uuid,jsonb,uuid) from public,anon,authenticated;

create function public.mutate_party_bill(p_party_id uuid,p_request_id uuid,p_expected_bills_revision bigint,p_kind text,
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
  if actor is null then raise exception 'UNAUTHENTICATED'; end if;
  select * into party from public.parties where id=p_party_id for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  if actor<>party.owner_id then raise exception 'FORBIDDEN'; end if;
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
create function public.mutate_party_bill(p_party_id uuid,p_request_id uuid,p_expected_bills_revision bigint,p_kind text,
  p_bill_id uuid,p_draft jsonb)
returns jsonb language sql set search_path='' as $$
  select public.mutate_party_bill(p_party_id,p_request_id,p_expected_bills_revision,p_kind,p_bill_id,p_draft,null)
$$;
create function public.preview_party_bill_impact(p_party_id uuid,p_expected_bills_revision bigint,p_expected_revision bigint,
  p_kind text,p_bill_id uuid,p_draft jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare impact text; actual bigint; party public.parties;
begin
  select * into party from public.parties where id=p_party_id for update;
  if not found or auth.uid() is distinct from party.owner_id then raise exception 'FORBIDDEN'; end if;
  select revision into actual from public.party_settlement_state where party_id=p_party_id;
  if actual is distinct from p_expected_revision then raise exception 'VERSION_CONFLICT'; end if;
  begin
    perform public.mutate_party_bill(p_party_id,gen_random_uuid(),p_expected_bills_revision,p_kind,p_bill_id,p_draft,null);
    raise exception using errcode='PT001',message='NO_IMPACT';
  exception when sqlstate 'PT001' then
    return jsonb_build_object('invalidatedCoverages','[]'::jsonb,'resetPayments','[]'::jsonb,'expiredOffers','[]'::jsonb);
  when raise_exception then
    if sqlerrm<>'IMPACT_REQUIRED' then raise; end if;
    get stacked diagnostics impact=pg_exception_detail;
    return impact::jsonb;
  end;
end $$;
revoke all on function public.mutate_party_bill(uuid,uuid,bigint,text,uuid,jsonb,text),
  public.mutate_party_bill(uuid,uuid,bigint,text,uuid,jsonb),
  public.preview_party_bill_impact(uuid,bigint,bigint,text,uuid,jsonb) from public,anon;
grant execute on function public.mutate_party_bill(uuid,uuid,bigint,text,uuid,jsonb,text),
  public.mutate_party_bill(uuid,uuid,bigint,text,uuid,jsonb),
  public.preview_party_bill_impact(uuid,bigint,bigint,text,uuid,jsonb) to authenticated;
create or replace function public.close_party(p_party_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare party public.parties; blocks jsonb;
begin
  if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
  select * into party from public.parties where id=p_party_id for update;
  if not found then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
  if party.owner_id<>auth.uid() then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if party.phase='FINALIZED' then raise exception 'PARTY_FINALIZED'; end if;
  if party.phase='LOBBY_OPEN' then
    select jsonb_agg(jsonb_build_object('kind','single','accountId',account_id,'weight',1) order by joined_at,account_id)
      into blocks from public.party_participants where party_id=p_party_id;
    perform public.validate_party_weight_blocks(p_party_id,blocks);
    insert into public.party_weight_configurations(party_id,blocks) values(p_party_id,blocks);
    update public.parties set phase='WEIGHT_CONFIGURATION' where id=p_party_id;
  end if;
end $$;

notify pgrst, 'reload schema';
commit;

