# Modelo de negócio — LexManager Pro (inspirado em CPJ-3C e ADVBOX)

**Revisão:** 01/11/2026 · **Estágio:** produto implementado em evolução, com oferta comercial sujeita a piloto, preços e homologação de provedores. **Identidade independente:** não é afiliado, réplica ou substituto oficialmente compatível com CPJ-3C, ADVBOX ou Astrea. Não reproduzir marcas, telas, conteúdos protegidos ou metodologias proprietárias. Evidências e limites da revisão: [REVISAO_PROJETO_2026-11-01.md](REVISAO_PROJETO_2026-11-01.md).

## 1. O que foi observado nas referências

| Referência | Posicionamento observado em páginas oficiais | Oportunidade para o LexManager |
|---|---|---|
| CPJ-3C (Preâmbulo Tech) | Gestão processual em escala, workflow parametrizável, financeiro ligado a processos, controladoria, indicadores e portal CPJ Connect | ERP jurídico configurável, com processos e financeiro conectados, auditabilidade e portal separado para clientes |
| ADVBOX | Plataforma SaaS com planos por porte, CRM, automação de tarefas, Kanban, produtividade, controladoria, relatórios, módulos premium e onboarding | Produto que evolui de MVP para gestão orientada a processos de trabalho, produtividade e relacionamento |
| Astrea (Aurum) | Gestão de processos, atividades, clientes e financeiro em uma plataforma para escritórios | Consolidar a jornada entre cliente, processo, responsáveis e obrigações, antes de ampliar automações |

**Fontes primárias consultadas na revisão:** [CPJ-3C](https://preambulo.com.br/software-cpj-3c/), [ADVBOX](https://advbox.com.br/software-juridico) e [Astrea](https://www.aurum.com.br/astrea/). A comparação de posicionamento orienta o roadmap; não comprova equivalência de recursos, escala ou qualidade. Preços de terceiros não são tratados como cotação definitiva.

No GitHub, [OpenLawOffice](https://github.com/NodineLegal/OpenLawOffice) serve como referência histórica de gestão de casos, tarefas e faturamento: o repositório informa mudança de endereço, cujo destino retornou 404 na consulta. Não é uma base atual validada para adoção. [ERPNext](https://github.com/frappe/erpnext) é referência geral de organização de um ERP e separação de módulos, sem ser um produto jurídico brasileiro. Não houve importação de código desses projetos nesta revisão.

## 2. Posicionamento próprio

**Categoria:** LegalTech B2B, ERP jurídico como serviço (SaaS), voltado inicialmente para advogados autônomos e escritórios pequenos/médios, com evolução gradual para operações de volume elevado.

**Promessa de valor honesta:** reunir clientes, processos, documentos, agenda, prazos *registrados*, tarefas, financeiro e equipe em um único fluxo, com portal separado para informações explicitamente compartilhadas com clientes. Reduzir retrabalho e melhorar organização, sem prometer resultados jurídicos, monitoramento infalível ou cálculos legais automáticos.

**Quem paga:** escritório contratante. **Quem usa:** usuários internos e clientes autorizados pelo escritório. **Clientes finais não são cobrados pelo LexManager**, nem consomem assentos de equipe; a utilização do portal pode estar sujeita aos limites de infraestrutura previstos na assinatura do escritório.

**Não é:** marketplace de serviços jurídicos, serviço de captação irregular de clientela, intermediador de honorários, substituto de advogado ou fonte oficial dos tribunais.

## 3. Segmentos e jornadas

- **Advogado autônomo:** criar escritório, cadastrar cliente, abrir processo, registrar prazo e anexar documento; contratar assinatura com onboarding simples. Importação em lote continua no roadmap.
- **Escritório pequeno:** organizar atribuições e compromissos entre advogado e secretaria, controlar contas e enviar atualizações selecionadas ao cliente.
- **Escritório em crescimento:** padronizar procedimentos, criar grupos de trabalho e alçadas de aprovação, conectar processual e financeiro, medir eficiência.
- **Escritório de grande porte (futuro):** múltiplas equipes/unidades, relatórios configuráveis, API, automações auditáveis, planos personalizados e suporte com contrato.
- **Cliente final:** convite pessoal, ativação por token, consulta de processos do próprio cadastro, compromissos e cobranças explicitamente liberados, e documentos publicados pelo escritório.

## 4. Planos propostos para validação, NÃO preços ativos

Os valores abaixo são *hipóteses de precificação do LexManager*, não são preços dos concorrentes nem configuram os valores cobrados. Há integração de cobrança mensal SaaS no código; ativá-la depende dos preços definidos pelo operador, credenciais e homologação. A documentação não altera o banco nem inicia pagamentos.

| Plano | Perfil | Preço/mês hipotético | Colaboradores | Principais recursos previstos | Limites propostos (validar) |
|---|---|---:|---:|---|---|
| Individual | Autônomo | R$ 149 | 1 | Clientes, processos, prazos manuais, agenda, tarefas, documentos, painel básico | 200 processos ativos; 1 GB |
| Profissional | Pequena equipe | R$ 349 | Até 10 | Individual + financeiro, convites ao portal, relatórios básicos, colaboração | 1.000 processos ativos; 10 GB |
| Empresarial | Escritórios em expansão | R$ 899 | Até 30 | Profissional + controladoria, workflow, CRM, BI e indicadores **quando implementados** | 5.000 processos ativos; 100 GB |
| Corporativo (futuro) | Bancas e departamentos jurídicos | Sob proposta | Contrato | API, integrações autorizadas, SLA negociado, onboarding e migração | Contrato específico |

**Estado atual do código:** a tabela `planos` guarda nome, colaboradores, armazenamento, preço e limite opcional de processos ativos. Individual/Profissional/Empresarial existem como registros técnicos; os seeds usam preço zero provisório. Limites técnicos de equipe/processos/armazenamento, portal por convites e cobrança mensal Mercado Pago estão implementados. Preço zero não permite criar recorrência. Diferenciação por módulo, adicionais, upgrade/downgrade e os valores comerciais propostos acima continuam pendentes de definição/implementação. As instalações precisam das migrações correspondentes.

### Regras de cobrança e propostas futuras

- A integração atual oferece mensalidade em BRL. Anuidade, desconto e mudança comercial de plano continuam propostas futuras.
- A recorrência só é criada por ação do ADMIN, com preço positivo e credenciais. Webhook autenticado e conciliação consultam o provedor: pagamento aprovado, valor/moeda e competência definem a validade. Retorno do checkout ou recorrência autorizada não comprovam pagamento. Veja [COBRANCA_E_CONCILIACAO.md](COBRANCA_E_CONCILIACAO.md).
- Cancelamento está implementado; consulta e exportação continuam disponíveis, sem apagar históricos. Emissão fiscal, termos comerciais e homologação do ciclo real de pagamento continuam pendentes.
- Adicionais opcionais: armazenamento, processos ativos monitorados por integração *legalmente habilitada*, implantação assistida, migração e treinamento; nunca vincular receita da plataforma ao êxito da causa ou percentual de honorários.
- Quando há excedente: alertar, permitir exportação, propor upgrade, não apagar históricos por inadimplência ou excesso.
- O cadastro cria `TRIAL` com validade de 14 dias; o backend restringe alterações após o vencimento. A oferta e sua comunicação devem refletir essa regra ou exigir mudança explícita da implementação.

## 5. Modelo Business Model Canvas

| Bloco | Definição |
|---|---|
| Segmentos | Advogados autônomos, escritórios em crescimento; depois bancas corporativas e departamentos jurídicos |
| Valor | Operação organizada ponta a ponta, governança de acesso, histórico, colaboração, comunicação com cliente |
| Canais | Site próprio, demonstração, conteúdo educativo, indicações, parcerias comerciais lícitas |
| Relacionamento | Autocadastro para contas de escritório, suporte, onboarding, treinamento; portal para clientes convidados |
| Receitas | Assinatura recorrente, implantação/migração opcional, planos avançados e serviços adicionais contratados |
| Recursos | Produto, especialistas jurídicos consultivos, equipe técnica, hospedagem, suporte, segurança, documentação |
| Atividades | Desenvolvimento, manutenção, atendimento, documentação, testes, backup e evolução de integrações |
| Parcerias | Provedores de cloud/pagamento/e-mail/assinatura; integradores com direito de acesso aos serviços jurídicos |
| Custos | Infraestrutura, backup, armazenagem, segurança, suporte, pagamentos, desenvolvimento, marketing, tributos |

## 6. Jornadas disponíveis e evolução desejada

**Comercial / CRM:** lead > triagem > proposta > contratação > cliente > caso. Registro de origem, responsável, status e próximos contatos. A ferramenta não deverá incentivar práticas de prospecção contrárias às normas da OAB.

**Jurídico:** abertura > análise > peças e protocolos > audiências > cumprimento / encerramento > arquivo. Estados configuráveis com responsabilidades, prazos, anexos e checklists. Monitoramento automático de movimentações apenas após integração autorizada; sem declarar prazo automático confiável.

**Controladoria:** distribuição de publicações recebidas por origem autorizada; conferência por advogado responsável; dupla revisão de prazos críticos; tarefas dependentes; aprovadores; trilhas de auditoria. Permitir revisão humana final.

**Financeiro do escritório — evolução:** proposta/contrato de honorários > parcelas > despesas/custas > cobrança > conciliação > relatório por cliente/processo. Hoje existem lançamentos manuais com cliente opcional, estados PENDENTE/PAGO e resumo por vencimento. Contratos, parcelas, vínculo ao processo, data de pagamento, conciliação bancária e emissão fiscal ainda não existem. A cobrança SaaS Mercado Pago é independente desses lançamentos.

**Portal — implementado:** escritório cria cliente > emite convite para e-mail definido > cliente ativa acesso > vê seus processos permitidos e documentos/compromissos/lançamentos liberados. Portal não revela anotações internas, prazos de trabalho, processos sigilosos ou dados de outros escritórios. Desativar cliente revoga o acesso; reativar o cadastro preserva o histórico e exige nova autorização para o portal.

## 7. Roadmap com status claro

| Horizonte | Recurso | Estado em 01/11/2026 |
|---|---|---|
| Núcleo atual | Cadastro de escritório, login, equipe, clientes, processos, agenda, prazos, tarefas, lançamentos e documentos | Implementado, com testes automatizados e execução HTTP/MySQL em bancos dedicados; resultados finais no relatório da revisão |
| Núcleo atual | Recuperação de senha/MFA, convites, portal e compartilhamento restrito | Implementado; há testes de isolamento, revogação e concorrência; envio externo requer homologação |
| Núcleo atual | Notificações diárias, exportação JSON/pacote documental, consulta manual DataJud e assistente de prazos | Implementado; depende de configuração e conferência profissional nos fluxos correspondentes |
| SaaS atual | Mercado Pago mensal, webhook, conciliação por período e cancelamento | Implementado/testado com provedor simulado; sem homologação de cobrança real nesta revisão |
| Próxima fase | Relatórios por processo, honorários vinculados, CRM/atendimento e Kanban por fase jurídica | Planejado; não implementado |
| Fase avançada | Controladoria, workflow configurável, permissão por caso, checklist e segunda conferência de prazo | Planejado; não implementado |
| Fase avançada | Assinatura eletrônica documental, emissão fiscal e monitoramento judicial autorizado | Planejado; não implementado |
| Corporativo | BI avançado, multiunidade, API pública autenticada, importação em lote, suporte e SLA | Planejado; não implementado |
| Exploração futura | IA para classificação/resumo documental com consentimento/controles e revisão humana | Estudo, não implementado |

## 8. Indicadores-chave

**Operacionais:** processos ativos, novos e encerrados; tarefas em atraso; prazos registrados e concluídos; atividades por responsável; casos parados; tempo para primeira ação; documentos/atualizações compartilhadas.

**Financeiros do escritório:** hoje há totais de lançamentos e contas vencidas; os pagos são agrupados por mês de vencimento, pois não existe data de pagamento. Receita por data de recebimento, honorários por processo, rentabilidade e fluxo de caixa real dependem de evolução do modelo. Lançamento marcado pago não é recebimento bancário conciliado.

**SaaS:** MRR, ARPA, conversão de teste, ativação, churn, CAC, margem de contribuição, ticket médio, LTV com hipóteses explícitas, uso dos módulos, tickets de suporte e uptime.

## 9. Segurança, sigilo e responsabilidade

- Cada escritório deve ser um tenant isolado; cada cliente vê somente seus dados via relação de cliente/processo, **não** pelo simples vínculo com o mesmo escritório.
- Convite temporário de uso único, token armazenado apenas como hash, senha com bcrypt, autorização no backend e log de ações.
- Revisar compartilhamento documental antes de liberar: alguns documentos processuais têm sigilo e dados de terceiros.
- Confirmar identidade e propriedade do e-mail antes da ativação pública; o envio manual de links não basta para um SaaS comercial.
- Política contratual de LGPD, tratamento, retenção, backups, exportação, incidente de segurança e direitos dos titulares.
- Sem acesso irrestrito do administrador SaaS ao conteúdo sigiloso dos escritórios.
- Cumprir normas profissionais de publicidade e confidencialidade; validar integrações com tribunais e APIs, sem assumir direito de exploração comercial dos dados.

## 10. Riscos, custos e validação de mercado

Entrevistar pelo menos 10 a 15 escritórios; estudar implantação, prazos, volume de processos, pagamentos, disponibilidade e custos de suporte. Medir custo por escritório e testar precificação com pilotos. Ajustar limites dos planos com base no custo real de armazenamento e integrações. Criar contrato SaaS, DPA quando cabível, termos do portal, política de privacidade e cláusula de portabilidade.

**Exemplo de hipótese, não previsão:** 40 escritórios Profissional × R$ 349 = R$ 13.960 de receita recorrente bruta mensal, antes de inadimplência, impostos, suporte, infraestrutura e aquisição. Não confundir com lucro.

**Decisão de evolução:** homologar o núcleo e os provedores com escritório piloto; em seguida priorizar CRM/financeiro vinculado ao caso; depois controladoria, relatórios e automação jurídica com parceiros autorizados. O produto atende ao núcleo de organização de pequenos escritórios, mas não reúne todo o escopo de um ERP jurídico consolidado; a comparação orienta prioridades sem prometer equivalência comercial ou operacional.
