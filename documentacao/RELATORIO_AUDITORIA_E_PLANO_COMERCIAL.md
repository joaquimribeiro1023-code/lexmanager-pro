# LEXMANAGER — AUDITORIA TÉCNICA, ADEQUAÇÃO AO NEGÓCIO E PREPARAÇÃO COMERCIAL

> **Registro histórico.** Este documento descreve uma etapa anterior e pode conter estados/comandos superados. Para uso atual, consulte o [índice da documentação](../docs/README.md) e o [README do projeto](../README.md).
**Base:** pacote `LexManager_Health_Validado(1).zip` fornecido pelo usuário. **Data:** 26/10/2026. **Escopo:** inspeção estática do código-fonte e schema SQL; compilação TypeScript; testes existentes do frontend. **Não houve acesso ao MySQL do cliente, serviço de e-mail, ambiente público ou testes de invasão.**

## 1. Parecer executivo
**Estado: protótipo/MVP para demonstração controlada, NÃO homologado para produção com dados reais de clientes.** O núcleo se alinha a software de gestão jurídica: multi-escritório, papéis, clientes, processos, prazos, tarefas, agenda, financeiro, documentos, controle de compartilhamento, trilha de auditoria, portal e planos. Há lacunas importantes de segurança operacional, controles jurídicos e maturidade comercial, listadas abaixo. Nenhum documento aqui substitui validação por advogado, especialista em privacidade ou pentest.

## 2. Funcionalidades encontradas no código
| Módulo | Evidência | Observação |
|---|---|---|
| Escritórios/tenants, plano e período de teste | `routes/auth.ts`, `routes/assinaturas.ts`, `database/lexmanager_express.sql` | Há separação por `escritorio_id`, mas exige teste de isolamento em todas as rotas. Cobrança automatizada não existe. |
| Clientes e processos | `routes/crud.ts`, `frontend/clientes.html`, `frontend/processos.html` | CRUD presente, com responsáveis, situação e sigilo. |
| Prazos e tarefas | `routes/crud.ts`, `frontend/prazos.html`, `frontend/tarefas.html` | **Prazos são lançados manualmente**, não calculados juridicamente. |
| Agenda e compromissos | `frontend/agenda.html`, `routes/portal.ts` | Compartilhamento por cliente quando habilitado. |
| Financeiro | `frontend/financeiro.html`, `routes/crud.ts` | Lançamentos básicos, não equivale a faturamento fiscal ou conciliação bancária. |
| Documentos | `routes/documentos.ts` | Extensões permitidas, 10MB, armazenamento privado, antivírus configurável e controle de acesso. Requer testes de isolamento, quota e recuperação. |
| Portal cliente | `routes/portal.ts`, `portal-processo.html`, `portal-documentos.html`, `portal-compromissos.html` | Restringe listagens a cliente vinculado e itens compartilhados; verificar cenários reais. |
| Contas e aprovações | `routes/aprovacoes.ts`, `routes/usuarios.ts`, `routes/auth.ts` | Convites, aprovação, confirmação de e-mail, sessão revogável. |
| MFA/auditoria | `routes/auth.ts`, `middleware/security.ts`, `database/lexmanager_express.sql` | MFA opcional e log de algumas ações; não há prova de cobertura completa. |

## 3. Problemas confirmados e ações desta revisão
| Prioridade | Achado | Ação/resultado |
|---|---|---|
| ALTA | O middleware de autenticação capturava **qualquer erro**, inclusive falha de consulta MySQL, como HTTP 401 (sessão inválida). Comprometia diagnóstico e suporte. | **Corrigido** em `backend/src/middleware/security.ts`: só erros JWT produzem 401; falhas de banco seguem para o tratador global e ficam registradas. |
| MÉDIA | `/api/v1/health` testa apenas `SELECT 1`, podendo retornar OK com tabelas de cadastro/aprovação ausentes. | **Mitigado** com `GET /api/v1/ready` em `backend/src/server.ts`: verifica a presença de 13 tabelas essenciais e retorna 503 quando incompletas. Não substitui migrações nem valida todas as colunas. |
| ALTA | A experiência atual não inclui automação confiável de cálculo de prazos legais. | **Identificado, não implementado**. Bloquear promessa comercial de cálculo automático; manter conferência humana. |
| ALTA | Ausência de evidência de rotina de backup/restauração, RPO/RTO, retenção e recuperação de desastres. | **Pendente; bloqueador para produção**. |
| ALTA | Ausência de evidência de homologação completa de autorização por perfil e isolamento multi-tenant. | **Pendente; bloquear produção** até testes de integração e segurança. |
| ALTA | Módulo de assinaturas não efetua cobrança, emissão fiscal ou conciliação. | **Pendente**. Não vender como billing integrado. |
| ALTA | Não foi localizada integração automática com tribunais, publicações/diários ou consulta processual externa. | **Pendente**. Não apresentar como captura automática de andamentos. |
| MÉDIA | Falta evidência de termos contratuais, política de privacidade, registro de operadores, descarte de dados, portabilidade e fluxos de LGPD. | **Pendente**, requer análise jurídica e implementação. |
| MÉDIA | Falta evidência de recuperação segura de conta, suporte operacional, métricas e monitoração centralizada. | **Pendente**. |
| MÉDIA | Envio de e-mail em transações pode manter locks de banco durante operações de rede (`routes/portal.ts` e demais serviços). | **Registrado para refatoração**: fila/outbox transacional e tentativas idempotentes, evitando envio antes de commit e estados divergentes. |
| MÉDIA | Ausência de testes E2E completos com MySQL e SMTP reais. | **Pendente**. Os testes existentes não comprovam os fluxos em produção. |

## 4. Mecanismos recomendados — ordem para o roadmap
### Fase A — segurança e operação (obrigatória antes de venda em produção)
1. Script de migrações versionadas, rollback testado, ambiente de staging e testes com cópia anonimizada do banco.
2. Backup criptografado automático de MySQL + arquivos, restore testado, RPO/RTO acordados e monitoramento de falhas.
3. Testes de autorização: CLIENTE, ADMIN, ADVOGADO, ESTAGIARIO, FINANCEIRO, SECRETARIA, arquivos sigilosos e acesso cruzado entre escritórios.
4. HTTPS, armazenamento segregado, rotação de segredos, autenticação multifator para equipe, logs auditáveis, limite de acesso e plano de incidentes.
5. LGPD: contrato de tratamento, base legal/objetivos, retenção e eliminação, portabilidade e direitos dos titulares, revisão com responsável jurídico.

### Fase B — produto jurídico vendável
1. **Pasta digital do processo**: dados, responsáveis, partes, timeline interna, tarefas, documentos e compartilhamento granular.
2. **Gestão de prazos com dupla conferência**, responsável, prazo interno, justificativa do cálculo, alerta escalonado, histórico de alterações e confirmação de ciência. Nunca tratar estimativa como prazo oficial sem verificação.
3. **Controle de honorários**: contrato, parcelas, provisões, recibos, inadimplência e relatórios; integrações fiscais só depois de levantamento de obrigações.
4. **Conflito de interesses e duplicidade**: consulta por partes/cliente antes de aceitar um caso, com regras de privacidade.
5. **Comunicação controlada com cliente**: histórico de mensagens, avisos, compartilhamento seletivo, aceite e confirmação de leitura sem expor notas internas.
6. **Relatórios gerenciais**: produtividade, tarefas atrasadas, carteira por responsável, contas a receber e desempenho operacional, respeitando privacidade.

### Fase C — integrações e expansão
- Integração legalmente autorizada com tribunais/publicações quando APIs e termos permitirem, com tratamento de duplicidade, falha e limites.
- Calendário e e-mail transacional com rastreio de envio, fila e tentativas.
- Cobrança SaaS por provedor, faturamento apropriado, upgrade de plano, cancelamento e exportação de dados.
- Importação/expurgo, SSO e permissões detalhadas conforme porte do escritório.

## 5. Modelo de negócio recomendado
**Cliente pagante:** escritório de advocacia. **Usuários internos:** advogados, estagiários, secretaria, financeiro e administradores. **Cliente final do escritório:** acessa portal restrito por convite e vínculo a seu cadastro. **Produto vendido:** licença SaaS por escritório, com franquia de usuários/armazenamento e suporte contratado. A precificação é hipótese comercial, não valores validados por pesquisa. Recomenda-se piloto remunerado ou não, com termo de testes e DADOS FICTÍCIOS; definir SLA, canais de suporte, implantação, treinamento e política de saída de dados antes do contrato de produção.

## 6. Proposta curta de apresentação ao escritório
**LexManager — Organização de processos e rotina jurídica em uma plataforma.**
O LexManager reúne cadastro de clientes, controle de processos, distribuição de tarefas, prazos lançados e conferidos pela equipe, agenda, documentos privados e registros financeiros em uma interface única. O escritório mantém controle das contas e do que é compartilhado no portal do cliente. A demonstração deve usar dados fictícios e indicar que automações de tribunais, cálculo jurídico de prazos e faturamento completo ainda não estão disponíveis.

### Roteiro de demonstração (20–30 min)
1. Criar escritório de demonstração e entrar como ADMIN.
2. Cadastrar cliente fictício, advogado e processo de teste; atribuir responsável.
3. Registrar prazo manual (mostrando conferência humana), tarefa e compromisso.
4. Enviar documento fictício e habilitar compartilhamento seletivo.
5. Exibir portal de cliente fictício sem poderes administrativos e testar que não vê outro cliente.
6. Mostrar auditoria/controles, limitações e próximo passo do piloto.

### Perguntas de descoberta para o escritório
- Quantos advogados e colaboradores? Quantos processos ativos? Áreas jurídicas? Como controlam prazos hoje?
- Usam diário eletrônico, PJe/e-SAJ/eproc, Word/Drive, ERP ou outro software? Quais integrações são indispensáveis?
- Quem terá acesso a documentos sigilosos? Quais regras de retenção e backup?
- Quais relatórios e fluxo de honorários importam? Que treinamento e SLA precisam?

## 7. Critérios de aceite antes de autorizar produção
- [ ] Migrações aplicam em banco vazio e em base existente sem perda de dados; rollback ensaiado.
- [ ] Login, aprovação, confirmação de e-mail e recuperação de conta testados do início ao fim.
- [ ] Teste negativo de permissões e isolamento: nenhum escritório/cliente lê ou altera dados de outro.
- [ ] Download só de documentos autorizados; revogação funciona imediatamente.
- [ ] Backup restaurado em ambiente isolado e comprovado.
- [ ] Monitoramento de erros, alertas, auditoria e recuperação operacional definidos.
- [ ] Validação de LGPD, contrato, termo de suporte e propriedade/exportação de dados.
- [ ] Validação funcional dos prazos por profissional habilitado.
- [ ] Pentest/revisão de segurança independente e correções aplicadas.
- [ ] Piloto com usuários reais mas **dados fictícios/anônimos** concluído e aceito formalmente.

## 8. Evidências do teste realizado aqui
- `tsc --noEmit`: **PASSOU**.
- `node --test tests/*frontend.test.mjs`: **13/13 passaram**.
- Integração com MySQL, envio real de e-mails, teste de carga, pentest e validação de produção: **NÃO EXECUTADOS**.
- O pacote atualizado **não inclui** `.env`, `node_modules` ou arquivos privados. **Não executar migração de nova instalação sobre uma base existente.**

## 9. Como usar as correções
1. Faça backup da sua pasta atual, do banco e dos arquivos privados.
2. Atualize o código com o ZIP revisado. Preserve seu `.env` atual FORA do ZIP.
3. Na pasta backend, rode `npm install`, `npm run typecheck` e `npm run dev`.
4. Teste `http://localhost:3001/api/v1/health` (conexão) e `http://localhost:3001/api/v1/ready` (tabelas essenciais). `ready=ok` **não prova** que todas as colunas/migrações estão corretas.
5. Rode `npm run diagnosticar`, teste perfis e revise logs do backend. Se `ready` retornar 503, confira as migrações **apropriadas a base existente** em uma cópia antes de alterar o banco real.

## 10. Referências externas (não são funcionalidades do código)
- ANPD, guia de segurança da informação para agentes de tratamento de pequeno porte: https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia-orientativo-sobre-seguranca-da-informacao-para-agentes-de-tratamento-de-pequeno-porte
- OAB, Provimento nº 205/2021 e regras de publicidade da advocacia: https://www.oab.org.br/leisnormas/legislacao/provimentos/205-2021
- A comercialização do SOFTWARE não deve ser confundida com publicidade de serviços advocatícios. Materiais promocionais destinados aos escritórios precisam ser revisados quanto à correção das alegações e às regras aplicáveis.
