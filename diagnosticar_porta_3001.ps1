Write-Host "=== Processos usando a porta 3001 ==="
$connections = Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue
if (!$connections) {
  Write-Host "Nenhum processo escutando na porta 3001."
  exit 0
}
foreach ($connection in $connections) {
  $pidProcesso = $connection.OwningProcess
  $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$pidProcesso"
  Write-Host "PID: $pidProcesso"
  Write-Host "Nome: $($proc.Name)"
  Write-Host "Arquivo: $($proc.ExecutablePath)"
  Write-Host "Linha de comando: $($proc.CommandLine)"
  Write-Host "---"
}
Write-Host "Para parar o servidor antigo: use Ctrl+C no terminal correspondente."
Write-Host "Caso precise encerrá-lo manualmente, confirme o PID antes de usar taskkill /PID NUMERO /F."
