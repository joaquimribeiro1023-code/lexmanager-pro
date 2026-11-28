# Regras de negócio (RN)

Atualizado em **01/11/2026**. “Implementado” identifica comportamento no código, sujeito às migrações e configurações correspondentes. Testes locais e E2E com MySQL cobrem cenários definidos; resultados finais em [REVISAO_PROJETO_2026-11-01.md](REVISAO_PROJETO_2026-11-01.md). Serviços externos e operação comercial não foram homologados nesta revisão.

| ID | Regra | Estado |
|---|---|---|
| RN-001 | O escritório é o contratante e a unidade de isolamento dos dados. | Implementado por vínculo `escritorio_id` e autorização na API. |
| RN-002 | Consultas e gravações devem validar escritório e referências cruzadas. | Filtros e FKs compostas implementados; há E2E com dois escritórios. Permissões adicionais por caso continuam evolução futura. |
| RN-003 | Usuário desativado perde acesso na próxima requisição autenticada. | Implementado com consulta do usuário e versão de sessão. |
| RN-004 | Somente ADMIN gerencia colaboradores; o número de usuários internos ativos respeita o plano. | Implementado com bloqueio transacional. A suspensão do limite para testes locais deve ser explícita; produção mantém o limite. |
| RN-005 | CPF/CNPJ deve ser válido e corresponder ao tipo PF/PJ do cliente. | Implementado com dígitos verificadores, inclusive CNPJ alfanumérico. |
| RN-006 | A responsabilidade pela data registrada é do escritório. | Registro manual e assistente de estimativa disponíveis; registro pelo assistente exige conferência/fundamentação de ADMIN ou ADVOGADO. |
| RN-007 | Alterar data de prazo exige justificativa e histórico junto da alteração. | Implementado com transação e bloqueio de linha; o formulário oferece a justificativa e preserva os segundos. |
| RN-008 | Documento permanece privado e seu download exige autorização. | Implementado por escritório, papel e acesso ao processo. Scanner obrigatório em produção; verificação real do antivírus depende do ambiente. |
| RN-009 | Lançamentos do escritório e mensalidade SaaS são fluxos distintos. | Lançamentos têm baixa manual; mensalidade SaaS usa integração Mercado Pago separada. Indicadores de lançamentos usam vencimento, sem data de pagamento. |
| RN-010 | Preços comerciais devem ser definidos pelo operador. | Seeds com preço zero são placeholders; a integração recusa criar recorrência com preço zero. Hipóteses do modelo não alteram o banco. |
| RN-011 | Bloqueio comercial impede alterações sem apagar históricos nem bloquear leitura/exportação. | Implementado; trial tem 14 dias. Cobertura depende de período pago; carência padrão de cinco dias aplica-se à renovação recusada imediatamente após período pago. Cancelamento/pausa bloqueiam alterações. Comunicação e contrato comercial exigem validação própria. |
| RN-012 | Portal mostra somente processos do cliente e itens autorizados para compartilhamento. | Implementado com testes de vínculo, sigilo e revogação. |
| RN-013 | Integrações precisam de credenciais e termos aplicáveis. | DataJud manual e Mercado Pago existem no código; habilitação/homologação reais são responsabilidade operacional. Não há monitoramento judicial automático. |
| RN-014 | Operações sensíveis precisam de auditoria. | Há auditoria de acesso, alterações críticas, convites, documentos e exportação; cobertura e retenção devem acompanhar a operação. |
| RN-015 | Administração do escritório não é superadmin global. | Rotas administrativas limitadas ao escritório; painel global da plataforma não implementado. |
| RN-016 | ADMIN convida cliente já cadastrado; convite pessoal expira em 48 horas e é de uso único. | Implementado com hash do token, reenvio/cancelamento e invalidação dos links anteriores. Produção depende do envio configurado; link local só é oferecido quando autorizado pelo ambiente. |
| RN-017 | CLIENTE não consome assento interno e não acessa rotas administrativas. | Implementado na autorização/contagem e exercitado por E2E com MySQL. |
| RN-018 | Diferenciação comercial por módulo e serviços premium depende de oferta implementada. | Ainda planejada. A existência de cobrança mensal não implementa upgrade/downgrade comercial nem desbloqueio por módulo. |
| RN-019 | Processos ativos respeitam `planos.max_processos_ativos`; NULL significa sem limite. | Implementado com bloqueio do escritório. Os limites comerciais devem ser definidos pelo operador. |
| RN-020 | Redefinição de senha usa link de uso único de uma hora e revoga sessões anteriores. | Implementado com telas e teste HTTP/MySQL de uso único e revogação. |
| RN-021 | ADMIN pode redefinir MFA de outro colaborador do próprio escritório, nunca o próprio. | Implementado; códigos de recuperação são outro caminho de acesso e são consumidos uma vez. |
| RN-022 | Somente ADMIN exclui documento; a exclusão tem auditoria. Estagiário acessa documentos de processos sob sua responsabilidade. | Implementado na API e interface; upload do estagiário exige processo. A política de retenção continua decisão do escritório. |
| RN-023 | Processo sigiloso não aparece no portal. | Implementado. Qualquer política de liberação de sigilosos exigirá mudança explícita de regra. |
| RN-024 | A aplicação somente insere registros de auditoria. | Migrações incluem triggers contra UPDATE/DELETE; privilégios de administração do banco exigem governança própria. |
| RN-025 | Dez falhas seguidas de senha/MFA bloqueiam a conta por 15 minutos; TOTP não pode ser reutilizado. | Implementado com testes automatizados de autenticação; recuperação MFA tem teste de consumo concorrente com MySQL real. |
| RN-026 | ADMIN pode exportar dados do escritório sem segredos, com auditoria. | JSON e pacote com documentos/manifesto implementados e exercitados em E2E; o formato deve ser validado com o escritório piloto. |
| RN-027 | Desativar cliente revoga o acesso ao portal; reativar preserva histórico sem restaurar acesso automaticamente. | Implementado com abas de clientes e ação de reativação; novo acesso depende de autorização do ADMIN. |
| RN-028 | Atrasos são derivados da data e do estado. | `VENCIDO` filtra prazos abertos e tarefas não concluídas com data anterior ao horário atual. Dashboard mostra contadores e atalhos. |
| RN-029 | A confirmação de cobrança SaaS depende do pagamento e de sua competência. | Retorno do checkout ou recorrência autorizada não bastam; valor/moeda, fatura aprovada e período são conferidos. Repetições/estados antigos não estendem acesso indevidamente. |
