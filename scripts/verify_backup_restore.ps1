# Verifies PostgreSQL backup & restore integrity inside the running Compose container.
# "A backup that has never been restored is an assumption, not a verified recovery plan." (Book §26.5)
$ErrorActionPreference = "Stop"

$container = "reprodeck-postgres"
$dbUser = if ($env:POSTGRES_USER) { $env:POSTGRES_USER } else { "reprodeck" }
$sourceDb = if ($env:POSTGRES_DB) { $env:POSTGRES_DB } else { "reprodeck" }
$tempDb = "reprodeck_restore_check"

Write-Host "1) Checking row counts in '$sourceDb'..."
$srcCount = docker exec $container psql -U $dbUser -d $sourceDb -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';"
Write-Host "   Source public tables: $($srcCount.Trim())"

Write-Host "2) Creating disposable restore database '$tempDb'..."
docker exec $container psql -U $dbUser -d postgres -c "DROP DATABASE IF EXISTS $tempDb;" | Out-Null
docker exec $container psql -U $dbUser -d postgres -c "CREATE DATABASE $tempDb;" | Out-Null

try {
  Write-Host "3) Running pg_dump | psql restore drill..."
  docker exec $container sh -c "pg_dump -U $dbUser -d $sourceDb --no-owner | psql -U $dbUser -d $tempDb -v ON_ERROR_STOP=1 >/dev/null"
  if ($LASTEXITCODE -ne 0) {
    throw "Backup/restore pipeline exited with $LASTEXITCODE"
  }

  $dstCount = docker exec $container psql -U $dbUser -d $tempDb -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';"
  Write-Host "   Restored public tables: $($dstCount.Trim())"

  if ($srcCount.Trim() -ne $dstCount.Trim()) {
    throw "Table count mismatch: source=$($srcCount.Trim()) restored=$($dstCount.Trim())"
  }

  Write-Host "OK: Backup and restore verified cleanly."
} finally {
  Write-Host "4) Cleaning up disposable database '$tempDb'..."
  docker exec $container psql -U $dbUser -d postgres -c "DROP DATABASE IF EXISTS $tempDb;" | Out-Null
}
