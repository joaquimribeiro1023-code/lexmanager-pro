[CmdletBinding(SupportsShouldProcess=$true)]
param(
 [string]$EnderecoLocal,
 [switch]$Restaurar
)
$ErrorActionPreference='Stop'
$porta=3001
$nomeRegra='LexManager-WiFi-TCP-3001'
$nodeExe=(Get-Command node.exe -CommandType Application).Source
$raiz=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$pastaEstado=Join-Path $raiz '.local-network'
$arquivoEstado=Join-Path $pastaEstado 'firewall-3001.json'
if((Test-Path -LiteralPath $pastaEstado) -and ((Get-Item -LiteralPath $pastaEstado -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'A pasta de backup nao pode ser um link.'}
if((Test-Path -LiteralPath $arquivoEstado) -and ((Get-Item -LiteralPath $arquivoEstado -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'O arquivo de backup nao pode ser um link.'}
$principal=[Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if(-not $WhatIfPreference -and -not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Execute este script como administrador do Windows. Use -WhatIf para revisar sem alterar regras.'}
$portasBloqueadas=@('1-3000','3002-65535')
function Confirmar-RegraAutomatica($regra){
 $app=$regra | Get-NetFirewallApplicationFilter
 $filtro=$regra | Get-NetFirewallPortFilter
 if($regra.Name -notlike 'TCP Query User*' -or $app.Program -ine $nodeExe -or $regra.Direction.ToString() -ne 'Inbound' -or $regra.Action.ToString() -ne 'Block' -or $regra.Enabled.ToString() -ne 'True' -or $filtro.Protocol.ToString() -notin @('TCP','6')){
  throw 'A regra encontrada nao e o bloqueio automatico esperado do Node. Nenhuma regra personalizada sera alterada.'
 }
}
function Mesmos-Valores($a,$b){return ((@($a | ForEach-Object {([string]$_).ToLowerInvariant()} | Sort-Object) -join ',') -eq (@($b | ForEach-Object {([string]$_).ToLowerInvariant()} | Sort-Object) -join ','))}
function Endereco-Normalizado([string]$valor){
 if($valor -match '^([^/]+)/([0-9]+\.[0-9]+\.[0-9]+\.[0-9]+)$'){
  $base=$Matches[1];$mascara=[Net.IPAddress]::Parse($Matches[2]);$bits=($mascara.GetAddressBytes() | ForEach-Object {[Convert]::ToString($_,2).PadLeft(8,'0')}) -join ''
  if($bits -notmatch '^1*0*$'){throw 'Mascara de sub-rede inesperada.'}
  return $base+'/'+$bits.TrimEnd('0').Length
 }
 return $valor
}
function Confirmar-Permissao($regra,$estado){
 $app=$regra | Get-NetFirewallApplicationFilter;$p=$regra | Get-NetFirewallPortFilter
 $a=$regra | Get-NetFirewallAddressFilter;$i=$regra | Get-NetFirewallInterfaceFilter;$s=$regra | Get-NetFirewallServiceFilter
 $correta=$regra.Name -eq $nomeRegra -and $regra.Group -eq 'LexManager-LAN-Temporary' -and $app.Program -ieq $nodeExe
 $correta=$correta -and $regra.Direction.ToString() -eq 'Inbound' -and $regra.Action.ToString() -eq 'Allow' -and $regra.Enabled.ToString() -eq 'True' -and $regra.Profile.ToString() -eq $estado.perfil
 $correta=$correta -and $regra.EdgeTraversalPolicy.ToString() -eq 'Block' -and $p.Protocol.ToString() -in @('TCP','6') -and (Mesmos-Valores $p.LocalPort @('3001')) -and (Mesmos-Valores $p.RemotePort @('Any'))
 $correta=$correta -and (Mesmos-Valores $a.LocalAddress @($estado.endereco)) -and (Mesmos-Valores @($a.RemoteAddress | ForEach-Object {Endereco-Normalizado $_}) @($estado.subrede))
 $correta=$correta -and (Mesmos-Valores $i.InterfaceAlias @($estado.interface)) -and $s.Service -eq 'Any'
 if(-not $correta){throw 'A regra de permissao foi alterada; nenhuma regra diferente sera removida.'}
}
function Porta-Aplicavel($valores){
 foreach($v in @($valores)){
  if($v -eq 'Any' -or $v -eq '3001'){return $true}
  if($v -match '^(\d+)-(\d+)$'){if(3001 -ge [int]$Matches[1] -and 3001 -le [int]$Matches[2]){return $true}}
  elseif($v -notmatch '^\d+$'){return $true}
 }
 return $false
}
function Dono-ServidorNode{
 $ouvintes=@(Get-NetTCPConnection -State Listen -LocalPort $porta -ErrorAction Stop | Where-Object {$_.LocalAddress -in @($EnderecoLocal,'0.0.0.0','::')})
 $processos=@($ouvintes | Select-Object -ExpandProperty OwningProcess -Unique)
 if($processos.Count -ne 1 -or [int]$processos[0] -le 0){throw 'Nao foi identificado um unico servidor escutando esta porta na rede local.'}
 $processoServidor=Get-CimInstance -ClassName Win32_Process -Filter ('ProcessId={0}' -f [int]$processos[0]) -ErrorAction Stop
 if(-not $processoServidor -or $processoServidor.ExecutablePath -ine $nodeExe){throw 'O processo que escuta a porta nao corresponde ao executavel real do Node.'}
 # GetOwnerSid e uma consulta; WhatIf do chamador nao deve suprimi-la.
 $dono=Invoke-CimMethod -InputObject $processoServidor -MethodName GetOwnerSid -WhatIf:$false -ErrorAction Stop
 if($dono.ReturnValue -ne 0 -or -not $dono.Sid){throw 'Nao foi possivel confirmar o dono do servidor Node.'}
 return ([Security.Principal.SecurityIdentifier]::new([string]$dono.Sid)).Value
}
function Bloqueio-DeOutroUsuario($regra,[string]$sidServidor){
 # Avalia o escopo da regra, sem alterar ou ignorar regras por nome. Um filtro
 # ambiguo continua sujeito ao bloqueio conservador do preflight.
 try{
  $seguranca=@($regra | Get-NetFirewallSecurityFilter -ErrorAction Stop)
  if($seguranca.Count -ne 1 -or -not $seguranca[0].LocalUser -or $seguranca[0].LocalUser -eq 'Any'){return $false}
  $descritor=[Security.AccessControl.RawSecurityDescriptor]::new([string]$seguranca[0].LocalUser)
  if($null -eq $descritor.DiscretionaryAcl -or $descritor.DiscretionaryAcl.Count -ne 1){return $false}
  $ace=$descritor.DiscretionaryAcl[0]
  if($ace -isnot [Security.AccessControl.CommonAce] -or $ace.AceQualifier -ne [Security.AccessControl.AceQualifier]::AccessAllowed -or $ace.IsCallback -or $ace.AceFlags -ne [Security.AccessControl.AceFlags]::None -or $ace.AccessMask -ne 1){return $false}
  $sidAlvo=$ace.SecurityIdentifier.Value
  if($sidAlvo -eq $sidServidor){return $false}
  $contas=@(Get-CimInstance -ClassName Win32_UserAccount -Filter ("SID='{0}'" -f $sidAlvo) -ErrorAction Stop)
  # Aceitamos apenas uma conta local explicita, nunca um grupo, SID conhecido
  # ou conta de dominio que possa envolver historico de SIDs.
  return ($contas.Count -eq 1 -and $contas[0].SID -eq $sidAlvo -and $contas[0].LocalAccount -eq $true)
 }catch{return $false}
}
if($Restaurar){
 if(-not(Test-Path -LiteralPath $arquivoEstado)){Write-Output 'Nenhuma configuracao local para restaurar.';return}
 $estado=Get-Content -LiteralPath $arquivoEstado -Raw -Encoding UTF8 | ConvertFrom-Json
 if($estado.versao -ne 1 -or $estado.nodeExe -ine $nodeExe -or $estado.nomeRegra -ne $nomeRegra){throw 'Backup diferente da configuracao esperada.'}
 foreach($item in @($estado.bloqueios)){
  $regra=Get-NetFirewallRule -Name $item.nome
  Confirmar-RegraAutomatica $regra
  $filtro=$regra | Get-NetFirewallPortFilter
  if($regra.Profile.ToString() -ne $item.perfil -or (-not(Mesmos-Valores $filtro.LocalPort $portasBloqueadas) -and -not(Mesmos-Valores $filtro.LocalPort @('Any')))){throw 'Uma regra mudou depois da configuracao. Revise o backup antes de restaurar.'}
 }
 $permitida=Get-NetFirewallRule -Name $nomeRegra -ErrorAction SilentlyContinue
 if($permitida){
  Confirmar-Permissao $permitida $estado
 }
 if(-not $PSCmdlet.ShouldProcess('Firewall do Windows','Restaurar os bloqueios originais e remover somente a permissao LexManager TCP 3001')){return}
 try{
  foreach($item in @($estado.bloqueios)){
   $regra=Get-NetFirewallRule -Name $item.nome;Confirmar-RegraAutomatica $regra;$filtro=$regra | Get-NetFirewallPortFilter
   if($regra.Profile.ToString() -ne $item.perfil){throw 'O perfil do bloqueio mudou durante a restauracao.'}
   if(Mesmos-Valores $filtro.LocalPort @('Any')){continue}
   if(-not(Mesmos-Valores $filtro.LocalPort $portasBloqueadas)){throw 'As portas do bloqueio mudaram durante a restauracao.'}
   $filtro | Set-NetFirewallPortFilter -LocalPort Any | Out-Null
  }
  $permitida=Get-NetFirewallRule -Name $nomeRegra -ErrorAction SilentlyContinue
  if($permitida){Confirmar-Permissao $permitida $estado;Remove-NetFirewallRule -Name $nomeRegra}
  Remove-Item -LiteralPath $arquivoEstado
 }catch{Write-Warning 'Restauracao incompleta. O backup foi preservado; bloqueios ja restaurados sao aceitos numa nova tentativa. Nao exclua o backup.';throw}
 Write-Output 'Configuracao original restaurada.'
 return
}
if(Test-Path -LiteralPath $arquivoEstado){throw 'Ja existe um backup desta configuracao. Confira a regra existente ou use -Restaurar antes de configurar novamente.'}
if(Get-NetFirewallRule -Name $nomeRegra -ErrorAction SilentlyContinue){throw 'Ja existe uma regra com esse nome sem backup. Nenhuma regra sera substituida.'}
$ip=$null
if(-not[Net.IPAddress]::TryParse($EnderecoLocal,[ref]$ip) -or $ip.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork){throw 'Informe o IPv4 local do computador em -EnderecoLocal.'}
$EnderecoLocal=$ip.ToString()
$bytes=$ip.GetAddressBytes()
if(-not($bytes[0] -eq 10 -or ($bytes[0] -eq 172 -and $bytes[1] -ge 16 -and $bytes[1] -le 31) -or ($bytes[0] -eq 192 -and $bytes[1] -eq 168))){throw 'Somente enderecos IPv4 de rede privada sao aceitos.'}
$enderecos=@(Get-NetIPAddress -AddressFamily IPv4 | Where-Object {$_.IPAddress -eq $EnderecoLocal -and $_.AddressState.ToString() -eq 'Preferred'})
if($enderecos.Count -ne 1){throw 'O endereco informado nao pertence a uma unica interface ativa deste computador.'}
$interface=$enderecos[0]
$prefixoMinimo=if($bytes[0] -eq 10){8}elseif($bytes[0] -eq 172){12}else{16}
if($interface.PrefixLength -lt $prefixoMinimo -or $interface.PrefixLength -gt 30){throw 'Sub-rede local fora dos limites privados esperados.'}
$perfil=Get-NetConnectionProfile -InterfaceIndex $interface.InterfaceIndex
$categoria=$perfil.NetworkCategory.ToString()
if($categoria -notin @('Public','Private')){throw 'Este script nao altera redes de dominio ou redes sem perfil definido.'}
$firewall=Get-NetFirewallProfile -PolicyStore ActiveStore -Name $categoria
if($firewall.Enabled.ToString() -ne 'True' -or $firewall.DefaultInboundAction.ToString() -eq 'Allow' -or $firewall.AllowInboundRules.ToString() -eq 'False' -or $firewall.AllowLocalFirewallRules.ToString() -eq 'False'){throw 'A politica ativa do firewall precisa ser revisada antes de criar esta excecao.'}
$network=[byte[]]$ip.GetAddressBytes()
for($i=0;$i -lt 4;$i++){
 $bits=[Math]::Max(0,[Math]::Min(8,([int]$interface.PrefixLength-8*$i)))
 $mascara=if($bits -eq 0){0}else{256-[int][Math]::Pow(2,8-$bits)}
 $network[$i]=$network[$i] -band $mascara
}
$subrede=([Net.IPAddress]::new($network)).ToString()+'/'+$interface.PrefixLength
$sidServidor=Dono-ServidorNode
# Um bloqueio efetivo para qualquer programa vence uma permissao especifica.
# Por cautela, nao alteramos essas regras nem bloqueios impostos por politica.
foreach($r in @(Get-NetFirewallRule -PolicyStore ActiveStore -Enabled True -Direction Inbound -Action Block)){
 if($r.Profile.ToString() -ne 'Any' -and $r.Profile.ToString() -notmatch "\b$categoria\b"){continue}
 $app=$r | Get-NetFirewallApplicationFilter
 if($app.Program -ne 'Any' -and $app.Program -ine $nodeExe){continue}
 $p=$r | Get-NetFirewallPortFilter
 if($p.Protocol.ToString() -notin @('TCP','6','Any','256') -or -not(Porta-Aplicavel $p.LocalPort)){continue}
 if(Bloqueio-DeOutroUsuario $r $sidServidor){continue}
 if($app.Program -eq 'Any' -or $r.PolicyStoreSourceType.ToString() -ne 'Local'){throw "Um bloqueio efetivo requer revisao manual; nada foi alterado: $($r.Name)"}
}
$bloqueios=@()
$apps=@(Get-NetFirewallApplicationFilter | Where-Object {$_.Program -ieq $nodeExe})
foreach($app in $apps){
 foreach($regra in @($app | Get-NetFirewallRule)){
  if($regra.Enabled.ToString() -ne 'True' -or $regra.Direction.ToString() -ne 'Inbound' -or $regra.Action.ToString() -ne 'Block'){continue}
  $perfis=$regra.Profile.ToString()
  if($perfis -ne 'Any' -and $perfis -notmatch "\b$categoria\b"){continue}
  $filtro=$regra | Get-NetFirewallPortFilter
  if($filtro.Protocol.ToString() -notin @('TCP','6','Any','256')){continue}
  if(Bloqueio-DeOutroUsuario $regra $sidServidor){continue}
  Confirmar-RegraAutomatica $regra
  if($perfis -ne $categoria -or $filtro.Protocol.ToString() -notin @('TCP','6') -or @($filtro.LocalPort).Count -ne 1 -or $filtro.LocalPort -ne 'Any'){
   throw 'Existe um bloqueio personalizado ou compartilhado entre perfis. Ele precisa ser revisado manualmente.'
  }
  $bloqueios+=@{nome=$regra.Name;perfil=$perfis;portasOriginais=@('Any')}
 }
}
$resumo="TCP $porta; programa $nodeExe; IP $EnderecoLocal; interface $($interface.InterfaceAlias); perfil $categoria; origem $subrede"
Write-Output $resumo
Write-Output "Bloqueios automaticos que receberao excecao somente para a porta 3001: $($bloqueios.Count)"
if(-not $PSCmdlet.ShouldProcess($resumo,'Criar permissao local e preservar o bloqueio das demais portas do Node')){return}
$estado=@{versao=1;nodeExe=$nodeExe;nomeRegra=$nomeRegra;endereco=$EnderecoLocal;subrede=$subrede;interface=$interface.InterfaceAlias;perfil=$categoria;bloqueios=$bloqueios}
$alteradas=@();$backupCriado=$false
try{
 New-Item -ItemType Directory -Path $pastaEstado -Force | Out-Null
 if((Get-Item -LiteralPath $pastaEstado -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'A pasta de backup nao pode ser um link.'}
 $stream=[IO.File]::Open($arquivoEstado,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 $backupCriado=$true
 try{$json=$estado | ConvertTo-Json -Depth 5;$dados=[Text.UTF8Encoding]::new($false).GetBytes($json);$stream.Write($dados,0,$dados.Length);$stream.Flush()}finally{$stream.Dispose()}
 New-NetFirewallRule -Name $nomeRegra -DisplayName 'LexManager - celular na rede Wi-Fi - TCP 3001' -Group 'LexManager-LAN-Temporary' -Direction Inbound -Action Allow -Enabled True -Program $nodeExe -Protocol TCP -LocalPort $porta -LocalAddress $EnderecoLocal -RemoteAddress $subrede -InterfaceAlias $interface.InterfaceAlias -Profile $categoria -EdgeTraversalPolicy Block | Out-Null
 Confirmar-Permissao (Get-NetFirewallRule -Name $nomeRegra) $estado
 foreach($item in $bloqueios){
  $regra=Get-NetFirewallRule -Name $item.nome;Confirmar-RegraAutomatica $regra;$filtro=$regra | Get-NetFirewallPortFilter
  if($regra.Profile.ToString() -ne $item.perfil -or -not(Mesmos-Valores $filtro.LocalPort @('Any'))){throw 'O bloqueio mudou durante a configuracao.'}
  $alteradas+=$item;$filtro | Set-NetFirewallPortFilter -LocalPort $portasBloqueadas | Out-Null
 }
 Write-Output 'Acesso local configurado. Nenhum perfil de rede, regra UDP ou configuracao de outro aplicativo foi alterado.'
}catch{
 $erroOriginal=$_
 $falhasRollback=@()
 foreach($item in $alteradas){
  try{
   $regra=Get-NetFirewallRule -Name $item.nome;Confirmar-RegraAutomatica $regra;$filtro=$regra | Get-NetFirewallPortFilter
   if($regra.Profile.ToString() -ne $item.perfil){throw 'O perfil da regra mudou durante o rollback.'}
   if(Mesmos-Valores $filtro.LocalPort @('Any')){continue}
   if(-not(Mesmos-Valores $filtro.LocalPort $portasBloqueadas)){throw 'Uma regra mudou durante o rollback.'}
   $filtro | Set-NetFirewallPortFilter -LocalPort Any | Out-Null
  }catch{$falhasRollback+=$_.Exception.Message}
 }
 if($backupCriado){
  try{$permitida=Get-NetFirewallRule -Name $nomeRegra -ErrorAction SilentlyContinue;if($permitida){Confirmar-Permissao $permitida $estado;Remove-NetFirewallRule -Name $nomeRegra}}catch{$falhasRollback+=$_.Exception.Message}
  if($falhasRollback.Count -eq 0){try{Remove-Item -LiteralPath $arquivoEstado}catch{$falhasRollback+=$_.Exception.Message}}
 }
 if($falhasRollback.Count){Write-Warning ('Rollback incompleto. Preserve o backup e use -Restaurar apos revisar: '+($falhasRollback -join '; '))}
 throw $erroOriginal
}
