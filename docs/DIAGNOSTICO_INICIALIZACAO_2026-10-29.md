# Diagnóstico da inicialização do LexManager

> **Registro histórico.** Este documento descreve uma etapa anterior e pode conter estados/comandos superados. Para uso atual, consulte o [índice da documentação](README.md) e o [README do projeto](../README.md).

Data da revisão: 29/10/2026.

## Resultado

A saída informada mostra que o servidor HTTP iniciou. As linhas `[BOOT]` identificam o arquivo executado e o endereço de diagnóstico. A mensagem `[NOTIFICAÇÕES] Resumo diário desativado` é um aviso previsto para a ausência de configuração de envio de e-mail; ela desliga o agendamento do resumo diário, sem encerrar o servidor.

No ambiente verificado, a API e o MySQL responderam normalmente. O recurso de notificações tem dois requisitos pendentes: configuração de e-mail e migração específica do banco.

## Causa confirmada do aviso

1. `backend/package.json` executa `tsx watch src/server.ts` no script `dev`.
2. `backend/src/server.ts` importa `dotenv/config`, que, nesta execução, lê `backend/.env`. O arquivo `backend/.env2`, aberto no editor, não é selecionado pelos scripts do projeto.
3. No `.env`, `EMAIL_FROM` e `RESEND_API_KEY` estão vazios; `SMTP_HOST`, `SMTP_USER` e `SMTP_PASSWORD` estão ausentes.
4. `emailConfigurado()`, em `backend/src/services/email.ts`, exige `EMAIL_FROM` e uma destas opções completas:
   - Resend: `RESEND_API_KEY`.
   - SMTP: `SMTP_HOST`, `SMTP_USER` e `SMTP_PASSWORD`.
5. Após iniciar a escuta HTTP, o servidor chama `iniciarNotificacoes()`. Como `NOTIFICACOES_ATIVAS` não está definido como `false` e `emailConfigurado()` retorna falso, o serviço imprime o aviso e retorna antes de consultar a estrutura do banco.

O `.env2` também tem os campos de remetente e credenciais de envio vazios. Apenas passar a carregar esse arquivo não resolveria o aviso.

Nenhuma senha, chave ou token é reproduzido neste relatório. A análise dos arquivos de ambiente registrou somente presença, ausência ou preenchimento dos campos.

## Segundo requisito pendente: migração de notificações

Consultas somente de leitura ao `information_schema` confirmaram a ausência de:

- `usuarios.notificacoes_email`;
- tabela `notificacoes_enviadas`.

Depois de configurar um provedor de e-mail, o serviço encontrará essa ausência e exibirá o aviso para aplicar a migração. O arquivo existente `database/migracao_notificacoes_2026.sql` adiciona esses dois objetos e faz verificações antes de criá-los.

Os endpoints `/api/v1/health` e `/api/v1/ready` podem responder normalmente nessa situação: o primeiro verifica a conexão e o segundo verifica uma lista de tabelas essenciais que não inclui a estrutura opcional das notificações. O comando `npm run diagnosticar` verifica os pré-requisitos do cadastro e também não cobre esses dois objetos.

## Como resolver, conforme o uso pretendido

### Desenvolvimento sem resumo diário

Adicione ao arquivo `backend/.env` e reinicie `npm run dev`:

```dotenv
NOTIFICACOES_ATIVAS=false
```

O sistema passará a informar que as notificações estão desligadas por configuração. Isso não configura envio de confirmação, recuperação de senha ou convites por e-mail.

### Uso com envio de e-mail

No `backend/.env`, preencha `EMAIL_FROM` e as credenciais válidas de um dos provedores aceitos pelo código. Para SMTP, configure também `SMTP_PORT` conforme o serviço; o padrão do projeto é 465. A existência dos campos habilita a configuração, mas não comprova que o provedor aceitará o envio.

Faça backup e aplique a migração específica `database/migracao_notificacoes_2026.sql` no banco usado pela aplicação. O script contém `USE lexmanager_express`; confira se esse é o banco indicado por `DB_NAME` antes de executá-lo. Reinicie o servidor após ajustar o ambiente.

As variáveis opcionais do resumo são:

```dotenv
NOTIFICACOES_ATIVAS=true
NOTIFICACOES_HORA=8
NOTIFICACOES_FIM_DE_SEMANA=false
```

O agendamento usa o horário local do processo do servidor. O código não configura o fuso por essas variáveis.

## Outras inconsistências encontradas

- `README.md` e `COMECE_AQUI.txt` orientam copiar `backend/.env.example`, mas esse arquivo não existe nesta cópia do projeto.
- `COMECE_AQUI.txt` orienta a instalação SQL antiga e uma migração isolada, enquanto o README orienta o instalador consolidado. As instruções antigas não abrangem todos os módulos atuais. Para o requisito diagnosticado aqui, há uma migração específica de notificações.
- O diagnóstico local pode declarar os pré-requisitos do cadastro corretos mesmo sem a migração de notificações. Esse resultado não valida todos os módulos.

## Validações realizadas

- `npm run typecheck`: aprovado.
- `npm run build`: aprovado, durante `npm run test:integracoes`.
- 28 testes TypeScript existentes do backend: aprovados após compilação temporária com TypeScript e execução pelo Node. O runner padrão `tsx` falhou neste ambiente restrito ao consultar o usuário do Windows (`uv_os_get_passwd`/`ENOMEM`); a compilação temporária foi removida ao terminar.
- 6 testes existentes de integrações: aprovados.
- 16 testes existentes de interface, cobrindo portal, acesso e administração: aprovados.
- Verificação de sintaxe de 33 arquivos JavaScript/MJS: aprovada.
- Referências locais `src`/`href` das páginas HTML: nenhuma referência a arquivo local ausente identificada pela varredura.
- `npm run diagnosticar`: conexão MySQL, tabelas/colunas verificadas pelo script e plano Individual ativo aprovados.
- `GET /api/v1/health`: HTTP 200, `status=ok`, `diagnostico=health-v4-validado`.
- `GET /api/v1/ready`: HTTP 200, `status=ok`.
- Colunas de controle de login `falhas_login`, `bloqueado_ate` e `mfa_ultimo_contador`: presentes.
- Estrutura de notificações: os dois objetos acima estão ausentes.

Não foram alterados os arquivos de ambiente nem o banco, e nenhum e-mail foi disparado. As validações não incluem uma navegação autenticada completa pelo navegador nem envio real por um provedor de e-mail.
