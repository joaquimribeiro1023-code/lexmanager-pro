# Correções de segurança — 7 de novembro de 2026

Implementação dos problemas selecionados na revisão de segurança. As correções estão no código local; esta entrega não publica uma instalação nem executa operações sobre o banco de uso.

| Problema | Implementação |
| --- | --- |
| Identidade TLS do MySQL | `backend/src/config/database.ts` e `backend/scripts/lib/ambiente.mjs` usam `rejectUnauthorized: true` e `verifyIdentity: true` quando `DB_SSL=true`. A CA configurada continua sendo carregada. |
| Script de preços fora da configuração segura | `backend/scripts/configurar-precos.mjs` usa a fábrica `conexaoBanco()`, incluindo TLS, CA e carregamento comum de ambiente/segredos. |
| Agenda de terceiros no resumo do estagiário | `backend/src/services/notificacoes.ts` exige que o estagiário seja responsável pelo processo, preservando também o escritório e o sigilo. |
| Reutilização de token após logout | `backend/src/routes/auth.ts` revoga a versão da sessão no banco antes de apagar o cookie. `backend/src/middleware/security.ts` compartilha a validação do JWT entre autenticação e logout. |
| SMTP oportunista em portas alternativas | `backend/src/services/email.ts` exige STARTTLS em todas as portas sem TLS implícito; porta 465 continua usando TLS desde a conexão. |
| Abuso de recuperação/ativação | `backend/src/services/limitesAutenticacao.ts` aplica cooldown e quota por conta usando as tabelas existentes. Pedidos novos preservam links anteriores; consumo final os revoga. SMTP ocorre depois de liberar a transação. |
| Bloqueio global causado por senhas erradas de terceiros | Falhas são limitadas por conta e origem, com atraso progressivo. O bloqueio global do segundo fator exige senha correta previamente comprovada. |
| Backup legível após cópia indevida | Backups Linux, Windows e snapshots de migração usam AES-256-GCM, chave dedicada separada e formato versionado. Restauração verifica a autenticação antes de importar/extrair. |

**Mudanças de comportamento**

O logout encerra **todas as sessões da conta**, usando o mecanismo de versão já existente. Essa escolha dispensa uma nova tabela/migração de sessões. O botão da navegação informa esse comportamento. Cookie ausente, expirado ou já revogado pode ser limpo de forma idempotente; repetir logout com um token antigo não encerra um login posterior. Falha do banco não é anunciada como revogação bem-sucedida e não apaga o cookie antes da confirmação.

Recuperação e reenvio têm cooldown de dois minutos e limite de cinco reservas por hora por conta, somando as duas famílias de tokens e contando também reservas já usadas. O limite por IP existente permanece. Leituras atuais do InnoDB, sob bloqueio do usuário, impedem que instâncias concorrentes reutilizem uma visão antiga da quota. Falha de entrega invalida somente o token daquela tentativa. Os links anteriores permanecem utilizáveis até o consumo final ou o vencimento.

Login aceita até cinco falhas por conta/origem em quinze minutos, com estado compartilhado na auditoria. A origem é armazenada como HMAC, sem registrar senha, e-mail ou IP em claro nesses eventos. Senhas incorretas recebem atraso progressivo de até um segundo após liberar a conexão. Senhas erradas de outra origem deixam de provocar bloqueio global do titular. Uma origem compartilhada, como NAT, continua sujeita ao limite por origem; essa política não representa imunidade a ataques distribuídos. Dez erros de MFA após comprovar a senha preservam a proteção global de quinze minutos para o segundo fator.

O TLS do banco precisa estar efetivamente habilitado com `DB_SSL=true`. `DB_HOST` deve corresponder ao certificado e `DB_SSL_CA_FILE` deve apontar à CA exigida pelo provedor, quando aplicável. Adicionar a validação de identidade não habilita TLS em um servidor MySQL que não esteja preparado para isso. O SMTP falha antes de transmitir credenciais/conteúdo quando não consegue estabelecer o transporte seguro.

**Preparação da chave de backup**

Novos backups exigem `BACKUP_ENCRYPTION_KEY_FILE`. A chave operacional não foi gerada automaticamente, para que seu local de guarda e sua cópia de recuperação sejam definidos pelo operador. Sem chave válida, a criação falha antes de parar o serviço ou iniciar um dump.

Na raiz do projeto, um exemplo Windows é:

```powershell
node backend/scripts/backup-crypto.mjs gerar-chave C:/LexManager-Chaves/backup.key
```

Depois, configure no arquivo de ambiente usado pelos scripts:

```dotenv
BACKUP_ENCRYPTION_KEY_FILE=C:/LexManager-Chaves/backup.key
```

Escolha um diretório dedicado acessível pela conta que executa o backup. A CLI cria uma chave nova, recusa substituir uma existente e não imprime seu valor. Ela restringe permissões de diretórios novos e do arquivo; um diretório pai existente precisa estar protegido e não tem sua ACL alterada por efeito colateral. A chave deve ficar fora dos backups, de `deploy/secrets` e do frontend. Guarde uma cópia separada: perder a chave impede recuperar os backups protegidos por ela.

Por padrão, os scripts carregam `backend/.env`; outro arquivo depende de `DOTENV_CONFIG_PATH`. No Linux, configure a variável no ambiente do processo do host ou na unidade systemd. `production.env` não é executado como shell. O exemplo da unidade systemd foi atualizado. Linux exige Node 24 no host para a CLI de criptografia.

Os backups antigos continuam presentes e não foram convertidos. Sua restauração exige `-PermitirLegado` no PowerShell ou `--permitir-legado` nos scripts Linux e na verificação de snapshots. Os detalhes de uso, permissões e restauração estão em [Backups criptografados](BACKUPS_CRIPTOGRAFADOS.md) e no [guia de deploy](DEPLOY_PRODUCAO.md).

**Verificação realizada**

| Verificação | Resultado |
| --- | --- |
| `npm run check` — TypeScript e compilação dos testes/aplicação | Aprovados |
| Testes da aplicação | 261 testes: 257 aprovados, 2 falharam e 2 ignorados |
| Causa das duas falhas | Ausência de `database/lexmanager_completo_2026.sql`, já constatada antes das correções; leitura do instalador e comparação do manifesto de esquema |
| `npm run test:deploy`, separado porque `check` interrompe nas falhas anteriores | 12 testes aprovados |
| `npm run build`, após a integração final | Aprovado |
| Verificador de publicação | 287 arquivos verificados, sem ocorrência dos padrões cobertos; modo sem índice Git |
| Sintaxe de scripts, fixtures E2E e navegação alterados | 11 arquivos aprovados com `node --check` |
| Testes TLS MySQL | Conexões locais reais aceitam certificado do hostname correto e recusam certificado confiável de outro hostname, na API e nos scripts |
| Testes SMTP | STARTTLS real com CA efêmera; servidor sem STARTTLS recusado antes de AUTH/DATA; recusas de autenticação e entrega continuam propagadas |
| Testes de autorização do resumo | Consultas reais de agenda executadas em SQLite com dados fictícios, cobrindo papel, escritório, responsabilidade e sigilo |
| Testes de autenticação | Replay de logout, idempotência, falha de banco, cooldown concorrente, quota por conta, preservação de links, falha de entrega sem lock retido e limites de senha/MFA |
| Testes de criptografia | Roundtrip binário/vazio, nonces distintos, chave errada, adulteração, truncamento, tipo errado, preservação de destino e ausência de saída legível em falhas |
| Scripts PowerShell | Sintaxe e verificações de caminhos/junctions e opções TLS aprovadas |

Os certificados e chaves dos testes são efêmeros e usam dados fictícios. Não houve envio externo de e-mail, criação de backup operacional ou restauração do banco de uso. As fixtures E2E foram ajustadas ao cooldown, à preservação dos links e ao SMTP seguro, mas a suíte E2E com MySQL não foi executada nesta entrega.

A pasta `database` continua ausente. Os testes de migração não foram removidos nem marcados como aprovados para ocultar essa falta. É necessário recuperar os SQL corretos antes de repetir a verificação completa das migrações e os E2E em banco descartável. Bash/Docker também não estão executáveis neste ambiente Windows; o fluxo completo Linux precisa de homologação no servidor, incluindo retenção, agendamento e restauração com a chave guardada pela operação.

Os valores de `.env`/`.env2`, as credenciais e as chaves existentes não foram substituídos. A configuração de desenvolvimento e o acesso do banco devem ser avaliados separadamente antes de publicar uma instalação com dados reais.
