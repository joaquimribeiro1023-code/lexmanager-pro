# Relatório de revisão v3 — LexManager

> **Registro histórico.** Este documento descreve uma etapa anterior e pode conter estados/comandos superados. Para uso atual, consulte o [índice da documentação](README.md) e o [README do projeto](../README.md).

**Escopo:** backend (TypeScript/Express), frontend, esquema MySQL, migrações, documentação de negócio e regras (RN).
**Base:** pacote `LexManager_Health_Validado` recebido.

## 1. Ações urgentes (fora do código)

1. **Rotacione os segredos.** O zip recebido ainda continha `backend/.env` com valores preenchidos. O relatório anterior dizia que ele havia sido removido, e isso não era verdade. Nesta revisão ele foi excluído do pacote entregue. Trocar: `JWT_SECRET`, senha do `DB_PASSWORD` (e o usuário `DB_USER=root`, que deve virar um usuário de privilégio mínimo), `ADMIN_SENHA`, a chave do Resend e a chave do DataJud, se existir.
2. **Atenção ao `MFA_ENCRYPTION_KEY`:** trocá-la inutiliza os segredos TOTP já cifrados. Todos os usuários com MFA precisarão ser reconfigurados (use `POST /usuarios/:id/resetar-mfa`, implementado nesta revisão).
3. **Pacote:** ao compartilhar código, nunca inclua `.env`. O `.gitignore` já cobre, mas o zip foi montado manualmente.

## 2. Modelo de negócio — o que está certo e o que não bate

**Coerente:**
- Escritório como contratante e unidade de isolamento (tenant); cliente final entra por convite, sem cobrança direta e sem ocupar licença interna. O código respeita isso (`max_usuarios` conta só colaboradores).
- Separação entre financeiro do escritório (honorários, despesas) e cobrança SaaS do fornecedor (RN-009).
- Sem remuneração atrelada ao êxito da causa e sem marketplace.
- Cobrança só ativa após pagamento aprovado conciliado com o provedor, não pela mera autorização.

**Não bate com o código / pendente de decisão:**

| Tema | Situação | Recomendação |
|---|---|---|
| Limite de processos ativos (200/1.000/5.000) | Descrito no modelo, **inexistente no código** | Implementado nesta revisão via `planos.max_processos_ativos`. Está **NULL** (sem limite). Defina os valores após validação: `UPDATE planos SET max_processos_ativos=200 WHERE nome='Individual';` |
| Colaboradores do plano Empresarial | Documento: até **30**; seed: **100** | Escolher um valor e alinhar seed e documento |
| Plano padrão do `criar-admin` | CLI cria escritório no plano **Profissional**; cadastro público usa **Individual** | Unificar; hoje são dois critérios para o mesmo cenário |
| Preços | Todos **R$ 0,00** (placeholder) | Sem preço, `/cobranca/assinar` retorna 422 — comportamento correto |
| Trial de 14 dias | O bloqueio é efetivo: o middleware recusa alterações quando `data_fim` passa. O status continua `TRIAL` (rótulo), sem transição automática | Aceitável; se quiser rótulo "EXPIRADO", criar job diário |
| E-mail único global | `usuarios.email` é UNIQUE no banco inteiro | Um advogado não pode atuar em dois escritórios com o mesmo e-mail. Decisão de produto |
| Sigilo x portal | Antes, processos sigilosos apareciam ao cliente | Agora ficam fora do portal (RN-023). Confirmar com o piloto |
| Exportação de dados (portabilidade/LGPD) | Implementada em `GET /administracao/exportar` (JSON, ADMIN, 3 por hora). Arquivos binários continuam por download individual | Validar formato com o escritório piloto |
| Número CNJ | `processos.numero` aceita qualquer texto de até 50 caracteres | Validar formato CNJ (20 dígitos) ao menos como aviso |

## 3. Correções de segurança aplicadas

| Severidade | Achado | Correção |
|---|---|---|
| Alta | `.env` com segredos dentro do zip | Excluído do pacote entregue; rotação recomendada (seção 1) |
| Alta | Link de confirmação devolvido na resposta pública de `/cadastro` quando o e-mail não estava configurado fora de produção — qualquer pessoa confirmava contas de e-mails alheios | `linkDevPermitido()`: só para `NODE_ENV=development` **e** acesso local |
| Alta | Estagiário enxergava documentos de qualquer processo não sigiloso, inclusive os que não são seus | Escopo igual ao de processos (responsável); documento sem processo não é visível nem enviável por estagiário |
| Média | Processos sigilosos vazavam para o portal do cliente (`/resumo`, `/processos/:id`, compromissos, documentos, download) | Filtro `sigilo=0` em todas as consultas do portal |
| Média | `/cadastro` revelava se um e-mail já tinha conta (409 "Já existe um registro…") | Resposta idêntica para conta nova e existente; corrida tratada com a mesma resposta |
| Média | Senha de 72 bytes não aplicada em `/cadastro`, `/usuarios` POST e `PATCH /auth/senha` (o bcrypt ignora o excedente) | `senhaSegura` em todos os pontos |
| Média | Auditoria podia ser alterada/apagada pela conta da aplicação | Triggers `BEFORE UPDATE/DELETE` na migração v3 e revogação recomendada |
| Média | `LIKE` com `%` e `_` digitados pelo usuário alterava a busca | `escapeLike()` em CRUD e usuários |
| Baixa | Cliente inativo podia ser editado pela API | `UPDATE … AND ativo=1` para clientes |
| Baixa | Relatório anterior afirmava existir rota de reenvio de confirmação | A rota **não existia**; o frontend chamava um endpoint inexistente. Agora existe |

**Pendências de segurança restantes:**
- `/esqueci-senha` e `/reenviar-confirmacao` respondem de forma idêntica, mas levam mais tempo quando a conta existe (escrevem no banco). Diferença pequena e mensurável; mitigada pelo rate limit.
- Autenticação de dois fatores: só TOTP. Se o único administrador perder o MFA e o acesso ao e-mail, não há recuperação automática (exige intervenção do suporte).
- Bloqueio de conta: 10 falhas seguidas bloqueiam por 15 minutos. Um atacante pode manter a conta bloqueada por negação de serviço; aceitável para o MVP, mas monitorar.

## 4. Funções implementadas nesta revisão

| Função | Onde | Observação |
|---|---|---|
| Reenvio de confirmação de e-mail | `POST /auth/reenviar-confirmacao` | Chamada pela tela existente; faltava no servidor |
| Recuperação de senha | `POST /auth/esqueci-senha`, `POST /auth/redefinir-senha` | Token de uso único, 1 h, hash no banco; invalida sessões |
| Telas de recuperação | `esqueci-senha.html`, `redefinir-senha.html`, link no login | Sem script inline (CSP) |
| Reset de MFA pelo administrador | `POST /usuarios/:id/resetar-mfa` | Não permite resetar o próprio MFA |
| Cancelamento de assinatura | `POST /cobranca/cancelar` (ADMIN) | Cancela no Mercado Pago e reconcilia |
| Carência após pagamento recusado | Webhook de fatura | 5 dias antes do bloqueio (RN-011) |
| Ativação quando a fatura chega antes da autorização | Webhook de preapproval | Antes, o acesso podia nunca ser liberado por ordem de webhooks |
| Prorrogação ao dia útil seguinte | `calcularPrevisao` (CPC art. 224 §1º) | Habilitada por padrão; pode ser desligada na entrada |
| Exclusão de documento (LGPD) | `DELETE /documentos/:id` (ADMIN) | Remove registro e arquivo; auditada |
| Limite de processos ativos | CRUD de processos | Coluna nula = sem limite |
| Bloqueio de conta no login | `POST /auth/login` | 10 falhas seguidas = 15 min de bloqueio; resposta idêntica a senha errada; tempo de resposta uniforme para e-mail inexistente |
| Anti-reuso de código TOTP | `contadorMfa` + `usuarios.mfa_ultimo_contador` | Um código só entra uma vez, mesmo dentro da janela de 90 s |
| Travamento do limite de processos | `gravarAuditado` com `SELECT … FOR UPDATE` no escritório | Duas criações simultâneas não ultrapassam o limite |
| Exportação de dados (LGPD) | `GET /administracao/exportar` | JSON sem hashes, segredos ou tokens; auditado |
| Lista de prontidão dinâmica | `GET /api/v1/ready` | Antes exigia contagem fixa (16) e não incluía `convites_clientes` |

## 5. Verificações executadas

- `npm run typecheck` — aprovado (antes e depois das alterações).
- `npm test` — **16/16** aprovados (7 originais + 9 novos: prazos com prorrogação, feriados, recesso, LIKE e contador TOTP).
- `npm run test:portal`, `test:acesso`, `test:administracao` — 10/10, 3/3 e 3/3 aprovados.
- `npm run build` — aprovado; `dist/` regenerado.
- `node --check` nos scripts novos do frontend — aprovado; nenhuma tela nova usa script inline.

## 6. O que **não** foi validado

- **Nenhum teste contra MySQL.** Bloqueio de conta, anti-reuso TOTP, travamento de processos e exportação dependem de banco e não foram executados. O ambiente não tem servidor de banco e a rede está desligada. As migrações (`migracao_revisao_v3.sql` e a seed de `lexmanager_express.sql`), as novas consultas e as transações ainda precisam ser executadas numa cópia do banco.
- Fluxos de e-mail real (SMTP/Resend), webhooks reais do Mercado Pago e antivírus (ClamAV).
- Teste de dois escritórios (isolamento multi-tenant) e de estagiário contra dados reais.

## 7. Ordem recomendada antes de dados reais

1. Rotacionar os segredos (seção 1) e confirmar que o zip não contém `.env`.
2. Aplicar `migracao_revisao_2026.sql` e depois `migracao_revisao_v3.sql` em cópia do banco; conferir `GET /api/v1/ready` retornando `ok`.
3. Rodar um teste integrado de dois escritórios cobrindo: IDs de outro tenant, sigilo, estagiário, cliente inativo, convite revogado e portal sem processo sigiloso.
4. Testar recuperação de senha e reset de MFA de ponta a ponta.
5. Definir valores comerciais (limites, colaboradores do Empresarial, preços) e aplicar.
6. Implementar bloqueio por conta no login, job de expiração de trial e exportação de dados.
7. Pentest autorizado e backup testado com restauração conjunta do banco e de `arquivos_privados`.

Esta revisão corrige defeitos de código e completa funções faltantes. **Não substitui homologação com MySQL, auditoria independente ou aprovação para produção.**
