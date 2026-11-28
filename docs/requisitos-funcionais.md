# Documento de requisitos funcionais (DRS) — LexManager

Atualizado em **01/11/2026**.

## Convenção

IDs `RF-xxx`; **I** = mecanismo implementado no código; **Parcial** = parte implementada ou dependente de homologação externa; **P** = pendente. Os critérios abaixo orientam aceite e evolução; não são declaração de cobertura exaustiva. Veja [REVISAO_PROJETO_2026-11-01.md](REVISAO_PROJETO_2026-11-01.md) para a execução final dos testes e limitações desta revisão.

| ID | Requisito | Estado | Aceite objetivo e limite atual |
|---|---|---|---|
| RF-001 | Criar escritório, dono e assinatura inicial | I | Registros vinculados em transação, com trial de 14 dias; falha não deixa escritório órfão. |
| RF-002 | Autenticar, confirmar e-mail e encerrar sessão | I | Confirmação exigida, cookie HttpOnly, proteção de gravações e versão de sessão; há E2E com MySQL. Entrega de e-mail real depende do provedor. |
| RF-003 | Recuperar senha com token de uso único | I | Token em hash, validade de uma hora, uso único e revogação de sessões anteriores; tela e teste HTTP/MySQL disponíveis. |
| RF-004 | MFA com recuperação segura | I | TOTP, códigos de recuperação exibidos uma vez e consumidos individualmente, redefinição por outro ADMIN do escritório; há teste concorrente com MySQL. |
| RF-005 | Convidar, ativar/desativar usuários do escritório | I | ADMIN define perfil; destinatário cria senha; convite de 48 horas com reenvio/cancelamento. Limite ativo é verificado com transação. |
| RF-006 | Papéis e autorizações por rota | Parcial | API restringe por papel, escritório, responsabilidade e sigilo; papéis customizados e permissões configuráveis por caso continuam pendentes. |
| RF-007 | Cadastrar, consultar, editar, desativar e reativar clientes | I | Abas de ativos/desativados/todos; reativação preserva histórico e não devolve automaticamente acesso ao portal. |
| RF-008 | Validar CPF/CNPJ | I | Rejeitar documento inválido e incompatível com PF/PJ; incluir CNPJ alfanumérico. |
| RF-009 | Registrar conflitos de interesse | P | Alertar e registrar decisão antes da contratação; exige modelo de partes e regras próprias. |
| RF-010 | Registrar e listar processos por escritório | I | Cliente e responsável válidos no escritório, situações, sigilo e limite de processos ativos. |
| RF-011 | Múltiplos clientes no processo | P | Hoje há um `processos.cliente_id`; relacionamento de múltiplas partes ainda não existe. |
| RF-012 | Movimentações e partes processuais persistidas | P | DataJud permite consulta manual de movimentos públicos; não substitui histórico próprio nem cadastro de partes. |
| RF-013 | Prazos manuais com responsável e histórico | I | Alteração de data exige justificativa e histórico transacional; interface preserva segundos e oferece o motivo. Filtro de atrasados considera estado/data. |
| RF-014 | Contagem jurídica com calendários conferidos | Parcial | Assistente estima dias úteis/corridos, recesso e exceções informadas; registro exige conferência/fundamentação. Calendários versionados e interpretação automática de intimações não existem. |
| RF-015 | Alertas automáticos de vencimento | Parcial | Resumo diário opcional de prazos/agenda/tarefas com controle por usuário/dia; envio real e recebimento precisam ser homologados. Não há comprovante de ciência nem configuração livre de antecedência. |
| RF-016 | Agenda de compromissos/audiências | I | Criar, listar e editar horários, local e processo, com compartilhamento opcional. Não existe fluxo próprio de conclusão/cancelamento de compromisso. |
| RF-017 | Tarefas de equipe e Kanban | Parcial | Criar, editar e alterar situação, com prioridades, filtros de atrasos e quadro no dashboard. Comentários, dependências e etapas configuráveis pendentes. |
| RF-018 | Upload, download e exclusão privados | I | Autorização por escritório/processo, limite/tipo real de arquivo e exclusão restrita a ADMIN com auditoria. Scanner em produção exige homologação operacional. |
| RF-019 | Versionar documentos e modelos | P | Recuperar versões anteriores e rastrear alterações. |
| RF-020 | Assinatura eletrônica de documentos | P | Integração externa com identidade e recibo verificável; assinatura SaaS é outro módulo. |
| RF-021 | Contratos de honorários e parcelas | P | Contrato, parcelas e vínculo financeiro ao processo ainda não existem; há lançamentos genéricos e baixa manual. |
| RF-022 | Lançamentos financeiros e baixa manual | I | Receitas/despesas por escritório, valores válidos em centavos, cliente opcional e baixa/reabertura. Agrupamentos usam vencimento; não há data de pagamento. |
| RF-023 | Conciliação bancária e emissão fiscal do escritório | P | Conciliar recebimentos do escritório e emitir documento fiscal; a conciliação SaaS Mercado Pago não atende esse requisito. |
| RF-024 | Dashboard de clientes, processos e prazos | I | Contagens filtradas pelo acesso, próximos vencimentos, atrasados e atalhos para suas listas. |
| RF-025 | Indicadores básicos e gráficos | Parcial | Contagens, gráfico mensal e indicadores financeiros por perfil; relatórios gerenciais configuráveis ainda não existem. |
| RF-026 | Exportar relatórios PDF/Excel | P | Relatórios com filtros/permissões; exportação estruturada de dados já existe separadamente no RF-034. |
| RF-027 | Portal do cliente com vínculo restrito | I | Convite pessoal, CLIENTE autenticado, próprios processos e itens explicitamente compartilhados; há cenários HTTP/MySQL de isolamento e revogação. |
| RF-028 | Mensagens, solicitações e compartilhamentos no portal | Parcial | Documentos, compromissos e lançamentos podem ser compartilhados; conversas e solicitações do cliente ainda não existem. |
| RF-029 | Planos, assinatura e uso atual | Parcial | Consulta do plano, limites e assinatura implementada; visão completa de consumo e diferenciação comercial por módulo pendentes. |
| RF-030 | Cobrança mensal SaaS e webhooks idempotentes | Parcial | Mercado Pago com checkout, webhook autenticado e conciliação por período implementados e testados com provedor simulado/MySQL real. Conta e ciclo reais ainda exigem homologação. |
| RF-031 | Upgrade/downgrade e cancelamento | Parcial | ADMIN cancela recorrência; leitura/exportação são preservadas e alterações bloqueadas. Troca comercial de plano e rateio não estão implementados. |
| RF-032 | Administração global de tenants SaaS | P | Superadmin com governança própria; Administração atual é restrita ao escritório. |
| RF-033 | Auditoria restrita | Parcial | Registro de operações e triggers contra UPDATE/DELETE pela aplicação; cobertura completa, retenção e proteção contra administrador do banco exigem governança adicional. |
| RF-034 | Exportar dados próprios do escritório | I | ADMIN baixa JSON ou pacote com documentos e manifesto; snapshot/paginação, autorização e exclusão de segredos. Há E2E com MySQL. |
| RF-035 | Integrações judiciais autorizadas | Parcial | DataJud manual de metadados públicos depende da chave e disponibilidade. Monitoramento automático, DJEN e peticionamento ainda não existem. |
| RF-036 | Convite de cliente de uso único e expiração | I | ADMIN escolhe cadastro e destinatário, token em hash de 48 horas; reenvio/cancelamento invalidam links anteriores. |
| RF-037 | Visualização restrita no portal | I | Cliente acessa próprios dados; desativação do cadastro revoga portal; reativação exige nova autorização. Há E2E de vínculo e isolamento. |
| RF-038 | Compartilhar/revogar documentos | I | Arquivo começa privado; download exige compartilhamento, processo permitido e vínculo com o cliente. |
| RF-039 | CRM de oportunidades e propostas jurídicas | P | Funil com responsável, próximo contato e histórico; validar regras de utilização profissional. |
| RF-040 | Workflow e controladoria por etapa | P | Etapas configuráveis, checklists, dependências, aprovadores e segunda conferência de prazos. |
| RF-041 | Rentabilidade por caso e centro de custo | P | Honorários/despesas vinculados ao processo, custeio e relatórios próprios. |
| RF-042 | Planos escalonados por módulo/processos/uso | Parcial | Limites técnicos de equipe, processos ativos e armazenamento implementados; oferta por módulo, adicionais e mudanças de plano pendentes. |

## Fora do escopo imediato

Peticionamento eletrônico, cálculos judiciais automatizados, previsões de êxito, atendimento jurídico automatizado e contabilidade/fiscal completos. Recursos assim exigem definição funcional, integrações, permissões, validação especializada e testes próprios.

## Critérios de aceite transversais

A aceitação deve conferir endpoint/permissão, validação, persistência, interface quando necessária, cenários positivos/negativos e isolamento entre escritórios. Testes locais não comprovam entrega real de e-mail, scanner, pagamentos, tribunais ou disponibilidade em produção. Use [TESTES_MANUAIS.md](TESTES_MANUAIS.md) e os guias operacionais para homologação do ambiente escolhido.
