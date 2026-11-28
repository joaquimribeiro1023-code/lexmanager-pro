# Requisitos não funcionais (RNF) — metas a validar

> **Registro histórico.** Este documento descreve uma etapa anterior e pode conter estados/comandos superados. Para uso atual, consulte o [índice da documentação](README.md) e o [README do projeto](../README.md).

| ID | Área | Meta verificável | Estado |
|---|---|---|---|
| RNF-001 | Segurança | HTTPS obrigatório e HSTS em produção | P |
| RNF-002 | Segurança | Senhas bcrypt (atual); avaliar Argon2id em nova versão, JWT mínimo 32 caracteres de segredo | Parcial |
| RNF-003 | Segurança | Revogação de acesso de usuário inativo imediatamente | A (consulta ao banco por requisição); testar |
| RNF-004 | Segurança | MFA + rate limit distribuído + proteção de brute force | P |
| RNF-005 | Isolamento | 100% dos acessos a tenant alheio negados em testes | Parcial sem testes de integração |
| RNF-006 | Documentos | Criptografia em repouso, varredura antivírus, URLs não públicas e retenção | Parcial; restante P |
| RNF-007 | Privacidade | Inventário, políticas, DPA, atendimento a titulares e resposta a incidentes | P |
| RNF-008 | Desempenho | p95 de operações comuns abaixo de 2 segundos com carga definida | P (teste de carga) |
| RNF-009 | Escalabilidade | Paginação e índices em listagens | Parcial |
| RNF-010 | Disponibilidade | SLO alvo de 99,5% mensal após implantação e monitoramento | P |
| RNF-011 | Recuperação | RPO objetivo 1h e RTO objetivo 4h documentados/testados | P |
| RNF-012 | Usabilidade | Layout responsivo, navegação por teclado, WCAG 2.2 AA como meta | Parcial |
| RNF-013 | API | Swagger/OpenAPI coerente com DTOs e JWT | Parcial |
| RNF-014 | Banco | MySQL 8 e mysql2 em Express/TypeScript; migrações SQL versionadas e verificadas em produção | Parcial |
| RNF-015 | Manutenibilidade | Revisão, lint, formatter, CI e cobertura de testes críticos | P |
| RNF-016 | Observabilidade | Logs estruturados sem dados sensíveis, alertas e correlação | P |
| RNF-017 | Retenção | Exportação, suspensão e exclusão conforme regras legais/contratuais | P |
| RNF-018 | Acessibilidade | Testes com leitores de tela e validação AA documentados | P |

Não usar metas (99,5%, RTO ou p95) como compromisso contratual antes de medir e provisionar a operação.

| RNF-019 | Portal | Convites imprevisíveis, expiram em 48h e não são reutilizáveis; hash armazenado | Código adicionado; teste integrado pendente |
| RNF-020 | Segregação | Tokens CLIENTE não podem ler endpoints internos; arquivo só após autorização por ID do processo/cliente e compartilhamento | Código adicionado; testes automatizados pendentes |
