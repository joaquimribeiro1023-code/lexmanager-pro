<#
.SYNOPSIS
  Agenda backup diario sem depender de login interativo (S4U, sem solicitar senha).
.DESCRIPTION
  S4U acessa recursos locais; nao acessa EFS/compartilhamentos com credenciais Windows.
  Precisa direito de logon em lote e de parar servico se -ServicoWindows for usado.
  O script nao altera esses direitos automaticamente.
#>
param(
  [string]$Hora = '02:00',
  [ValidateRange(1,3650)][int]$Manter = 14,
  [string]$Destino,
  [string]$ServicoWindows,
  [switch]$PermitirOnline,
  [switch]$Remover
)
$ErrorActionPreference = 'Stop'
$taskName = 'LexManager - Backup diario'
if ($Remover) {
  $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  if ($task) { Unregister-ScheduledTask -TaskName $taskName -Confirm:$false }
  Write-Host 'Agendamento removido, se existia.'
  exit 0
}
if ($Hora -notmatch '^([01]\d|2[0-3]):[0-5]\d$') { throw 'Use HH:MM para o horario.' }
$backupScript = Join-Path $PSScriptRoot 'backup_local.ps1'
$taskArguments = '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $backupScript + '" -Manter ' + $Manter
foreach ($entry in @(@('Destino',$Destino),@('ServicoWindows',$ServicoWindows))) {
  if ($entry[1]) {
    if ($entry[1] -match '[\r\n"]') { throw 'Argumento com caractere invalido.' }
    $taskArguments += (' -' + $entry[0] + ' "' + $entry[1] + '"')
  }
}
if ($PermitirOnline) { $taskArguments += ' -PermitirOnline' }
$action = New-ScheduledTaskAction -Execute (Join-Path $PSHOME 'powershell.exe') -Argument $taskArguments -WorkingDirectory (Split-Path -Parent $PSScriptRoot)
$trigger = New-ScheduledTaskTrigger -Daily -At $Hora
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 2) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType S4U -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'Backup local LexManager; aplicacao precisa parar ou servico configurado.' -Force | Out-Null
Write-Host ('Agendado diariamente as ' + $Hora + ' sem exigir sessao interativa.')
Write-Host 'Confira LastTaskResult apos primeira execucao. S4U requer permissoes locais, nao usa senha.'
