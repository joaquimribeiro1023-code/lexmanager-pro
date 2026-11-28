<#
.SYNOPSIS
  Backup MySQL/documentos, hashes e rotacao. Por padrao exige aplicacao parada.
.DESCRIPTION
  -ServicoWindows para parar/retomar exclusivamente o servico nomeado.
  Sem servico, encerre npm run dev antes. -PermitirOnline autoriza explicitamente
  copia sem garantia de consistencia entre banco/documentos.
  Usa BACKUP_DB_USER/BACKUP_DB_PASSWORD(_FILE), se definidos; senao DB_USER/DB_PASSWORD.
#>
param(
  [string]$Destino,
  [ValidateRange(1,3650)][int]$Manter = 14,
  [string]$Banco,
  [switch]$SemDocumentos,
  [string]$ServicoWindows,
  [switch]$PermitirOnline
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'backup_common.ps1')
Add-Type -AssemblyName System.IO.Compression.FileSystem
$project = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $project 'backend'
if (-not $Destino) { $Destino = Join-Path (Split-Path -Parent $project) 'backups_lexmanager' }
$destinationRoot = Get-LexAbsolutePath $Destino
Assert-LexNoReparsePoint $destinationRoot
if (-not [IO.Path]::GetDirectoryName($destinationRoot)) { throw 'Raiz de unidade nao pode ser destino de backup.' }
New-Item -ItemType Directory -Path $destinationRoot -Force | Out-Null
$logFile = Join-Path $destinationRoot 'backup.log'
function Write-LexBackupLog([string]$Message) {
  $line = '{0:yyyy-MM-dd HH:mm:ss}  {1}' -f (Get-Date), $Message
  Write-Host $line
  Add-Content -LiteralPath $logFile -Value $line -Encoding UTF8
}
$temporary = $null
$serviceToResume = $null
$failure = $null
$backupLock = $null
try {
  $backupLock = [IO.File]::Open((Join-Path $destinationRoot '.backup.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
  $cfg = Get-LexBackupConfiguration $backend
  Invoke-LexBackupCrypto -Backend $backend -KeyFile $cfg.backupEncryptionKeyFile -Arguments @('check-key', $destinationRoot)
  if (-not $Banco) { $Banco = $cfg.database }
  if ($Banco -notmatch '^[A-Za-z0-9_]+$') { throw 'Nome do banco invalido.' }
  if ($ServicoWindows) {
    $service = Get-Service -Name $ServicoWindows | Where-Object { $_.Name -ceq $ServicoWindows }
    if (-not $service) { throw 'Servico Windows exato nao encontrado.' }
    if ($service.Status -eq 'Running') {
      $serviceToResume = $service
      Stop-Service -InputObject $service -ErrorAction Stop
      $service.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(60))
    } elseif ($service.Status -ne 'Stopped') { throw 'Servico esta em transicao; aguarde antes de copiar.' }
  }
  if (Test-LexLocalPort $cfg.appPort) {
    if (-not $PermitirOnline) { throw 'Aplicacao escutando. Encerre npm run dev ou informe -ServicoWindows; -PermitirOnline aceita copia sem garantia de consistencia.' }
    Write-Warning 'Backup online autorizado: banco e documentos podem representar instantes diferentes.'
  }
  $dump = Get-LexDatabaseClient 'mysqldump'
  $temporary = Assert-LexChildPath $destinationRoot (Join-Path $destinationRoot ('lexmanager_tmp_' + [guid]::NewGuid().ToString('N')))
  New-Item -ItemType Directory -Path $temporary | Out-Null
  Protect-LexNewDirectory $temporary
  $sql = Join-Path $temporary 'banco.sql'
  Write-LexBackupLog 'Iniciando backup local.'
  $previousPassword = $env:MYSQL_PWD
  $env:MYSQL_PWD = $cfg.backupPassword
  try {
    $connectionArguments = @(Get-LexMySqlConnectionArguments $cfg $cfg.backupUser)
    & $dump @connectionArguments --single-transaction --skip-lock-tables --triggers --events --no-tablespaces --set-gtid-purged=OFF --hex-blob "--result-file=$sql" $Banco
    if ($LASTEXITCODE -ne 0) { throw 'mysqldump falhou; nenhum backup foi publicado.' }
  } finally {
    if ($null -eq $previousPassword) { Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue } else { $env:MYSQL_PWD = $previousPassword }
  }
  if (-not (Test-Path -LiteralPath $sql) -or (Get-Item -LiteralPath $sql).Length -lt 1024) { throw 'Dump vazio ou pequeno demais.' }
  if (-not ((Get-Content -LiteralPath $sql -Tail 5) -match 'Dump completed')) { throw 'Dump sem marcador de conclusao.' }
  $zipDatabase = [IO.Compression.ZipFile]::Open((Join-Path $temporary 'banco.sql.zip'), 'Create')
  try { [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zipDatabase, $sql, 'banco.sql', 'Optimal') } finally { $zipDatabase.Dispose() }
  Remove-Item -LiteralPath $sql -Force
  $documents = Get-LexAbsolutePath $cfg.storage
  if (-not $SemDocumentos -and -not (Test-Path -LiteralPath $documents)) { throw 'Pasta de documentos ausente. Confira STORAGE_DIR ou use -SemDocumentos explicitamente.' }
  if (-not $SemDocumentos -and (Test-Path -LiteralPath $documents)) {
    Assert-LexNoReparsePoint $documents
    $zipDocuments = [IO.Compression.ZipFile]::Open((Join-Path $temporary 'documentos.zip'), 'Create')
    try {
      foreach ($file in Get-ChildItem -LiteralPath $documents -Recurse -File -Force) {
        $safe = Assert-LexChildPath $documents $file.FullName
        $relative = $safe.Substring($documents.Length + 1).Replace('\','/')
        if ($relative.StartsWith('_temporarios/')) { continue }
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zipDocuments, $safe, $relative, 'Optimal')
      }
    } finally { $zipDocuments.Dispose() }
  }
  $hashes = @()
  foreach ($archive in Get-ChildItem -LiteralPath $temporary -Filter '*.zip' -File) {
    $zip = [IO.Compression.ZipFile]::OpenRead($archive.FullName)
    try { if (-not $zip.Entries.Count -and $archive.Name -eq 'banco.sql.zip') { throw 'ZIP do banco vazio.' } } finally { $zip.Dispose() }
    $encrypted = $archive.FullName + '.enc'
    Invoke-LexBackupCrypto -Backend $backend -KeyFile $cfg.backupEncryptionKeyFile -Arguments @('encrypt', $archive.FullName, $encrypted, $archive.Name)
    Invoke-LexBackupCrypto -Backend $backend -KeyFile $cfg.backupEncryptionKeyFile -Arguments @('verify', $encrypted, $archive.Name)
    Remove-Item -LiteralPath $archive.FullName -Force
    $hashes += ((Get-FileHash -LiteralPath $encrypted -Algorithm SHA256).Hash.ToLower() + '  ' + $archive.Name + '.enc')
  }
  Set-Content -LiteralPath (Join-Path $temporary 'SHA256SUMS.txt') -Value $hashes -Encoding ASCII
  @{format='LexManagerBackupV2';encryption='AES-256-GCM';online=[bool]$PermitirOnline;database=$Banco;documents=(-not $SemDocumentos)} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $temporary 'backup.json') -Encoding UTF8
  $snapshotName = 'lexmanager_' + (Get-Date -Format 'yyyyMMdd_HHmmss_fff')
  $snapshot = Assert-LexChildPath $destinationRoot (Join-Path $destinationRoot $snapshotName)
  if (Test-Path -LiteralPath $snapshot) { throw 'Destino do snapshot ja existe.' }
  Move-Item -LiteralPath $temporary -Destination $snapshot
  $temporary = $null
  $valid = @()
  foreach ($directory in Get-ChildItem -LiteralPath $destinationRoot -Directory -Force) {
    if ($directory.Name -notmatch '^lexmanager_\d{8}_\d{6}_\d{3}$') { continue }
    $safe = Assert-LexChildPath $destinationRoot $directory.FullName
    $marker = Join-Path $safe 'backup.json'
    if (-not (Test-Path -LiteralPath $marker)) { continue }
    try { $metadata = Get-Content -LiteralPath $marker -Raw | ConvertFrom-Json } catch { continue }
    if ($metadata.format -in @('LexManagerBackupV1','LexManagerBackupV2')) { $valid += $directory }
  }
  $ordered = @($valid | Sort-Object Name -Descending)
  for ($index=0; $index -lt $ordered.Count; $index++) {
    $old = $ordered[$index]
    $created = [DateTime]::ParseExact($old.Name.Substring(11),'yyyyMMdd_HHmmss_fff',[Globalization.CultureInfo]::InvariantCulture)
    if ($index -lt $Manter -and $created -ge (Get-Date).AddDays(-$cfg.retentionDays)) { continue }
    $safe = Assert-LexChildPath $destinationRoot $old.FullName
    Assert-LexSafeTree $safe
    Remove-Item -LiteralPath $safe -Recurse -Force
  }
  Write-LexBackupLog ('Backup concluido: ' + $snapshot)
  Write-Host 'Proteja backup e chaves JWT/MFA; copie para fora deste computador e teste restauracao.'
} catch {
  $failure = $_
  Write-LexBackupLog ('ERRO: ' + $_.Exception.Message)
} finally {
  if ($temporary -and (Test-Path -LiteralPath $temporary)) {
    try { Remove-LexTemporaryDirectory $destinationRoot $temporary } catch { $failure = $_; Write-Warning 'Limpeza do temporario recusada; verifique a pasta incompleta.' }
  }
  if ($serviceToResume) {
    try { Start-Service -InputObject $serviceToResume -ErrorAction Stop } catch { $failure = $_; Write-Warning 'Nao foi possivel reiniciar o servico. Verifique o servico Windows.' }
  }
  if ($backupLock) { $backupLock.Dispose() }
}
if ($failure) { exit 1 }
exit 0
