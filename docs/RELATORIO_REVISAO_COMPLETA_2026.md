# Relatório da revisão completa — LexManager

> **Registro histórico.** Este documento descreve uma etapa anterior e pode conter estados/comandos superados. Para uso atual, consulte o [índice da documentação](README.md) e o [README do projeto](../README.md).

**Data:** 15/10/2026  
**Escopo:** backend TypeScript/Express, frontend, regras de negócio, esquema SQL e migrações recebidas.  
**Resultado:** falhas corrigidas no código e documentação atualizada. A aplicação não foi homologada contra um banco MySQL real neste ambiente.

## Falhas corrigidas

| Prioridade | Achado | Correção aplicada |
|---|---|---|
| Alta | O ZIP recebido continha `backend/.env` junto com o código e dependências. | O pacote revisado contém somente `.env.example`; remove também `node_modules` e uploads privados. Se os valores do arquivo original eram reais, rotacione senha do banco, JWT, chave MFA e chave de e-mail. Nenhum valor secreto foi copiado para este relatório. |
| Alta | A migração de segurança antiga confirmava em massa e-mails legados e alterava datas de trial, sem prova de posse nem consentimento. | Removidas as atualizações globais. A migração consolidada mantém e-mails legados pendentes e não modifica assinaturas. |
| Alta | Desativar um cliente não bloqueava de forma integral o usuário do portal e convites pendentes. | A desativação agora desativa usuários CLIENTE ligados ao cadastro, incrementa a versão da sessão e invalida convites pendentes em transação. Convites também conferem o estado ativo na ativação. |
| Alta | Reemissão de convite não revogava o link antigo, e o histórico confundia convites revogados com ativados. | Novo convite revoga pendentes anteriores, cada cliente tem no máximo uma conta de portal ativa, e o painel distingue estados revogado/ativado. |
| Alta | A data de um prazo podia ser alterada sem motivo e não havia histórico visível. Edições concorrentes podiam registrar data anterior desatualizada. | Alterar data exige justificativa; atualização, histórico e auditoria são gravados sob transação e `SELECT ... FOR UPDATE`. A tela permite consultar o histórico. |
| Alta | O formato anterior de CNPJ não aceitava identificadores alfanuméricos e checagens frágeis podiam aceitar documentos com dígitos inválidos. | CPF e CNPJ numérico/alfa têm validação de tamanho, tipo e dígitos verificadores; o valor é normalizado antes de persistir. |
| Média | E-mails de convite dependiam de cópia manual, embora o projeto previsse portal SaaS. | Produção envia convite pelo provedor configurado; desenvolvimento apresenta URL local. Link é de uso único, validade de 48h e hash persistido. |
| Média | Senhas acima de 72 bytes UTF-8 podiam ser aceitas e ter sufixo ignorado pelo bcrypt. | Novas senhas têm pelo menos 12 caracteres e são rejeitadas acima de 72 bytes; validação aplicada a cadastro, convite, usuário e troca de senha. |
| Média | Datas impossíveis podiam chegar ao MySQL e falhar de forma tardia ou inconsistente. | Validação real de calendário para datas e horários, inclusive vencimentos financeiros. |
| Média | A interface não expunha algumas funções autorizadas ao estagiário e o CSP bloqueava a prévia que usava JavaScript inline. | Ajustados permissões da interface e scripts da prévia movidos para arquivo externo compatível com CSP. |
| Média | Uploads seguiam somente o limite geral da API, apesar de consumir disco e capacidade do scanner. | Adicionado limite de 30 uploads por IP a cada 5 minutos, além de 10 MB por arquivo e quota por escritório. |
| Média | Em produção, a configuração do banco poderia cair em `root` se faltasse `DB_USER`. | A inicialização exige credenciais completas e rejeita usuário `root` em produção. |
| Média | Métricas do dashboard incluíam contadores e gráficos de processos sigilosos que o advogado não podia abrir. | Contagens, prazos, compromissos, distribuição por situação e gráfico mensal agora aplicam o mesmo escopo de sigilo da listagem. |
| Média | Escritório criado pelo utilitário CLI podia receber trial sem data de encerramento. | O CLI agora segue os mesmos 14 dias do cadastro público. |

## Alinhamento ao negócio

- O escritório continua sendo o pagador e o limite de tenant; a inscrição pública cria escritório + ADMIN.
- Cliente final só entra por convite, não é cobrado diretamente e não usa assento interno.
- O portal filtra cliente e escritório no backend; disponibiliza detalhes de seus processos, compromissos futuros e materiais explicitamente liberados. O portal não devolve descrição/observações internas do processo.
- Clientes inativos perdem acesso e convites não podem ser ativados. Financeiro do escritório permanece separado da assinatura SaaS.
- O produto registra prazos manuais; não calcula prazo jurídico, consulta tribunal, promete monitoramento ou substitui conferência profissional.
- Planos/preços são placeholders; gateway, cobrança recorrente, exportação de dados e métricas operacionais continuam por implementar.

## Testes e verificações

- `npm run typecheck` — aprovado.
- `npm test` — 7 testes aprovados.
- `npm run test:portal` — 10 testes aprovados.
- `npm run build` — aprovado.
- `node --check` em todos os JavaScript de `frontend/js` — aprovado.
- `npm audit --audit-level=low` — zero vulnerabilidades reportadas.
- Não há MySQL/MySQL Workbench disponível para executar migrações, endpoints ou teste multi-tenant integrado. Portanto o SQL foi revisado estaticamente, não aplicado.

## Itens ainda necessários antes de produção

1. Aplicar `database/migracao_revisao_2026.sql` primeiro numa cópia do banco e provar restauração conjunta do banco e de `backend/arquivos_privados`.
2. Testar dois escritórios e todos os perfis para leitura, edição, busca, IDs adulterados, convite, desativação, sigilo e revogação de compartilhamento.
3. Configurar TLS/reverse proxy, conta MySQL de privilégio mínimo, e-mail transacional, ClamAV atualizado, criptografia do volume, backups, rotação/guarda de chaves, monitoramento e recuperação de incidentes.
4. Implementar recuperação de senha/MFA e portabilidade/exclusão segundo política de retenção; definir contrato e controles de privacidade/LGPD.
5. Realizar teste de carga e pentest autorizado antes de armazenar processos reais.

Esta revisão corrige os defeitos identificados no pacote e melhora a consistência do projeto. Ela não substitui homologação operacional, auditoria independente ou aprovação para produção.
