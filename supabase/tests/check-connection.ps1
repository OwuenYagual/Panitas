# Reads public browser configuration without printing keys. Does not modify Supabase.
[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
$projectRoot=Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$configPath=Join-Path $projectRoot 'public/runtime-config.js'
$configText=Get-Content -LiteralPath $configPath -Raw -Encoding UTF8
$urlMatch=[regex]::Match($configText,'supabaseUrl:\s*([''"])(.*?)\1')
$keyMatch=[regex]::Match($configText,'supabaseAnonKey:\s*([''"])(.*?)\1')
if(-not $urlMatch.Success -or -not $keyMatch.Success -or -not $urlMatch.Groups[2].Value -or -not $keyMatch.Groups[2].Value){throw 'Configure supabaseUrl and supabaseAnonKey in public/runtime-config.js.'}
$projectUrl=$urlMatch.Groups[2].Value.TrimEnd('/')
$headers=@{apikey=$keyMatch.Groups[2].Value}
$publishableKey=$keyMatch.Groups[2].Value.StartsWith('sb_publishable_')
$checks=@()
foreach($path in @('/auth/v1/health','/rest/v1/')){
 try{
  $response=Invoke-WebRequest -UseBasicParsing -Uri ($projectUrl+$path) -Headers $headers -TimeoutSec 15
  $checks += [pscustomobject]@{endpoint=$path;status=[int]$response.StatusCode;reachable=$true}
 }catch{
  $status=if($_.Exception.Response){[int]$_.Exception.Response.StatusCode}else{0}
  $checks += [pscustomobject]@{endpoint=$path;status=$status;reachable=($status -gt 0);expectedPublicKeyRejection=($publishableKey -and $path -eq '/rest/v1/' -and $status -eq 401)}
 }
}
[pscustomobject]@{
 checks=$checks
 databaseConnectionConfigured=[bool]$env:PANITAS_TEST_DB_URL
 psqlAvailable=[bool](Get-Command psql -ErrorAction SilentlyContinue)
 pgProveAvailable=[bool](Get-Command pg_prove -ErrorAction SilentlyContinue)
 note='Read-only connectivity check. The OpenAPI root /rest/v1/ requires a secret key; 401 with a publishable key is expected and does not mean the client key is invalid. Never put a secret key in browser config. Authenticated RPCs, RLS and migrations are not verified.'
}|ConvertTo-Json -Depth 4

