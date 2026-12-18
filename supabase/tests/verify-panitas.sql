-- Run this whole file in Supabase SQL Editor as postgres.
-- Creates isolated test fixtures, rolls them back, then returns PASS rows.
-- No pgTAP/client installation or credentials are needed.
-- Does not test concurrent connections or end-to-end Realtime delivery.
do $panitas_validation$
declare
  v_owner uuid := gen_random_uuid();
  v_guest uuid := gen_random_uuid();
  v_external uuid := gen_random_uuid();
  v_party uuid;
  v_code text;
  v_request uuid := gen_random_uuid();
  v_snapshot jsonb;
  v_retry jsonb;
  v_blocks jsonb;
  v_hidden text;
  v_rejected boolean;
  v_checks text[] := array[]::text[];
begin
  -- The deliberate, caught PZ001 exception rolls back ALL fixture mutations.
  -- PL/pgSQL local variables retain the checks collected before that rollback.
  begin
    insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,
      raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
    values
      (v_owner,'authenticated','authenticated',v_owner::text || '@panitas-tests.invalid','',now(),'{}',
        '{"display_name":"Host de prueba","full_name":"Nombre secundario"}',now(),now()),
      (v_guest,'authenticated','authenticated',v_guest::text || '@panitas-tests.invalid','',now(),'{}',
        '{"full_name":"Invitado de prueba"}',now(),now()),
      (v_external,'authenticated','authenticated',v_external::text || '@panitas-tests.invalid','',now(),'{}',
        '{"display_name":"Cuenta externa"}',now(),now());

    if (select p.display_name from public.profiles p where p.id=v_owner) is distinct from 'Host de prueba'
      or (select p.display_name from public.profiles p where p.id=v_guest) is distinct from 'Invitado de prueba' then
      raise exception 'FAIL: profile names were not synchronized from Auth metadata';
    end if;
    v_checks := array_append(v_checks,'Perfiles de Auth y nombres de proveedor');

    perform set_config('request.jwt.claim.sub',v_owner::text,true);
    set local role authenticated;
    v_party := public.create_party('Validacion SQL temporal','USD',now(),null);
    select p.room_code into v_code from public.parties p where p.id=v_party;
    if v_party is null or v_code is null or (select count(*) from public.party_participants pp where pp.party_id=v_party)<>1 then
      raise exception 'FAIL: create_party did not include the owner';
    end if;
    v_checks := array_append(v_checks,'Crear Salida con anfitrion incluido');

    v_rejected := false;
    begin
      perform public.get_party_weights(v_party);
    exception when sqlstate '22023' then
      if sqlerrm<>'WRONG_PHASE' then raise; end if;
      v_rejected := true;
    end;
    if not v_rejected then raise exception 'FAIL: weights loaded before closing entry'; end if;
    v_checks := array_append(v_checks,'Pesos bloqueados mientras el lobby esta abierto');

    perform set_config('request.jwt.claim.sub',v_guest::text,true);
    perform public.join_party(v_code);
    perform public.join_party(v_code);
    if (select count(*) from public.party_participants pp where pp.party_id=v_party)<>2 then
      raise exception 'FAIL: joining twice duplicated or lost a participant';
    end if;
    v_checks := array_append(v_checks,'Ingreso idempotente y participantes visibles al invitado');

    v_rejected := false;
    begin
      perform public.close_party(v_party);
    exception when insufficient_privilege then
      if sqlerrm<>'FORBIDDEN' then raise; end if;
      v_rejected := true;
    end;
    if not v_rejected then raise exception 'FAIL: guest closed entry'; end if;
    v_checks := array_append(v_checks,'Invitado no puede cerrar ingreso');

    perform set_config('request.jwt.claim.sub',v_owner::text,true);
    perform public.close_party(v_party);
    perform public.close_party(v_party);
    v_snapshot := public.get_party_weights(v_party);
    if v_snapshot is null or v_snapshot->>'phase' is distinct from 'WEIGHT_CONFIGURATION'
      or (v_snapshot->'configuration'->>'revision')::bigint is distinct from 0::bigint
      or jsonb_array_length(v_snapshot->'configuration'->'blocks') is distinct from 2
      or v_snapshot->'configuration'->'confirmedAt' is distinct from 'null'::jsonb then
      raise exception 'FAIL: close did not initialize an unconfirmed, complete configuration';
    end if;
    if exists(select 1 from jsonb_array_elements(v_snapshot->'configuration'->'blocks') b
      where b->>'kind'<>'single' or (b->>'weight')::numeric<>1) then
      raise exception 'FAIL: initial weights are not equal singles';
    end if;
    v_checks := array_append(v_checks,'Cierre idempotente y configuracion inicial completa a 1x');

    v_rejected := false;
    begin
      update public.party_weight_configurations c set revision=8 where c.party_id=v_party;
    exception when insufficient_privilege then v_rejected := true;
    end;
    if not v_rejected then raise exception 'FAIL: direct update was permitted'; end if;
    v_checks := array_append(v_checks,'Escritura directa de pesos denegada');

    v_rejected := false;
    begin
      select c.last_payload_hash into v_hidden from public.party_weight_configurations c where c.party_id=v_party;
    exception when insufficient_privilege then v_rejected := true;
    end;
    if not v_rejected then raise exception 'FAIL: private request hash is publicly selectable'; end if;
    v_checks := array_append(v_checks,'Hash interno protegido por permisos de columna');

    v_rejected := false;
    begin
      perform public.confirm_party_weights(v_party,0,v_request,'[]'::jsonb);
    exception when sqlstate '22023' then
      if sqlerrm<>'INVALID_CONFIGURATION' then raise; end if;
      v_rejected := true;
    end;
    if not v_rejected then raise exception 'FAIL: empty configuration was accepted'; end if;
    v_checks := array_append(v_checks,'Configuracion vacia rechazada');

    v_blocks := jsonb_build_array(jsonb_build_object('kind','single','accountId',v_owner,'weight',0.5),
      jsonb_build_object('kind','single','accountId',v_guest,'weight',1));
    v_rejected := false;
    begin
      perform public.confirm_party_weights(v_party,0,v_request,v_blocks);
    exception when sqlstate '22023' then
      if sqlerrm<>'INVALID_CONFIGURATION' then raise; end if;
      v_rejected := true;
    end;
    if not v_rejected then raise exception 'FAIL: fractional editable weight was accepted'; end if;
    v_checks := array_append(v_checks,'Pesos editables fraccionarios rechazados');

    v_blocks := jsonb_build_array(jsonb_build_object('kind','pair','weight',1,'members',jsonb_build_array(
      jsonb_build_object('accountId',v_owner,'previousWeight',2),
      jsonb_build_object('accountId',v_owner,'previousWeight',3))));
    v_rejected := false;
    begin
      perform public.confirm_party_weights(v_party,0,v_request,v_blocks);
    exception when sqlstate '22023' then
      if sqlerrm<>'INVALID_CONFIGURATION' then raise; end if;
      v_rejected := true;
    end;
    if not v_rejected then raise exception 'FAIL: duplicated participant was accepted'; end if;
    v_checks := array_append(v_checks,'Participantes duplicados rechazados');

    v_blocks := jsonb_build_array(jsonb_build_object('kind','pair','weight',1,'members',jsonb_build_array(
      jsonb_build_object('accountId',v_owner,'previousWeight',2),
      jsonb_build_object('accountId',v_guest,'previousWeight',3))));
    v_snapshot := public.confirm_party_weights(v_party,0,v_request,v_blocks);
    if (v_snapshot->'configuration'->>'revision')::bigint is distinct from 1::bigint
      or v_snapshot->'configuration'->'blocks' is distinct from v_blocks
      or v_snapshot->'configuration'->>'confirmedBy' is distinct from v_owner::text
      or nullif(v_snapshot->'configuration'->>'confirmedAt','') is null then
      raise exception 'FAIL: confirmed pair or metadata differs from the requested configuration';
    end if;
    v_checks := array_append(v_checks,'Confirmacion atomica de par y antecedentes individuales');

    v_retry := public.confirm_party_weights(v_party,0,v_request,v_blocks);
    if v_retry is distinct from v_snapshot then raise exception 'FAIL: retry changed the confirmed snapshot'; end if;
    v_checks := array_append(v_checks,'Reintento identico no duplica la revision');

    v_rejected := false;
    begin
      perform public.confirm_party_weights(v_party,0,gen_random_uuid(),v_blocks);
    exception when serialization_failure then
      if sqlerrm<>'VERSION_CONFLICT' then raise; end if;
      v_rejected := true;
    end;
    if not v_rejected then raise exception 'FAIL: stale revision overwrote configuration'; end if;
    v_checks := array_append(v_checks,'Revision obsoleta produce conflicto');

    v_rejected := false;
    begin
      perform public.confirm_party_weights(v_party,0,v_request,jsonb_set(v_blocks,'{0,weight}','2'));
    exception when sqlstate '22023' then
      if sqlerrm<>'INVALID_REQUEST' then raise; end if;
      v_rejected := true;
    end;
    if not v_rejected then raise exception 'FAIL: request id was reused with different data'; end if;
    v_checks := array_append(v_checks,'Identificador de peticion no reutilizable con otro contenido');

    perform set_config('request.jwt.claim.sub',v_guest::text,true);
    if public.get_party_weights(v_party) is distinct from v_snapshot then raise exception 'FAIL: member cannot recover the confirmed snapshot'; end if;
    v_checks := array_append(v_checks,'Invitado recupera el reparto confirmado');

    v_rejected := false;
    begin
      perform public.confirm_party_weights(v_party,1,gen_random_uuid(),v_blocks);
    exception when insufficient_privilege then
      if sqlerrm<>'FORBIDDEN' then raise; end if;
      v_rejected := true;
    end;
    if not v_rejected then raise exception 'FAIL: guest confirmed a configuration'; end if;
    v_checks := array_append(v_checks,'Solo el anfitrion puede confirmar');

    perform set_config('request.jwt.claim.sub',v_external::text,true);
    v_rejected := false;
    begin
      perform public.join_party(v_code);
    exception when sqlstate '22023' then
      if sqlerrm<>'ROOM_CLOSED' then raise; end if;
      v_rejected := true;
    end;
    if not v_rejected then raise exception 'FAIL: new participant entered a closed lobby'; end if;
    v_checks := array_append(v_checks,'Ingreso nuevo rechazado despues del cierre');

    if (select count(c.party_id) from public.party_weight_configurations c where c.party_id=v_party)<>0
      or (select count(p.id) from public.parties p where p.id=v_party)<>0 then
      raise exception 'FAIL: non-member can read protected rows';
    end if;
    v_checks := array_append(v_checks,'RLS oculta Salida y pesos a una cuenta externa');

    v_rejected := false;
    begin
      perform public.get_party_weights(v_party);
    exception when insufficient_privilege then
      if sqlerrm<>'FORBIDDEN' then raise; end if;
      v_rejected := true;
    end;
    if not v_rejected then raise exception 'FAIL: external account loaded the weights RPC'; end if;
    v_checks := array_append(v_checks,'RPC de lectura rechaza una cuenta externa');

    set local role anon;
    v_rejected := false;
    begin
      perform public.get_party_weights(v_party);
    exception when insufficient_privilege then v_rejected := true;
    end;
    if not v_rejected then raise exception 'FAIL: anonymous execution of weights RPC was granted'; end if;
    v_checks := array_append(v_checks,'RPC de pesos no ejecutable por anon');

    reset role;
    raise exception using errcode='PZ001', message='PANITAS_TEST_FIXTURES_ROLLBACK';
  exception when sqlstate 'PZ001' then
    if sqlerrm<>'PANITAS_TEST_FIXTURES_ROLLBACK' then raise; end if;
  end;

  if exists(select 1 from auth.users u where u.id in (v_owner,v_guest,v_external))
    or exists(select 1 from public.profiles p where p.id in (v_owner,v_guest,v_external))
    or exists(select 1 from public.parties p where p.id=v_party)
    or exists(select 1 from public.party_weight_configurations c where c.party_id=v_party) then
    raise exception 'FAIL: test fixtures were not fully rolled back';
  end if;
  v_checks := array_append(v_checks,'Cuentas y Salida temporales revertidas completamente');
  perform set_config('panitas.validation_results',array_to_json(v_checks)::text,false);
end;
$panitas_validation$;

select t.ordinality as prueba, t.value as comprobacion, 'PASS'::text as resultado
from jsonb_array_elements_text(current_setting('panitas.validation_results')::jsonb)
with ordinality as t(value,ordinality)
order by t.ordinality;

