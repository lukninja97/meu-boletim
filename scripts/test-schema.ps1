# Sobe um cluster Postgres temporário (sem serviço, sem admin), aplica o baseline
# consolidado e roda os testes de RLS. Serve para validar migrações antes de
# encostar no projeto Supabase real.
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File scripts\test-schema.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\test-schema.ps1 -Port 55433

param(
  [string]$PgBin = "C:\Program Files\PostgreSQL\16\bin",
  [int]$Port = 55432
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$data = Join-Path $env:TEMP ("meu-boletim-pgtest-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
$log = Join-Path $data "server.log"
$ctlOut = Join-Path $data "pg_ctl.out"
$initOut = "$data-initdb.out"
$db = "boletim_test"

function Invoke-Psql([string]$file) {
  & (Join-Path $PgBin "psql.exe") -h 127.0.0.1 -p $Port -U postgres -d $db -v ON_ERROR_STOP=1 -q -f $file
  if ($LASTEXITCODE -ne 0) { throw "psql falhou em $file (exit $LASTEXITCODE)" }
}

# pg_ctl inicia um processo em background que herda os handles; se a saída for
# canalizada para um pipe do PowerShell, o pipe nunca fecha. Redirecionar para
# arquivo via cmd.exe evita o travamento.
function Invoke-PgCtl([string]$arguments) {
  $out = Join-Path $env:TEMP ("pgctl-" + [guid]::NewGuid().ToString("N") + ".out")
  cmd /c "`"$(Join-Path $PgBin 'pg_ctl.exe')`" $arguments > `"$out`" 2>&1"
  $code = $LASTEXITCODE
  $detail = if (Test-Path $out) { Get-Content $out -Raw } else { "" }
  Remove-Item -Force $out -ErrorAction SilentlyContinue
  if ($code -ne 0) { throw "pg_ctl $arguments falhou (exit $code)`n$detail" }
}

if (-not (Test-Path (Join-Path $PgBin "initdb.exe"))) {
  throw "initdb.exe não encontrado em '$PgBin'. Ajuste o parâmetro -PgBin."
}

Write-Host "Cluster temporário: $data (porta $Port)"
Remove-Item -Recurse -Force $data -ErrorAction SilentlyContinue
& (Join-Path $PgBin "initdb.exe") -D $data -U postgres --auth=trust --encoding=UTF8 --locale=C > $initOut 2>&1
if ($LASTEXITCODE -ne 0) { throw "initdb falhou: $(Get-Content $initOut -Raw)" }
Remove-Item -Force $initOut -ErrorAction SilentlyContinue

Invoke-PgCtl "-D `"$data`" -o `"-p $Port -h 127.0.0.1`" -l `"$log`" -w -t 60 start"

try {
  & (Join-Path $PgBin "createdb.exe") -h 127.0.0.1 -p $Port -U postgres $db
  if ($LASTEXITCODE -ne 0) { throw "createdb falhou" }

  Write-Host "1/3 stubs do Supabase..."
  Invoke-Psql (Join-Path $root "supabase\tests\bootstrap.sql")

  Write-Host "2/3 aplicando baseline..."
  Get-ChildItem (Join-Path $root "supabase\migrations\*.sql") | Sort-Object Name | ForEach-Object {
    Write-Host "    $($_.Name)"
    Invoke-Psql $_.FullName
  }

  Write-Host "3/3 testes de RLS..."
  Invoke-Psql (Join-Path $root "supabase\tests\rls.sql")

  Write-Host ""
  Write-Host "Schema e RLS validados com sucesso." -ForegroundColor Green
}
finally {
  Invoke-PgCtl "-D `"$data`" -w -t 30 -m immediate stop"
  Remove-Item -Recurse -Force $data -ErrorAction SilentlyContinue
}
