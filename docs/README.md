# Documentação do LexManager

Índice atualizado em **10/11/2026**. Para instalar ou atualizar, comece pelo [README do projeto](../README.md). Os documentos abaixo separam orientações atuais, especificações e registros de revisões anteriores.

## Estado atual e produto

| Documento | Conteúdo |
|---|---|
| [Telas complementares — 10/11/2026](TELAS_COMPLEMENTARES_2026-11-10.md) | Fichas de processo e cliente, auditoria e cobranças do portal; acesso, APIs e limites. |
| [Revisão de 01/11/2026](REVISAO_PROJETO_2026-11-01.md) | Correções, comparação com referências, testes executados e limitações conhecidas. |
| [Arquitetura e status](ARQUITETURA_E_STATUS.md) | Estrutura técnica, funcionalidades disponíveis e próximos passos. |
| [Modelo de negócio](modelo-negocio.md) | Público, proposta de valor, planos hipotéticos e roadmap comercial. |
| [Requisitos funcionais](requisitos-funcionais.md) | Recursos implementados, parciais e futuros, com critérios de aceite. |
| [Regras de negócio](regras-negocio.md) | Papéis, isolamento, convites, prazos, financeiro e assinatura SaaS. |
| [Homologação manual](TESTES_MANUAIS.md) | Cenários de navegador e provedores para validar no ambiente escolhido. |
| [Autocadastro de clientes — 04/11/2026](VALIDACAO_AUTOCADASTRO_CLIENTE_2026-11-04.md) | Fluxo com aprovação, testes HTTP/MySQL/SMTP e capturas de desktop e celular. |

Os testes locais não homologam serviços externos nem operação em produção. A captura [dashboard-demo.png](imagens/dashboard-demo.png) foi feita no navegador a partir de `frontend/preview.html`, com dados fictícios e sem conexão à API.

## Configuração e operação

| Documento | Quando usar |
|---|---|
| [Deploy de produção](DEPLOY_PRODUCAO.md) | Preparar banco, segredos, scanner, volumes e HTTPS. |
| [Operação e atendimento](OPERACAO_E_ATENDIMENTO.md) | Backup, restauração, recuperação e tratamento de incidentes. |
| [Fluxo de acesso](FLUXO_DE_ACESSO.md) | Cadastro do dono, autocadastro de cliente com aprovação, convites, reenvio e cancelamento. |
| [Recuperação MFA](RECUPERACAO_MFA.md) | Códigos de recuperação e redefinição por outro administrador. |
| [Cobrança e conciliação](COBRANCA_E_CONCILIACAO.md) | Mensalidade SaaS Mercado Pago e seus limites operacionais. |
| [Configuração de Gmail](CONFIGURAR_GMAIL.md) | Configurar e diagnosticar o envio de e-mail. |
| [Acesso pelo celular](ACESSO_PELO_CELULAR.md) | Teste em rede local e endereço público dos convites. |
| [Limite de funcionários nos testes](LIMITE_FUNCIONARIOS_TESTES.md) | Opção local e preservação dos limites em produção. |

Para contribuições, relato de vulnerabilidades e direitos de uso, consulte [CONTRIBUTING.md](../CONTRIBUTING.md), [SECURITY.md](../SECURITY.md), [LICENSE](../LICENSE) e [avisos de terceiros](../THIRD_PARTY_NOTICES.md). As verificações automatizadas do repositório ficam em [.github/workflows](../.github/workflows).

## Especificações anteriores e histórico

Estes arquivos foram preservados em seus caminhos originais para manter referências existentes. Descrevem o estado observado na época ou propostas de produto; suas instruções não substituem o README e os guias atuais.

| Documento | Tipo de registro |
|---|---|
| [Casos de uso](casos-de-uso.md) | Especificação anterior com atores e fluxos propostos. |
| [Requisitos não funcionais](requisitos-nao-funcionais.md) | Metas de qualidade; estados antigos não certificam atendimento atual. |
| [Revisão completa anterior](RELATORIO_REVISAO_COMPLETA_2026.md) | Relatório de revisão anterior. |
| [Revisão V2](RELATORIO_DA_REVISAO_V2.md) | Relatório de revisão anterior. |
| [Revisão V3](RELATORIO_REVISAO_V3.md) | Relatório de revisão anterior. |
| [Segurança e validação anteriores](SEGURANCA_E_VALIDACAO.md) | Registro anterior à recuperação de acesso e aos testes MySQL atuais. |
| [Correção TS2769](CORRECAO_TS2769.md) | Diagnóstico histórico de compilação. |
| [Diagnóstico de inicialização — 29/10](DIAGNOSTICO_INICIALIZACAO_2026-10-29.md) | Investigação pontual de uma versão anterior. |
| [Plano de funcionalidade/publicação — 29/10](PLANO_FUNCIONALIDADE_E_PUBLICACAO_2026-10-29.md) | Plano de execução anterior. |
| [Entrega de 30/10](ENTREGA_IMPLEMENTACAO_2026-10-30.md) | Registro de entrega anterior. |
| [Portal e evolução inicial](PORTAL_CLIENTE_E_EVOLUCAO.md) | Primeira implementação e roadmap do portal. |
| [Documentação histórica adicional](../documentacao/README.md) | Auditoria comercial e introdução dos módulos de prazo/DataJud/SaaS. |
