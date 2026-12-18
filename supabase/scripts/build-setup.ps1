# Compose the reviewed migrations into one atomic SQL Editor setup file.
[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
$supabaseRoot=Split-Path $PSScriptRoot -Parent
$target=Join-Path $supabaseRoot 'setup-panitas.sql'
$migrations=@(Get-ChildItem -LiteralPath (Join-Path $supabaseRoot 'migrations') -Filter '*.sql' -File | Sort-Object Name)
if($migrations.Count -ne 18){throw 'Expected reviewed migrations 001-018; review the composer before adding more.'}
$parts=[System.Collections.Generic.List[string]]::new()
$parts.Add((Get-Content -LiteralPath (Join-Path $PSScriptRoot 'setup-preflight.sql') -Raw -Encoding UTF8))
foreach($file in $migrations){
 $body=Get-Content -LiteralPath $file.FullName -Raw -Encoding UTF8
 # Remove only top-level transaction boundary lines, not PL/pgSQL BEGIN blocks.
 $body=[regex]::Replace($body,'(?im)^[ \t]*(?:begin|commit);[ \t]*\r?$','').Trim()
 $parts.Add("-- Source: $($file.Name)`n$body")
}
$parts.Add("notify pgrst, 'reload schema';`ncommit;`n-- Verification (expected: existe = true on every row).")
$parts.Add((Get-Content -LiteralPath (Join-Path $supabaseRoot 'tests/check-schema.sql') -Raw -Encoding UTF8))
[System.IO.File]::WriteAllText($target,($parts -join "`n`n"),[System.Text.UTF8Encoding]::new($false))
[pscustomobject]@{File=$target;Migrations=$migrations.Count;Bytes=(Get-Item -LiteralPath $target).Length}

