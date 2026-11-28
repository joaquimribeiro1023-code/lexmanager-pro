# LexManager: revisão de segurança e validação

> **Registro histórico.** Este documento descreve uma etapa anterior e pode conter estados/comandos superados. Para uso atual, consulte o [índice da documentação](README.md) e o [README do projeto](../README.md).

Revisão estática do backend, frontend, SQL e regras de negócio, com correções no código. Testes automatizados locais foram executados; não houve conexão a um MySQL de teste nem homologação operacional.

## Controles e correções presentes

- JWT em cookie `HttpOnly`, `SameSite=Strict`, `Secure` em produção; CSP sem scripts inline, checagem de origem/CSRF e `Cache-Control: no-store` na API.
- Senhas novas têm mínimo de 12 caracteres e limite efetivo de 72 bytes UTF-8 do bcrypt. Tokens de confirmação/convite têm uso único, expiração e hash no banco.
- Confirmação de e-mail para cadastros públicos e colaboradores. Há rota de reenvio com mensagem genérica. Configuração de desenvolvimento não confirma contas automaticamente por padrão.
- MFA TOTP com segredo cifrado e revogação global de sessão pela versão do usuário. Recuperação de senha e recuperação do MFA não estão implementadas.
- Restrições de acesso por perfil e escritório, escopo de processo sigiloso, cliente de portal vinculado ao próprio cadastro, documentos/compromissos/lançamentos liberados explicitamente e bloqueio de contas de clientes inativas.
- Arquivos ficam fora do diretório público, têm nome de armazenamento aleatório, limite de 10 MB, verificação de tipo/conteúdo, cota do plano e scanner externo obrigatório em produção. Foi acrescentado limite de 30 uploads por IP a cada 5 minutos. O scanner e a infraestrutura precisam ser mantidos e monitorados.
- Alterações de data de prazo exigem justificativa; atualização, histórico e auditoria usam transação com bloqueio da linha para evitar histórico incorreto em edição simultânea.
- CPF/CNPJ têm validação de dígitos e tipo; o validador aceita CNPJ alfanumérico. O cadastro jurídico não consulta a Receita Federal.
- Migração consolidada verifica presença de colunas/índices e não marca e-mails antigos como confirmados nem estende assinatura.

## Modelo de negócio conferido

- Escritório é o contratante e unidade de isolamento. Cadastro público cria apenas escritório/ADMIN.
- Cliente final usa o portal gratuitamente, entra por convite do escritório e não conta como assento interno. Convite para cadastro inativo não pode ser ativado.
- Cliente consulta os próprios processos, dados selecionados, compromissos futuros e arquivos compartilhados. Anotações internas de processo não são exibidas.
- Valores de plano no SQL são demonstrativos; gateway de pagamento, gestão de cobrança e exportação de dados não estão ativos. O prazo de trial está no código, mas não equivale a faturamento integrado.

## Verificações executadas

- TypeScript: `npm run typecheck` — aprovado.
- Backend: testes de MFA, validações de CPF/CNPJ, senha e calendário — `npm test`, 7 testes aprovados.
- Portal/frontend: `npm run test:portal` — aprovado.
- Sintaxe: todos os arquivos JavaScript em `frontend/js` passaram em `node --check`.
- Dependências: `npm audit --audit-level=low` — zero vulnerabilidades reportadas.
- Não há MySQL/MySQL Workbench disponível neste ambiente; migração, consultas, fluxo de e-mail real, MFA com banco, armazenamento e isolamento com dois tenants precisam de teste integrado.

## Antes de usar com dados reais

- Executar a migração `database/migracao_revisao_2026.sql` em cópia de banco, conferir backup/restauração do MySQL **e dos arquivos privados**, e só então planejar janela de produção.
- Configurar TLS/reverse proxy e `TRUST_PROXY` conforme a topologia; conta MySQL de privilégio mínimo; domínio de e-mail; ClamAV atualizado; criptografia do volume; backup e retenção; logs e alertas.
- Executar testes de integração negativos entre dois escritórios e perfis diferentes; testar recuperação de falhas, concorrência de upload, sessão, convite, confirmação e revogação de compartilhamento.
- Definir política de retenção, portabilidade, recuperação de acesso, LGPD e resposta a incidentes; conduzir pentest autorizado antes de armazenar processos reais.

**Classificação desta entrega: revisão e correções locais, não homologação para produção.**
