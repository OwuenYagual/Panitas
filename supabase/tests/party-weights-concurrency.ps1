# Run only against a disposable Supabase development database with migrations 001-010.
[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
if (-not $env:PANITAS_TEST_DB_URL) { throw 'Set PANITAS_TEST_DB_URL to a disposable Supabase database.' }
if (-not (Get-Command psql -ErrorAction SilentlyContinue)) { throw 'psql is required.' }
$runId=[guid]::NewGuid().ToString()
$ownerId=[guid]::NewGuid().ToString();$guestId=[guid]::NewGuid().ToString()
$weightsPartyId=[guid]::NewGuid().ToString();$racePartyId=[guid]::NewGuid().ToString()
$requestA=[guid]::NewGuid().ToString();$requestB=[guid]::NewGuid().ToString()
$codeA=Get-Random -Minimum 100000 -Maximum 550000;$codeB=Get-Random -Minimum 550000 -Maximum 1000000
$jobs=@()
function Query([string]$sql) {
 $result=& psql -X -q -A -t -v ON_ERROR_STOP=1 -d $env:PANITAS_TEST_DB_URL -c $sql 2>&1
 if($LASTEXITCODE -ne 0){throw "Database assertion failed: $($result -join ' ')"}
 return ($result -join "`n").Trim()
}
function Start-SqlJob([string]$sql) {
 Start-Job -ArgumentList $sql -ScriptBlock {
  param($statement)
  $ErrorActionPreference='Continue'
  $result=& psql -X -q -A -t -v ON_ERROR_STOP=1 -d $env:PANITAS_TEST_DB_URL -c $statement 2>&1
  [pscustomobject]@{Code=$LASTEXITCODE;Output=($result -join "`n")}
 }
}
try {
 Query @"
begin;
insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('$ownerId','authenticated','authenticated','weights-$runId-owner@example.test','',now(),'{}','{"display_name":"Host"}',now(),now()),
('$guestId','authenticated','authenticated','weights-$runId-guest@example.test','',now(),'{}','{"display_name":"Guest"}',now(),now());
insert into public.parties(id,owner_id,name,currency_code,starts_at,room_code) values
('$weightsPartyId','$ownerId','weights-harness-$runId','USD',now(),'$codeA'),
('$racePartyId','$ownerId','weights-harness-$runId','USD',now(),'$codeB');
insert into public.party_participants(party_id,account_id) values('$weightsPartyId','$ownerId'),('$racePartyId','$ownerId');
select set_config('request.jwt.claim.sub','$ownerId',true);
select public.close_party('$weightsPartyId');
commit;
"@ | Out-Null
 $blocks="[{`"kind`":`"single`",`"accountId`":`"$ownerId`",`"weight`":1}]"
 foreach($request in @($requestA,$requestB)) {
  $jobs+=Start-SqlJob "begin;set local role authenticated;select set_config('request.jwt.claim.sub','$ownerId',true);select public.confirm_party_weights('$weightsPartyId',0,'$request','$blocks');select pg_sleep(0.4);commit;"
 }
 $results=@($jobs | Wait-Job -Timeout 30 | Receive-Job)
 if($results.Count -ne 2 -or @($results | Where-Object Code -eq 0).Count -ne 1 -or @($results | Where-Object { $_.Output -match 'VERSION_CONFLICT' }).Count -ne 1){throw 'Expected exactly one commit and one VERSION_CONFLICT.'}
 $jobs | Remove-Job;$jobs=@()
 $revision=Query "select revision from public.party_weight_configurations where party_id='$weightsPartyId';"
 if($revision -ne '1'){throw 'Unexpected final revision.'}
 $winner=Query "select last_request_id from public.party_weight_configurations where party_id='$weightsPartyId';"
 Query "begin;set local role authenticated;select set_config('request.jwt.claim.sub','$ownerId',true);select public.confirm_party_weights('$weightsPartyId',0,'$winner','$blocks');commit;" | Out-Null
 if((Query "select revision from public.party_weight_configurations where party_id='$weightsPartyId';") -ne '1'){throw 'Retry incremented revision.'}
 $jobs+=Start-SqlJob "begin;set local role authenticated;select set_config('request.jwt.claim.sub','$guestId',true);select public.join_party('$codeB');select pg_sleep(0.4);commit;"
 $jobs+=Start-SqlJob "begin;set local role authenticated;select set_config('request.jwt.claim.sub','$ownerId',true);select public.close_party('$racePartyId');commit;"
 $raceResults=@($jobs | Wait-Job -Timeout 30 | Receive-Job)
 if($raceResults.Count -ne 2 -or @($raceResults | Where-Object { $_.Code -ne 0 -and $_.Output -notmatch 'ROOM_CLOSED' }).Count){throw 'Unexpected join/close failure.'}
 $valid=Query "select (p.phase='WEIGHT_CONFIGURATION' and c.revision=0 and jsonb_array_length(c.blocks)=(select count(*) from public.party_participants where party_id=p.id)) from public.parties p join public.party_weight_configurations c on c.party_id=p.id where p.id='$racePartyId';"
 if($valid -ne 't'){throw 'Closure did not preserve the exact accepted roster.'}
 Write-Output 'PASS: concurrent confirm, idempotent retry and join/close race.'
} finally {
 foreach($job in $jobs){if($job.State -eq 'Running'){Stop-Job -Job $job};Remove-Job -Job $job -Force}
 # Delete only this run's UUIDs, verified owner/name and email suffixes.
 Query @"
begin;
delete from public.parties where id in ('$weightsPartyId','$racePartyId') and owner_id='$ownerId' and name='weights-harness-$runId';
delete from public.party_participants where account_id in ('$ownerId','$guestId') and party_id in ('$weightsPartyId','$racePartyId');
delete from auth.users where id in ('$ownerId','$guestId') and email in ('weights-$runId-owner@example.test','weights-$runId-guest@example.test');
commit;
"@ | Out-Null
}
