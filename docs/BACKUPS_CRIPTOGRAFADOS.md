# Backups criptografados

Novos backups operacionais Linux/Windows e snapshots de migração usam AES-256-GCM. O formato inclui nonce aleatório por arquivo, autenticação do conteúdo e identificação do tipo de arquivo. Os manifestos SHA-256 continuam detectando corrupção; a autenticação criptográfica independe deles.

O formato autentica cada arquivo e seu tipo. Não fornece proteção contra replay de um snapshot válido antigo nem contra recombinação de arquivos válidos do mesmo tipo entre snapshots por quem controla também os manifestos. Mantenha o destino protegido e confira a data e a consistência da restauração na homologação.

O Linux precisa de Node.js 24 no host, além das ferramentas já usadas pelo deploy. Windows usa o Node já necessário aos scripts. Não é necessário instalar dependências adicionais para a criptografia.

## Preparar a chave uma vez

Escolha um diretório dedicado fora do repositório, dos diretórios de backup e de `deploy/secrets`. A chave não pode ser incluída nos arquivos que ela protege. Os comandos abaixo são exemplos para o operador executar; a atualização do código não gera nem troca uma chave automaticamente.

No Windows, a partir da raiz do projeto:

```powershell
node backend/scripts/backup-crypto.mjs gerar-chave C:/LexManager-Chaves/backup.key
```

No Linux:

```bash
node backend/scripts/backup-crypto.mjs gerar-chave /opt/lexmanager-chaves/backup.key
```

O comando cria arquivo novo e recusa substituir uma chave existente. Um diretório dedicado novo recebe permissões restritas. Se o diretório já existir, ele precisa estar protegido; o comando não altera a ACL de um diretório amplo por efeito colateral. A chave Windows recebe ACL explícita para operador e SYSTEM; em Linux o arquivo deve ter modo `0600` e o diretório dedicado `0700`. Arquivos com permissões amplas são recusados.

Guarde uma cópia de recuperação da chave em local separado, com acesso controlado. Perder a chave impede a restauração. Trocar a variável para uma chave nova não recriptografa os backups antigos, que continuam exigindo a chave original.

## Configuração

No arquivo de ambiente efetivamente carregado pelos scripts Windows/snapshots:

```dotenv
BACKUP_ENCRYPTION_KEY_FILE=C:/LexManager-Chaves/backup.key
```

No Linux, os scripts Bash não executam `production.env` como código. Exporte a variável no ambiente do operador ou configure-a no serviço systemd que executa o backup:

```bash
export BACKUP_ENCRYPTION_KEY_FILE=/opt/lexmanager-chaves/backup.key
```

Somente o caminho é configurado; o valor secreto não deve aparecer na linha de comando. Os scripts verificam a existência, o formato e a separação da chave antes de parar o serviço ou iniciar o dump.

## Backup e restauração operacional

Os comandos de criação continuam iguais, após configurar a variável:

```powershell
powershell.exe -NoProfile -File scripts/backup_local.ps1 -Destino C:/LexManager-Backups
```

```bash
bash deploy/backup.sh /srv/lexmanager-backups
```

No Windows, apenas arquivos `.zip.enc` entram no snapshot final `LexManagerBackupV2`. O dump e o ZIP intermediários ficam em diretório temporário com ACL restrita e são removidos após cifrar. No Linux, dump, documentos e segredos são comprimidos e cifrados em streaming, sem gravar as cópias intermediárias em claro. A chave de backup não pode residir em `deploy/secrets`, pois essa pasta faz parte do backup operacional.

Para restaurar um backup novo:

```powershell
powershell.exe -NoProfile -File scripts/restaurar_backup.ps1 -Pasta C:/LexManager-Backups/lexmanager_AAAAMMDD_HHMMSS_MMM
```

```bash
bash deploy/restore.sh /srv/lexmanager-backups/lexmanager_AAAAMMDD_HHMMSS lexmanager_restore_conferencia
```

A restauração autentica os arquivos cifrados antes de criar/importar o banco ou extrair documentos. Conteúdo parcialmente decifrado fica somente no estágio privado e nunca é publicado se a autenticação falhar. A restauração continua exigindo banco e diretório novos e mantém as validações de caminhos e links. O banco usado pela aplicação não é substituído.

Backups antigos não foram apagados ou convertidos. Para uma restauração deliberada do formato antigo, acrescente `-PermitirLegado` no Windows ou `--permitir-legado` no Linux. Essa opção reconhece que o arquivo antigo não oferece autenticação criptográfica. Depois de conferir o ambiente, crie um backup novo criptografado.

## Snapshots de migração

Dentro de `backend`, com a mesma variável configurada:

```powershell
npm.cmd run backup:migracao
npm.cmd run backup:verificar -- --ultimo
```

O snapshot novo é `banco.sql.gz.enc`. A verificação exige autenticação antes de carregar/importar o SQL em um banco separado de teste. Para selecionar um snapshot antigo de propósito, use `npm.cmd run backup:verificar -- --pasta CAMINHO --permitir-legado`. O snapshot não substitui o backup operacional de documentos e chaves da aplicação.

## Conferência antes do uso real

Os testes automatizados cobrem roundtrip binário e vazio, chave incorreta, adulteração, truncamento, tipo de arquivo incorreto, preservação de arquivos existentes e ausência de saída em claro quando há erro. Também validam sintaxe dos scripts PowerShell e preservação das opções TLS do MySQL.

O operador ainda precisa homologar um backup e uma restauração completos no sistema operacional de destino, usando banco descartável e conferindo documentos, permissões, retenção e disponibilidade da chave na conta que executa o agendamento. A implantação do código não valida Docker/Bash nem o MySQL real automaticamente.
