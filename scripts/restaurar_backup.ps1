<#
.SYNOPSIS
  Restaura em banco NOVO e pasta NOVA. Nao apaga banco nem pasta existente.
.DESCRIPTION
  Usa RESTORE_DB_USER/RESTORE_DB_PASSWORD(_FILE), se configurados; senao DB_USER/DB_PASSWORD.
  O usuario de restauracao precisa CREATE DATABASE e privilegios no banco de conferencia.
#>
param(
  [Parameter(Mandatory=$true)][string]$Pasta,
  [string]$BancoDestino = ('lexmanager_restauracao_' + (Get-Date -Format 'yyyyMMdd_HHmmss')),
  [string]$PastaDocumentos,
  [switch]$Recriar,
  [switch]$PermitirLegado
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'backup_common.ps1')
Add-Type -AssemblyName System.IO.Compression.FileSystem
$temporary = $null
$temporaryRoot = Get-LexAbsolutePath $env:TEMP
try {
  if ($Recriar) { throw '-Recriar foi removido por seguranca. Escolha sempre banco e pasta novos.' }
  $source = Get-LexAbsolutePath $Pasta
  Assert-LexNoReparsePoint $source
  $backend = Join-Path (Split-Path -Parent $PSScriptRoot) 'backend'
  $cfg = Get-LexBackupConfiguration $backend
  $metadataPath = Assert-LexChildPath $source (Join-Path $source 'backup.json')
  if (-not (Test-Path -LiteralPath $metadataPath)) { throw 'backup.json ausente; restauracao recusada.' }
  $metadata = Get-Content -LiteralPath $metadataPath -Raw -Encoding UTF8 | ConvertFrom-Json
  $encrypted = $metadata.format -eq 'LexManagerBackupV2'
  if (-not $encrypted -and $metadata.format -ne 'LexManagerBackupV1') { throw 'Formato de backup desconhecido.' }
  if (-not $encrypted -and -not $PermitirLegado) { throw 'Backup antigo sem criptografia: informe -PermitirLegado explicitamente.' }
  if ($encrypted) { Invoke-LexBackupCrypto -Backend $backend -KeyFile $cfg.backupEncryptionKeyFile -Arguments @('check-key', $source) }
  if ($BancoDestino -notmatch '^lexmanager_(restauracao|restore|teste)_[A-Za-z0-9_]+$') { throw 'Use nome novo iniciado por lexmanager_restauracao_, lexmanager_restore_ ou lexmanager_teste_.' }
  $hashFile = Join-Path $source 'SHA256SUMS.txt'
  if (-not (Test-Path -LiteralPath $hashFile)) { throw 'SHA256SUMS.txt ausente; restauracao recusada.' }
  $verified = @{}
  foreach ($line in Get-Content -LiteralPath $hashFile) {
    $pattern = if ($encrypted) { '^([a-fA-F0-9]{64})\s+(banco\.sql\.zip\.enc|documentos\.zip\.enc)$' } else { '^([a-fA-F0-9]{64})\s+(banco\.sql\.zip|documentos\.zip)$' }
    if ($line -notmatch $pattern) { throw 'Manifesto de integridade invalido.' }
    $expected = $Matches[1]
    $name = $Matches[2]
    if ($verified.ContainsKey($name)) { throw 'Entrada de integridade duplicada.' }
    $archive = Assert-LexChildPath $source (Join-Path $source $name)
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $expected) { throw ('Arquivo corrompido: ' + $name) }
    $verified[$name] = $true
  }
  $suffix = if ($encrypted) { '.enc' } else { '' }
  if (-not $verified.ContainsKey(('banco.sql.zip' + $suffix))) { throw 'Banco nao consta no manifesto.' }
  if ((Test-Path -LiteralPath (Join-Path $source ('documentos.zip' + $suffix))) -and -not $verified.ContainsKey(('documentos.zip' + $suffix))) { throw 'Documentos nao constam no manifesto.' }
  if ([bool]$metadata.documents -and -not $verified.ContainsKey(('documentos.zip' + $suffix))) { throw 'Documentos declarados ausentes do manifesto.' }
  if ($BancoDestino -eq $cfg.database) { throw 'Banco em uso nunca pode ser destino.' }
  if (-not $PastaDocumentos) { $PastaDocumentos = Join-Path $source ('documentos_restaurados_' + (Get-Date -Format 'yyyyMMdd_HHmmss')) }
  $documents = Get-LexAbsolutePath $PastaDocumentos
  Assert-LexNoReparsePoint $documents
  if (Test-Path -LiteralPath $documents) { throw 'Pasta de documentos ja existe. Escolha pasta nova; nada sera apagado.' }
  if ($documents -eq (Get-LexAbsolutePath $cfg.storage)) { throw 'Pasta da aplicacao nao pode ser destino.' }
  $temporary = Assert-LexChildPath $temporaryRoot (Join-Path $temporaryRoot ('lexmanager_tmp_' + [guid]::NewGuid().ToString('N')))
  New-Item -ItemType Directory -Path $temporary | Out-Null
  Protect-LexNewDirectory $temporary
  $archiveSource = $source
  if ($encrypted) {
    # Authenticate every archive before creating a database or extracting any document.
    foreach ($name in @($verified.Keys)) {
      $context = $name.Substring(0, $name.Length - 4)
      Invoke-LexBackupCrypto -Backend $backend -KeyFile $cfg.backupEncryptionKeyFile -Arguments @('decrypt', (Join-Path $source $name), (Join-Path $temporary $context), $context)
    }
    $archiveSource = $temporary
  }
  foreach ($archiveName in @('banco.sql.zip','documentos.zip')) {
    if (-not $verified.ContainsKey(($archiveName + $suffix))) { continue }
    $zip = [IO.Compression.ZipFile]::OpenRead((Join-Path $archiveSource $archiveName))
    try {
      foreach ($entry in $zip.Entries) {
        $entryName = $entry.FullName.Replace('\','/')
        if ($entryName -match '(^/|^[A-Za-z]:|(^|/)\.\.(/|$))') { throw 'Caminho inseguro dentro do ZIP.' }
        if (($entry.ExternalAttributes -shr 16 -band 61440) -eq 40960) { throw 'Link simbolico recusado dentro do ZIP.' }
      }
      if ($archiveName -eq 'banco.sql.zip') {
        $sqlEntries = @($zip.Entries | Where-Object { $_.FullName -match '^[A-Za-z0-9_]+\.sql$' })
        if ($sqlEntries.Count -ne 1 -or $zip.Entries.Count -ne 1) { throw 'ZIP do banco deve conter um unico SQL.' }
        [IO.Compression.ZipFileExtensions]::ExtractToFile($sqlEntries[0], (Join-Path $temporary 'banco.sql'), $false)
      }
    } finally { $zip.Dispose() }
  }
  $mysql = Get-LexDatabaseClient 'mysql'
  $previousPassword = $env:MYSQL_PWD
  $env:MYSQL_PWD = $cfg.restorePassword
  try {
    $connectionArguments = @(Get-LexMySqlConnectionArguments $cfg $cfg.restoreUser)
    & $mysql @connectionArguments -e "CREATE DATABASE ``$BancoDestino`` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
    if ($LASTEXITCODE -ne 0) { throw 'Banco existente ou sem permissao; restauracao recusada sem apagar dados.' }
    # No cmd.exe: use the native process stdin, preserving Unicode and literal arguments.
    $nativeArguments = @()
    foreach ($argument in ($connectionArguments + @($BancoDestino))) {
      if ($argument -match '[\r\n"]') { throw 'Argumento MySQL invalido.' }
      $nativeArguments += ('"' + $argument + '"')
    }
    $process = Start-Process -FilePath $mysql -ArgumentList $nativeArguments -RedirectStandardInput (Join-Path $temporary 'banco.sql') -WindowStyle Hidden -Wait -PassThru
    if ($process.ExitCode -ne 0) { throw 'Falha ao importar. Banco de conferencia parcial preservado para diagnostico.' }
  } finally {
    if ($null -eq $previousPassword) { Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue } else { $env:MYSQL_PWD = $previousPassword }
  }
  if ($verified.ContainsKey(('documentos.zip' + $suffix))) {
    New-Item -ItemType Directory -Path $documents | Out-Null
    Protect-LexNewDirectory $documents
    [IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $archiveSource 'documentos.zip'), $documents)
  }
  Write-Host ('Conferencia restaurada: banco ' + $BancoDestino + '; pasta ' + $documents)
  Write-Host 'Confira contagens e documentos antes de planejar recuperacao real. Banco em uso nao alterado.'
} catch { Write-Error $_.Exception.Message -ErrorAction Continue; exit 1 }
finally { if ($temporary -and (Test-Path -LiteralPath $temporary)) { Remove-LexTemporaryDirectory $temporaryRoot $temporary } }
