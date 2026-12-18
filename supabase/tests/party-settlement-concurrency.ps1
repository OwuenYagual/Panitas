# Run only against a disposable database migrated through 017. Uses the normal psql connection settings.
[CmdletBinding()]
param([string]$Psql = 'psql')
$ErrorActionPreference = 'Stop'
$party = [guid]::NewGuid()
$hostId = [guid]::NewGuid()
$guest = [guid]::NewGuid()
$payer = [guid]::NewGuid()
$room = Get-Random -Minimum 100000 -Maximum 1000000

function Invoke-SettlementSql([string]$Statement) {
  $output = $Statement | & $Psql -X -qAt -v ON_ERROR_STOP=1 -f -
  if ($LASTEXITCODE) { throw "SQL failed with exit code $LASTEXITCODE" }
  return ($output -join "`n").Trim()
}

function Invoke-SettlementRace([string[]]$Statements, [string]$ExpectedConflict) {
  $running = @()
  try {
    foreach ($statement in $Statements) {
      $running += Start-Job -ArgumentList $Psql,$statement -ScriptBlock {
        param($Executable,$Sql)
        $ErrorActionPreference='Continue'
        $result = $Sql | & $Executable -X -qAt -v ON_ERROR_STOP=1 -f - 2>&1
        [pscustomobject]@{ Code=$LASTEXITCODE; Output=($result -join "`n") }
      }
    }
    $results = @($running | Wait-Job -Timeout 30 | Receive-Job)
    if ($results.Count -ne 2 -or @($results | Where-Object Code -eq 0).Count -ne 1 -or
      @($results | Where-Object { $_.Code -ne 0 -and $_.Output -match $ExpectedConflict }).Count -ne 1) {
      throw ($results | ConvertTo-Json -Compress)
    }
  } finally {
    foreach ($job in $running) {
      if ($job.State -eq 'Running') { Stop-Job -Job $job }
      Remove-Job -Job $job -Force
    }
  }
}
try {
  Invoke-SettlementSql @"
begin;
insert into auth.users(id,email,raw_user_meta_data) values
('$hostId','$hostId@example.test','{"display_name":"Host"}'),
('$guest','$guest@example.test','{"display_name":"Guest"}'),
('$payer','$payer@example.test','{"display_name":"Payer"}');
insert into public.parties(id,owner_id,name,currency_code,starts_at,room_code)
values('$party','$hostId','Settlement concurrency','USD',now(),'$room');
insert into public.party_participants(party_id,account_id) values
('$party','$hostId'),('$party','$guest'),('$party','$payer');
select set_config('request.jwt.claim.sub','$hostId',true);
select public.close_party('$party');
select public.confirm_party_weights('$party',0,gen_random_uuid(),
  (select blocks from public.party_weight_configurations where party_id='$party'));
select public.mutate_party_bill('$party',gen_random_uuid(),0,'create',null,
  '{"title":"Taxi","category":"other","baseCents":300,"charge":{"kind":"none"}}');
commit;
"@ | Out-Null
  $revision = Invoke-SettlementSql "select revision from public.party_settlement_state where party_id='$party';"
  $offer1 = Invoke-SettlementSql "select set_config('request.jwt.claim.sub','$hostId',false); select public.offer_party_coverage('$party',gen_random_uuid(),$revision,'person',to_jsonb('$guest'::uuid))->>'resultId';"
  $revision = Invoke-SettlementSql "select revision from public.party_settlement_state where party_id='$party';"
  $offer2 = Invoke-SettlementSql "select set_config('request.jwt.claim.sub','$payer',false); select public.offer_party_coverage('$party',gen_random_uuid(),$revision,'person',to_jsonb('$guest'::uuid))->>'resultId';"
  $revision = Invoke-SettlementSql "select revision from public.party_settlement_state where party_id='$party';"
  $prefix = "begin; set local role authenticated; select set_config('request.jwt.claim.sub','$guest',true);"
  $accepts = @($offer1,$offer2) | ForEach-Object {
    $offer = ($_ -split "`n")[-1]
    "$prefix select public.decide_party_coverage('$party',gen_random_uuid(),$revision,'$offer','accept','beneficiary'); select pg_sleep(0.5); commit;"
  }
  Invoke-SettlementRace $accepts 'VERSION_CONFLICT'
  $valid = Invoke-SettlementSql "select count(*)=1 and sum(cents)=100 from public.party_coverage_lines where party_id='$party' and activated_at is not null and invalidated_at is null;"
  if ($valid -ne 't') { throw 'Expected exactly one active transfer.' }

  $revision = Invoke-SettlementSql "select revision from public.party_settlement_state where party_id='$party';"
  $bill = Invoke-SettlementSql "select id from public.party_bills where party_id='$party';"
  $ownerPrefix = "begin; set local role authenticated; select set_config('request.jwt.claim.sub','$hostId',true);"
  $rename = '{"title":"Taxi confirmado","category":"other","baseCents":300,"charge":{"kind":"none"}}'
  Invoke-SettlementRace @(
    "$ownerPrefix select public.finalize_party('$party',gen_random_uuid(),$revision); select pg_sleep(0.5); commit;",
    "$ownerPrefix select public.mutate_party_bill('$party',gen_random_uuid(),1,'update','$bill','$rename'); select pg_sleep(0.5); commit;"
  ) 'PARTY_FINALIZED|VERSION_CONFLICT'
  Write-Output 'PASS: una transferencia en la carrera de ofertas y una sola escritura en la carrera de cierre.'
} finally {
  Invoke-SettlementSql @"
begin;
delete from public.party_settlement_notices where party_id='$party';
delete from public.party_settlement_requests where party_id='$party';
delete from public.party_final_snapshots where party_id='$party';
delete from public.party_coverage_decisions where party_id='$party';
delete from public.party_coverage_lines where party_id='$party';
delete from public.party_coverages where party_id='$party';
delete from public.party_payment_events where party_id='$party';
delete from public.parties where id='$party' and owner_id='$hostId' and name='Settlement concurrency';
delete from auth.users where id in ('$hostId','$guest','$payer');
commit;
"@ | Out-Null
}
