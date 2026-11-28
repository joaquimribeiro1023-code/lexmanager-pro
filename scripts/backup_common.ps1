# Shared validation; importing this file does not access the database or change files.
function Protect-LexNewDirectory([string]$Directory) {
  Assert-LexNoReparsePoint $Directory
  $owner = [Security.Principal.WindowsIdentity]::GetCurrent().User
  $acl = New-Object Security.AccessControl.DirectorySecurity
  $acl.SetAccessRuleProtection($true, $false)
  $acl.SetOwner($owner)
  foreach ($sid in @($owner, [Security.Principal.SecurityIdentifier]::new('S-1-5-18'))) {
    $rule = [Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
    [void]$acl.AddAccessRule($rule)
  }
  Set-Acl -LiteralPath $Directory -AclObject $acl
}
function Invoke-LexBackupCrypto([string]$Backend, [string]$KeyFile, [string[]]$Arguments) {
  $previousKey = $env:BACKUP_ENCRYPTION_KEY_FILE
  try {
    $env:BACKUP_ENCRYPTION_KEY_FILE = $KeyFile
    & node (Join-Path $Backend 'scripts\backup-crypto.mjs') @Arguments
    if ($LASTEXITCODE -ne 0) { throw 'Criptografia/autenticacao de backup recusada. Confira chave, integridade e permissoes.' }
  } finally {
    if ($null -eq $previousKey) { Remove-Item Env:BACKUP_ENCRYPTION_KEY_FILE -ErrorAction SilentlyContinue } else { $env:BACKUP_ENCRYPTION_KEY_FILE = $previousKey }
  }
}
function Get-LexAbsolutePath([string]$Path) {
  if ([string]::IsNullOrWhiteSpace($Path)) { throw 'Caminho vazio recusado.' }
  return [IO.Path]::GetFullPath($ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path)).TrimEnd([IO.Path]::DirectorySeparatorChar)
}
function Assert-LexNoReparsePoint([string]$Path) {
  $current = Get-LexAbsolutePath $Path
  while ($current) {
    if (Test-Path -LiteralPath $current) {
      $item = Get-Item -LiteralPath $current -Force
      if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Links simbolicos e junctions nao sao aceitos para backup/restauracao.' }
    }
    $parent = [IO.Path]::GetDirectoryName($current)
    if ($parent -eq $current) { break }
    $current = $parent
  }
}
function Assert-LexChildPath([string]$Root, [string]$Path) {
  $base = Get-LexAbsolutePath $Root
  $target = Get-LexAbsolutePath $Path
  $prefix = $base + [IO.Path]::DirectorySeparatorChar
  if (-not $target.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { throw 'Caminho recusado: destino deve ficar dentro da pasta autorizada.' }
  Assert-LexNoReparsePoint $base
  Assert-LexNoReparsePoint $target
  return $target
}
function Remove-LexTemporaryDirectory([string]$Root, [string]$Path) {
  $target = Assert-LexChildPath $Root $Path
  if ([IO.Path]::GetFileName($target) -notmatch '^lexmanager_tmp_[a-f0-9]{32}$') { throw 'Apenas diretorio temporario identificado pode ser removido.' }
  if (Test-Path -LiteralPath $target) { Assert-LexSafeTree $target; Remove-Item -LiteralPath $target -Recurse -Force }
}
function Assert-LexSafeTree([string]$Directory) {
  Assert-LexNoReparsePoint $Directory
  $pending = New-Object 'Collections.Generic.Stack[string]'
  $pending.Push((Get-LexAbsolutePath $Directory))
  while ($pending.Count) {
    foreach ($item in Get-ChildItem -LiteralPath $pending.Pop() -Force) {
      if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Diretorio contem junction/link; remocao recusada.' }
      if ($item.PSIsContainer) { $pending.Push($item.FullName) }
    }
  }
}
function Test-LexLocalPort([int]$Port) {
  foreach ($address in @('127.0.0.1', '::1')) {
    $client = New-Object Net.Sockets.TcpClient
    try {
      $pending = $client.ConnectAsync($address, $Port)
      if ($pending.Wait(500) -and $client.Connected) { return $true }
    } catch { } finally { $client.Dispose() }
  }
  return $false
}
function Get-LexDatabaseClient([string]$Name) {
  $command = Get-Command $Name -ErrorAction SilentlyContinue
  if ($command) { return $command.Source }
  $roots = @('C:\Program Files\MySQL', 'C:\Program Files (x86)\MySQL') | Where-Object { Test-Path -LiteralPath $_ }
  foreach ($root in $roots) {
    $found = Get-ChildItem -LiteralPath $root -Recurse -Filter ($Name + '.exe') -File -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
    if ($found) { return $found.FullName }
  }
  throw ($Name + '.exe nao encontrado. Configure o cliente MySQL no PATH.')
}
function Get-LexMySqlConnectionArguments([object]$Configuration, [string]$User) {
  if ($Configuration.port -lt 1 -or $Configuration.port -gt 65535 -or [int]$Configuration.port -ne $Configuration.port) { throw 'DB_PORT invalida.' }
  $arguments = @("--host=$($Configuration.host)", "--port=$($Configuration.port)", "--user=$User", '--default-character-set=utf8mb4')
  if ($Configuration.ssl) {
    # A conta de backup/restauracao recebe a mesma verificacao de identidade
    # usada pela aplicacao. Nunca reduzir TLS a conexao oportunista do cliente.
    $arguments += '--ssl-mode=VERIFY_IDENTITY'
    if ($Configuration.sslCa) { $arguments += ("--ssl-ca=$($Configuration.sslCa)") }
  }
  return $arguments
}
function Get-LexBackupConfiguration([string]$Backend) {
  Push-Location -LiteralPath $Backend
  try {
    # Capture credentials in memory; never print or put passwords in command arguments.
    $configuration = node -e "const fs=require('fs'),path=require('path');require('dotenv').config({path:process.env.DOTENV_CONFIG_PATH||'.env'});const e=process.env;const secret=k=>e[k+'_FILE']?fs.readFileSync(e[k+'_FILE'],'utf8').replace(/\r?\n$/,''):(e[k]||'');process.stdout.write(JSON.stringify({host:e.DB_HOST||'127.0.0.1',port:Number(e.DB_PORT||3306),ssl:e.DB_SSL==='true',sslCa:e.DB_SSL_CA_FILE?path.resolve(e.DB_SSL_CA_FILE):null,user:e.DB_USER||'root',password:secret('DB_PASSWORD'),database:e.DB_NAME||'lexmanager_express',appPort:Number(e.PORT||3001),retentionDays:Number(e.BACKUP_RETENCAO_DIAS||30),storage:path.resolve(e.STORAGE_DIR||'arquivos_privados'),backupUser:e.BACKUP_DB_USER||e.DB_USER||'root',backupPassword:e.BACKUP_DB_USER?secret('BACKUP_DB_PASSWORD'):secret('DB_PASSWORD'),restoreUser:e.RESTORE_DB_USER||e.DB_USER||'root',restorePassword:e.RESTORE_DB_USER?secret('RESTORE_DB_PASSWORD'):secret('DB_PASSWORD')}))"
    if ($LASTEXITCODE -ne 0 -or -not $configuration) { throw 'Nao foi possivel ler configuracao. Confira Node.js, dotenv e backend/.env.' }
    $result = $configuration | ConvertFrom-Json
    # This is a file path, not the key value. Keep the key out of logs and backup archives.
    $keyPath = node -e "const path=require('path');require('dotenv').config({path:process.env.DOTENV_CONFIG_PATH||'.env'});process.stdout.write(process.env.BACKUP_ENCRYPTION_KEY_FILE?path.resolve(process.env.BACKUP_ENCRYPTION_KEY_FILE):'')"
    if ($LASTEXITCODE -ne 0) { throw 'Nao foi possivel ler BACKUP_ENCRYPTION_KEY_FILE.' }
    $result | Add-Member -NotePropertyName backupEncryptionKeyFile -NotePropertyValue ([string]$keyPath)
    if ($result.database -notmatch '^[A-Za-z0-9_]+$') { throw 'Nome do banco invalido.' }
    if ($result.appPort -lt 1 -or $result.appPort -gt 65535) { throw 'PORT invalida.' }
    if ($result.retentionDays -lt 1 -or $result.retentionDays -gt 3650 -or [int]$result.retentionDays -ne $result.retentionDays) { throw 'BACKUP_RETENCAO_DIAS invalido.' }
    return $result
  } finally { Pop-Location }
}
