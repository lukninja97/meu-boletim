# Copia os dados de um projeto Supabase (origem, ex.: Lovable Cloud) para outro
# (destino), preservando usuários e hashes de senha quando possível.
#
# Pré-requisitos:
#   * pg_dump/psql na versão >= servidor de origem (Supabase costuma rodar PG 15/16/17).
#   * Strings de conexão com SSL, ex.:
#       "postgresql://postgres.<ref>:<senha>@aws-0-<regiao>.pooler.supabase.com:5432/postgres?sslmode=require"
#   * Schema do destino já aplicado (supabase db push ou SQL Editor).
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File scripts\migrate-data.ps1 `
#     -SourceDbUrl "postgresql://...origem..." `
#     -TargetDbUrl "postgresql://...destino..."
#
#   # somente dados públicos (sem usuários; exige recriar contas depois)
#   ... -SkipAuth

param(
  [Parameter(Mandatory = $true)][string]$SourceDbUrl,
  [Parameter(Mandatory = $true)][string]$TargetDbUrl,
  [string]$PgBin = "C:\Program Files\PostgreSQL\16\bin",
  [switch]$SkipAuth
)

$ErrorActionPreference = "Stop"
$pgDump = Join-Path $PgBin "pg_dump.exe"
$psql = Join-Path $PgBin "psql.exe"

if (-not (Test-Path $pgDump)) { throw "pg_dump.exe não encontrado em '$PgBin'." }
if (-not (Test-Path $psql)) { throw "psql.exe não encontrado em '$PgBin'." }

$work = Join-Path $env:TEMP ("boletim-migracao-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
New-Item -ItemType Directory -Force -Path $work | Out-Null

function Invoke-Step([string]$label, [scriptblock]$action) {
  Write-Host ""
  Write-Host ">> $label" -ForegroundColor Cyan
  & $action
  if ($LASTEXITCODE -ne 0) { throw "$label falhou (exit $LASTEXITCODE)" }
}

function Invoke-Sql([string]$sql) {
  & $psql $TargetDbUrl -v ON_ERROR_STOP=1 -q -c $sql
}

try {
  if (-not $SkipAuth) {
    $authDump = Join-Path $work "auth_data.sql"
    Invoke-Step "Dump de auth.users/auth.identities (origem)" {
      & $pgDump $SourceDbUrl --no-owner --no-privileges --data-only `
        --table=auth.users --table=auth.identities --file=$authDump
    }
    if (-not (Test-Path $authDump) -or (Get-Item $authDump).Length -eq 0) {
      throw "Dump de auth vazio. A origem expõe o schema auth? Caso não, rode com -SkipAuth e recrie as contas."
    }

    # O trigger criaria perfis duplicados durante a importação; recriamos no fim.
    Invoke-Step "Removendo trigger de perfil no destino" {
      Invoke-Sql "drop trigger if exists on_auth_user_created on auth.users;"
    }

    Invoke-Step "Importando usuários (destino)" {
      & $psql $TargetDbUrl -v ON_ERROR_STOP=1 -q -f $authDump
    }
  }
  else {
    Write-Host "Pulando auth (contas precisarão ser recriadas)." -ForegroundColor Yellow
  }

  $publicDump = Join-Path $work "public_data.sql"
  Invoke-Step "Dump dos dados públicos (origem)" {
    & $pgDump $SourceDbUrl --no-owner --no-privileges --data-only --schema=public --file=$publicDump
  }

  Invoke-Step "Importando dados públicos (destino)" {
    & $psql $TargetDbUrl -v ON_ERROR_STOP=1 -q -f $publicDump
  }

  if (-not $SkipAuth) {
    Invoke-Step "Recriando trigger de perfil" {
      Invoke-Sql @"
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
"@
    }
  }

  Write-Host ""
  Write-Host "Dados copiados. Arquivos de dump em: $work" -ForegroundColor Green
  Write-Host "Confira as contagens antes de apontar o frontend:" -ForegroundColor Gray
  Write-Host "  select 'profiles' t, count(*) from profiles union all select 'user_roles', count(*) from user_roles union all select 'grades', count(*) from grades;" -ForegroundColor Gray
}
catch {
  Write-Host ""
  Write-Host "ERRO: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host "Os dumps parciais ficaram em: $work" -ForegroundColor Yellow
  exit 1
}
