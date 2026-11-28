# Histórico da revisão técnica v2

> **Registro histórico.** Este documento descreve uma etapa anterior e pode conter estados/comandos superados. Para uso atual, consulte o [índice da documentação](README.md) e o [README do projeto](../README.md).

> Documento histórico. Para comportamento atual, instruções de instalação e resultados de verificação, consulte `SEGURANCA_E_VALIDACAO.md`, `PORTAL_CLIENTE_E_EVOLUCAO.md` e `database/migracao_revisao_2026.sql`.

## Alterações relevantes

- Migração incremental MySQL (`database/migracao_seguranca_v2.sql`) para sessões revogáveis, confirmação de e-mail, TOTP criptografado, sigilo de processos e índices adicionais.
- Autenticação em cookie HttpOnly/SameSite, CSRF, CSP e suspensão de sessões após alteração de senha ou permissão.
- Verificação de e-mail com serviço transacional configurável; modo local exibe link de confirmação somente para testes.
- Gestão de licenças com bloqueio transacional e cotas de arquivos por escritório.
- Upload em disco e download por streaming; antivírus externo obrigatório em modo produção, validação básica de formatos e estrutura DOCX.
- Controles de autorização para processos sigilosos, agenda, prazos e documentos.
- Paginação por cursor de 50 itens e agrupamento de indicadores do dashboard.
- MFA TOTP opcional com chave criptografada, botão para revogar sessões.
- Scripts `typecheck`, `test`, `build`, `start`; documentação de instalação e migração atualizada.

## Verificações realizadas neste ambiente

- [x] Análise sintática com TypeScript Compiler API dos arquivos `.ts` (15 arquivos, 0 erros de parsing).
- [x] `node --check` de todos os scripts `.js` do frontend.
- [x] Teste de referência TOTP (RFC 6238, SHA1 / 6 dígitos, valor 287082 no tempo 59s).
- [x] Teste de cifrar/validar segredo MFA em isolamento.
- [x] Verificação de que artefatos não incluem `.env` com chaves reais.
- [ ] `npm install` — não concluiu por indisponibilidade de acesso ao npm.
- [ ] Compilação TypeScript completa `npm run typecheck` — depende das bibliotecas.
- [ ] Execução integrada Express/MySQL e migrações em banco.
- [ ] Pentest, teste de carga e de backup/restore.

## Condições ainda não satisfeitas para produção

A infraestrutura segura ainda exige HTTPS, configuração de e-mail, antivírus e política de armazenamento cifrado. É necessário testar todas as rotas com usuários de dois escritórios e papéis distintos. Ainda faltam testes completos, backups monitorados com restauração ensaiada, rate limit distribuído para múltiplos servidores, recuperação de MFA/conta, observabilidade, avaliação LGPD e cobrança recorrente.

**Resultado: corrigido tecnicamente em diversas áreas, mas NÃO HOMOLOGADO PARA COMERCIALIZAÇÃO OU DADOS REAIS.**
