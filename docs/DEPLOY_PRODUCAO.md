# Publicação e operação do LexManager

Esta entrega prepara uma instalação em um servidor Linux com Docker Engine e Compose v2. Não contrata hospedagem, registra domínio, altera DNS, envia e-mails ou publica o banco local. O frontend e a API são servidos juntos pelo Express; publicar somente a pasta `frontend` não entrega o sistema completo.

## Componentes entregues

`compose.yaml` executa MySQL 8.4, a migração versionada, ClamAV 1.4, a aplicação com Node 24 e Caddy 2. As séries foram escolhidas para atualização de correções dentro da mesma série. Em cada homologação, registre os digests das imagens aprovadas e mantenha-os na sua configuração de release; tags de série podem receber atualizações. Use versões Node com suporte LTS, conforme o [calendário oficial](https://nodejs.org/en/about/previous-releases).

Só o proxy publica portas no host: 80 e 443 TCP, 443 UDP. Banco e scanner não publicam portas. A aplicação usa o usuário Linux `node`, sistema de arquivos da imagem somente para leitura e conta MySQL `lexmanager_app` com `SELECT`, `INSERT`, `UPDATE`, `DELETE`. A conta de manutenção usa o segredo administrativo separado; a conta de backup tem leitura, visualização, triggers e eventos. O app nunca recebe o segredo root.

Os volumes nomeados guardam MySQL, documentos privados, assinaturas do antivírus e certificados/configuração do proxy. `STORAGE_DIR=/app/backend/arquivos_privados` aponta para o volume de documentos. Não coloque esse diretório no servidor público de arquivos.

## Informações que o responsável precisa fornecer

- Um servidor e domínio sob seu controle, com DNS apontando para ele, portas 80/443 liberadas e firewall sem exposição de MySQL ou ClamAV.
- Remetente e provedor de e-mail funcionais: SMTP completo ou Resend com domínio/remetente autorizado.
- Dados reais da operação nas variáveis legais; o backend renderiza os Termos/Privacidade e o preflight de produção recusa configuração incompleta. Não há identidade comercial fictícia preenchida automaticamente.
- Política de cópia externa, retenção e recuperação. A máquina precisa comportar app, MySQL e scanner. A [documentação ClamAV](https://docs.clamav.net/manual/Installing/Docker.html) recomenda reservar ao menos 3 GiB para o scanner, preferencialmente 4 GiB, além da memória dos demais serviços.
- Credenciais DataJud e Mercado Pago somente se esses módulos forem utilizados. Cobrança também exige planos/preços e webhooks homologados; ausência desses serviços não é substituída por dados inventados.

## Preparar sem publicar

Na raiz do projeto, execute com Node instalado:

```powershell
node deploy/setup.mjs
node --test deploy/tests/deployment.test.mjs
```

O setup cria `deploy/production.env` e dez arquivos em `deploy/secrets`. Não sobrescreve arquivos existentes. Gera senhas MySQL, JWT e chave de criptografia MFA aleatórias; os arquivos de provedores externos começam vazios. Não execute novamente para tentar trocar credenciais do banco: depois da primeira instalação, as senhas precisam ser alteradas também no MySQL em procedimento próprio.

Preencha no `production.env`: `LEX_DOMAIN` (somente hostname), `ACME_EMAIL`, `APP_PUBLIC_URL` (a origem HTTPS desse mesmo hostname), `EMAIL_FROM` e, se usar SMTP, `SMTP_HOST`, `SMTP_USER`, `SMTP_PORT`. A senha fica em `deploy/secrets/smtp_password.txt`; alternativamente, preencha `resend_api_key.txt`. Deixe vazios os arquivos de integrações não utilizadas. Nenhuma senha ou token deve entrar no `production.env`.

As páginas legais são preenchidas com `OPERADOR_NOME`, `OPERADOR_DOCUMENTO`, `OPERADOR_CIDADE`, `CONTATO_EMAIL`, `PRIVACIDADE_RESPONSAVEL`, `PRIVACIDADE_EMAIL`, `BACKUP_RETENCAO_DIAS` e `TERMOS_VERSAO`. Informe dados verdadeiros e revise os textos aplicáveis à sua operação; não substitua isso por marcas/números fictícios. `COBRANCA_CONCILIACAO_ATIVA=false` mantém a conciliação adiada enquanto empresa, conta do gateway e preços reais não estiverem definidos.

O Compose fixa `NODE_ENV=production`, `DEV_AUTO_VERIFY_EMAIL=false`, `TRUST_PROXY=1`, porta interna 3001 e conexões ao banco privado. O valor de proxy corresponde a exatamente um Caddy na frente do app; não exponha a aplicação diretamente nem acrescente outro proxy sem revisar essa topologia.

Compose monta os segredos individualmente e o entrypoint os lê antes de importar a aplicação. A pasta de segredos usa permissão `0700` no Linux; seus arquivos são legíveis dentro do contêiner sem executar o app como root. **Preserve essa proteção da pasta**: o remapeamento `uid/gid/mode` de segredos baseados em arquivo não é implementado no Compose local, conforme as [regras de serviços](https://docs.docker.com/reference/compose-file/services/#secrets). No Windows, restrinja a ACL de `deploy/secrets` à conta operadora e administradores autorizados antes de armazenar credenciais reais. Segredos Compose são arquivos locais protegidos, não um cofre criptografado.

O `.dockerignore` usa uma lista permitida de fontes: `.env`, `.env2`, segredos, documentos, backups, logs e chaves locais não entram no contexto/imagem. Transfira o código e os segredos separadamente por canal protegido; não inclua o `.env` de desenvolvimento.

## Instalação em banco novo

Depois de preencher os dados e transferir ao servidor Linux:

```bash
docker compose --env-file deploy/production.env config --quiet
docker compose --env-file deploy/production.env build
docker compose --env-file deploy/production.env up -d
docker compose --env-file deploy/production.env ps -a
docker compose --env-file deploy/production.env logs --tail=100 migrate app clamav
```

O bootstrap MySQL cria somente banco e contas em um volume inicialmente vazio. O serviço `migrate` executa `scripts/migrar.mjs --instalar`; o app aguarda essa conclusão e a saúde funcional do scanner. O [Compose aguarda dependências saudáveis](https://docs.docker.com/compose/how-tos/startup-order/); isso cobre a inicialização, sem substituir monitoramento contínuo.

Uma base já existente sem histórico não é tratada como instalação nova. Faça backup, use a seleção explícita do runner e confira o status. O runner pode ser chamado com o serviço de manutenção:

```bash
docker compose --env-file deploy/production.env run --rm --no-deps migrate scripts/migrar.mjs --status
# Escolha explicitamente os arquivos adequados ao esquema existente, após backup:
docker compose --env-file deploy/production.env run --rm --no-deps migrate scripts/migrar.mjs --arquivo migracao_notificacoes_2026.sql --arquivo migracao_mfa_recuperacao_2026.sql --arquivo migracao_cobranca_periodos_2026.sql --arquivo migracao_autocadastro_cliente_2026.sql
```

O serviço MySQL fica privado, sem porta host. Uma migração de dados do computador atual exige exportação/importação planejada, validação das chaves de criptografia e preservação dos documentos; `up` não transfere dados antigos automaticamente. Nunca use `down -v` numa instalação com dados a preservar: esse comando elimina os volumes nomeados.

O Caddy solicita e renova o certificado do hostname configurado e redireciona HTTP para HTTPS quando DNS/portas estão corretos, conforme sua [documentação HTTPS](https://caddyserver.com/docs/automatic-https). O acesso público ocorre apenas depois da saúde do app. Isso não confirma entrega de e-mail, preços comerciais ou acesso entre escritórios.

## Homologação antes de receber clientes

1. Verifique `/api/v1/health` e `/api/v1/ready` pelo domínio HTTPS e confirme cookies `Secure` no navegador.
2. Execute cadastro, confirmação por e-mail real, login, recuperação de senha e MFA com recuperação. Confira que o usuário sem confirmação não consegue entrar.
3. Crie dois escritórios de teste e confira, com perfis diferentes, negações de leitura/escrita/download de dados do outro escritório. Teste sigilo e portal do cliente.
4. Envie um arquivo benigno permitido, baixe-o, confira hash/conteúdo e confirme persistência após recriar apenas o contêiner do app. Valide rejeição do arquivo padrão de teste antivírus em ambiente de homologação.
5. Execute backup e restaure em banco novo; compare contagens, documentos e chaves. Teste recuperação numa cópia isolada antes de qualquer troca do banco em uso.
6. Homologue módulos externos efetivamente contratados, incluindo valores de plano, vencimento e eventos assinados do gateway. Não considere testes com mocks prova de liquidação real.

## Backup consistente no Linux

Os novos backups usam criptografia autenticada e exigem Node 24 também no host.
Prepare uma chave dedicada fora de `deploy/secrets` e das pastas de backup e exporte
`BACKUP_ENCRYPTION_KEY_FILE` antes de executar os comandos abaixo. A chave não é
incluída no backup: guarde uma cópia separada. Veja o passo a passo em
[Backups criptografados](BACKUPS_CRIPTOGRAFADOS.md).

```bash
bash deploy/backup.sh /var/backups/lexmanager
```

O script impede execução simultânea, para apenas o serviço Compose `app`, gera dump e arquivo dos documentos com o app parado e o reinicia em `trap` mesmo quando há falha. Há indisponibilidade curta durante a cópia. A consistência pressupõe uma única instância e ausência de outros escritores diretos no banco ou volume; se houver outros serviços, eles também precisam entrar no procedimento de manutenção.

A pasta final só é publicada após dump, documentos, criptografia autenticada e hashes concluídos. `_temporarios` fica excluído. `secrets.tar.gz.enc` preserva configuração e chaves JWT/MFA: **o backup contém segredos e documentos de clientes cifrados**. Mantenha acesso restrito e a chave de backup separada. O dump é do esquema aplicativo; não inclui contas MySQL nem rotinas de administração externas.

`BACKUP_RETENCAO_DIAS` no `production.env` define a idade máxima das cópias, padrão 30 dias. O leitor aceita uma única linha `BACKUP_RETENCAO_DIAS=N`, sem executar esse arquivo como código. `LEX_BACKUP_KEEP` é um limite máximo adicional de quantidade, padrão 30; ele não preserva cópias além do prazo. A rotação, executada após backup bem-sucedido, só remove diretórios diretos com nome e marcador do formato criado pelo próprio script. Pastas `.incomplete_*` são preservadas para diagnóstico e nunca contam como cópias válidas; a operação precisa eliminá-las de modo seguro após tratar a falha. Uma rotina que deixou de executar não comprova retenção: monitore falhas e idade das cópias.

Para cópia externa opcional, disponibilize previamente um volume externo criptografado e exporte, por exemplo:

```bash
export LEX_BACKUP_OFFSITE_MOUNT=/mnt/backup-externo
export LEX_BACKUP_OFFSITE_DIR=/mnt/backup-externo/lexmanager
bash deploy/backup.sh /var/backups/lexmanager
```

O script verifica o ponto montado, hashes e aplica a mesma rotação nas cópias geradas nesse destino. Esse destino precisa representar outra mídia/localidade conforme sua política; ele não compra nem configura serviço de nuvem. Outras cópias ou snapshots no destino precisam de política própria coerente. Falha nessa cópia faz a rotina terminar com erro, preservando a cópia local e retomando o app.

`deploy/systemd/lexmanager-backup.service.example` e o timer entregam rotina diária, inclusive compensação de execução perdida. Ajuste os caminhos reais, instale a unidade como `lexmanager-backup.service` e habilite o timer no servidor. Isso exige privilégios de administração do servidor e deve ser feito somente depois de testar o comando manual. Acesso ao Docker equivale a privilégio administrativo; proteja a conta que executa a rotina.

## Restaurar sem sobrescrever produção

```bash
bash deploy/restore.sh /var/backups/lexmanager/lexmanager_AAAAMMDD_HHMMSS lexmanager_restore_conferencia
```

O script verifica hashes e autentica a criptografia antes de importar, recusa caminhos inseguros/links nos arquivos, cria banco novo e diretório novo e importa a cópia neles. Use a mesma `BACKUP_ENCRYPTION_KEY_FILE` da criação. Backups antigos sem criptografia exigem a opção explícita `--permitir-legado`. Não remove bancos nem troca a configuração do app. Se a importação falhar, o banco parcial de conferência fica preservado para diagnóstico. Segredos não são substituídos automaticamente. Para uma recuperação real, homologue a cópia, restaure chaves preservadas em canal protegido e planeje separadamente a troca de configuração/volumes.

## Backup local no Windows

Os scripts `scripts/backup_local.ps1`, `restaurar_backup.ps1` e `agendar_backup.ps1` atendem instalação local, não os volumes Linux do Compose. A rotina local lê `backend/.env` ou `DOTENV_CONFIG_PATH`; não exibe senhas. Use `BACKUP_DB_USER` e `BACKUP_DB_PASSWORD`/`BACKUP_DB_PASSWORD_FILE` para uma conta de backup própria. Para restaurar, configure separadamente `RESTORE_DB_USER` e sua senha/arquivo com permissão de criar o banco de conferência.

Configure também `BACKUP_ENCRYPTION_KEY_FILE` apontando para uma chave dedicada,
fora dos snapshots e de `deploy/secrets`. Os novos ZIPs são cifrados; a restauração
verifica a autenticidade antes de usar o conteúdo. O formato antigo exige
`-PermitirLegado`. A geração da chave e os exemplos completos estão em
[Backups criptografados](BACKUPS_CRIPTOGRAFADOS.md).

```powershell
# Encerre npm run dev antes; um serviço Windows conhecido pode ser informado:
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup_local.ps1 -ServicoWindows NOME_DO_SERVICO
# Sem serviço, execute com a aplicação parada:
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup_local.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/agendar_backup.ps1 -Hora 02:00 -ServicoWindows NOME_DO_SERVICO
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/restaurar_backup.ps1 -Pasta CAMINHO_DA_COPIA
```

O backup recusa execução com a porta do app escutando por padrão. `-PermitirOnline` exige decisão explícita e marca a cópia sem garantia de consistência. A rotação aplica `BACKUP_RETENCAO_DIAS` (padrão 30) e `-Manter` como limite máximo de quantidade. O script para/retoma somente o serviço exato informado, sem encerrar processos alheios. O agendamento usa S4U e dispensa sessão interativa/senha, mas precisa direito de logon em lote e permissões locais; não acessa EFS/compartilhamentos via credenciais Windows, conforme a [documentação Microsoft](https://learn.microsoft.com/en-us/windows/win32/taskschd/principal-logontype). Confira `LastTaskResult` após o primeiro horário. Não foi instalado agendamento nesta máquina.

A restauração agora exige pasta e banco novos. `-Recriar` é recusado. Não há remoção de pasta de documentos fornecida pelo operador. A limpeza de temporários e rotação valida diretórios, nomes, limites e junctions antes da remoção. Guarde também as chaves JWT/MFA num backup protegido separado; a rotina Windows não copia automaticamente o `.env` inteiro.

## Monitoramento e atualização

```bash
bash deploy/check-health.sh https://DOMINIO_REAL
docker compose --env-file deploy/production.env ps -a
docker compose --env-file deploy/production.env logs --tail=100 app db proxy clamav
```

O script HTTPS retorna erro e registra a falha no journal/syslog; `LEX_HEALTH_ALERT_HOOK` permite apontar um executável próprio de alertas. Os exemplos systemd `lexmanager-health.*` verificam a cada cinco minutos após ajuste do domínio. Os contêineres têm healthchecks, política de reinício ao encerrar e rotação de logs; contêiner apenas `unhealthy` não é reiniciado automaticamente por essa política. Configure o canal real de alertas e monitore espaço de disco, falhas de backup, idade da cópia externa, certificados e atualização do scanner. Nunca coloque tokens de acesso em logs públicos.

Antes de atualizar: faça e teste backup, valide release numa cópia, execute migrações explícitas e confira logs/readiness. Uma migração MySQL pode fazer commit de DDL antes de falhar; regressão da imagem não desfaz esquema nem dados. O plano de recuperação precisa considerar aplicação, banco, documentos e chaves juntos.

## O que foi validado nesta entrega

Testes locais cobrem leitura de segredos sem vazamento em mensagens, geração idempotente de chaves e proteção de caminhos/parse dos scripts PowerShell. Docker e Bash não estavam disponíveis no ambiente Windows desta revisão: build da imagem, validação Compose, boot do stack, emissão de certificado, operação real do ClamAV, backup/restauração Linux e permissões do agendamento S4U precisam ser executados na homologação. Nenhuma infraestrutura foi provisionada ou publicada por esta entrega.
