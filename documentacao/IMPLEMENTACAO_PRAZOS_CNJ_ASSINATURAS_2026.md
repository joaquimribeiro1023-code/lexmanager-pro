# LexManager Pro — implementação de três módulos (outubro/2026)

> **Registro histórico.** Este documento descreve uma etapa anterior e pode conter estados/comandos superados. Para uso atual, consulte o [índice da documentação](../docs/README.md) e o [README do projeto](../README.md).

## O que realmente está implementado

| Módulo | Operação já programada | Limites e pendências |
|---|---|---|
| Assistente de prazos | Contagem de dias úteis/corridos, exclusões informadas, recesso CPC opcional, cálculo no servidor, conferência explícita e histórico no MySQL | Não interpreta intimações, não consulta calendários de tribunais, não automatiza feriados nem determina termo inicial; revisão do advogado é obrigatória |
| Consulta DataJud | Busca manual de metadados públicos pelo número CNJ de processo já cadastrado, com tribunal escolhido em lista fechada | Depende da chave pública vigente, internet e disponibilidade da API; não sincroniza movimentações automaticamente, não consulta processos sigilosos |
| Assinaturas SaaS | Criação de recorrência mensal via API Mercado Pago, checkout externo, webhooks autenticados HMAC, reconciliação da assinatura e faturas, liberação somente após pagamento aprovado | Precisa de conta e credenciais do operador, URL pública HTTPS, configurar tópicos de webhook e testes de homologação; ainda faltam rotinas periódicas de inadimplência, gestão de reembolsos, cancelamento pelo painel e nota fiscal |

**Não comercializar como uma calculadora jurídica automática homologada ou integração completa com todos os tribunais. Não anunciar a cobrança como aprovada antes dos testes reais de pagamento, reembolso e falhas de rede.**

## Instalação sobre o banco existente

1. Salve um backup do MySQL e dos arquivos de documentos.
2. Atualize os arquivos `frontend`, `backend` e `database` com o ZIP.
3. No MySQL Workbench, execute **uma única migração adicional**: `database/migracao_prazos_datajud_cobranca_2026.sql` (sem reexecutar `lexmanager_express.sql`).
4. Preserve o seu `backend/.env`; não copie a versão `.env.example` por cima.
5. Na pasta `backend`, execute `npm install`, `npm run typecheck`, `npm run test:portal`, `npm run test:acesso`, `npm run test:integracoes` e `npm run dev`.
6. Confirme `http://localhost:3001/api/v1/ready` retorna `{"status":"ok"}` após aplicar todas as migrações antigas e a nova.

## 1. Assistente de prazos

- Interface: `http://localhost:3001/assistente-prazos.html`, no menu Gestão Jurídica > Calcular prazos.
- Os dias úteis desconsideram sábado e domingo; dias sem expediente são **informados manualmente** no formulário.
- O recesso de 20 de dezembro a 20 de janeiro só é aplicado quando a caixa estiver selecionada, pois sua aplicabilidade depende do caso. Referência geral: CPC arts. 219-221: https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13105.htm
- A data inicial é fornecida pelo profissional. O sistema começa a contar no dia seguinte, **sem assegurar que seja o termo inicial processualmente correto**. Regras especiais, atos praticados em feriados e prazos de outros ritos podem divergir.
- ADMIN/ADVOGADO podem registrar o prazo após conferir e escrever a fundamentação. ESTAGIARIO pode apenas calcular a prévia. O registro fica em `prazos` e `conferencias_prazos`, com auditoria.
- Horário-limite: informar conforme o tribunal e modalidade de protocolo. O padrão apresentado na tela não vale para todos os procedimentos.

## 2. Consulta pública DataJud

- Interface: `http://localhost:3001/consulta-tribunais.html`, disponível para ADMIN e ADVOGADO.
- API oficial: https://datajud-wiki.cnj.jus.br/api-publica/endpoints/
- Chave pública vigente: https://datajud-wiki.cnj.jus.br/api-publica/acesso/
- Adicione a chave **sem a palavra APIKey** ao `backend/.env`: `DATAJUD_API_KEY=(chave vigente)`.
- O usuário deve selecionar processo cadastrado com número CNJ de 20 dígitos e escolher o tribunal adequado.
- A API retorna metadados públicos, não autos processuais. Não presume exatidão nem atualidade. O LexManager não modifica prazos nem processos com a resposta externa.
- Para incluir outros tribunais, revise a lista oficial e o conjunto fixo de aliases em `backend/src/routes/tribunais.ts` e no HTML.

## 3. Cobrança recorrente SaaS

- Para habilitar, configure no `.env` **sem compartilhar os valores**:
  - `APP_PUBLIC_URL=https://dominio-publico-do-seu-lexmanager` (HTTPS obrigatório para a cobrança)
  - `MP_ACCESS_TOKEN=(token privado da sua integração Mercado Pago)`
  - `MP_WEBHOOK_SECRET=(chave secreta do webhook da integração)`
- No painel Mercado Pago da integração, configure o webhook HTTPS `https://seu-dominio/api/v1/cobranca/webhook`, incluindo os tópicos `subscription_preapproval` e `subscription_authorized_payment`.
- Configure o preço mensal do plano no ambiente **do operador**, por exemplo, na pasta backend: `npm run definir-preco -- Profissional 99.90`. Preços `0,00` no banco são de demonstração e não geram cobrança.
- A aba Assinatura inicia a recorrência **do plano já vinculado ao escritório**, sem permitir que clientes modifiquem valores; somente ADMIN autoriza o checkout.
- O Mercado Pago executa a cobrança; o backend não recebe dados do cartão. Uma volta do checkout não prova pagamento.
- Os webhooks são assinados com HMAC e conciliados por requisição autenticada ao provedor. Faturas aparecem no histórico. Pagamento de mensalidade só é considerado aprovado quando o provedor informar `payment.status=approved`.
- A opção **Atualizar situação pelo provedor** é uma conciliação manual de contingência. Não substitui um serviço em segundo plano nem a homologação comercial.
- Documentação oficial: https://www.mercadopago.com.br/developers/pt/docs/subscriptions/overview
- Verificação de webhook: https://www.mercadopago.com.br/developers/pt/docs/subscriptions/additional-content/your-integrations/notifications/webhooks

## Testes executados nesta revisão

- TypeScript `tsc --noEmit`: passou.
- 13 testes já existentes de frontend: passaram.
- 6 testes novos: validação de datas e prazos, dias sem expediente, recesso, resposta DataJud e assinatura HMAC.
- JavaScript do frontend: verificado por análise de sintaxe.

**Não executado neste ambiente:** migração contra o MySQL do usuário, consulta externa real à API DataJud, checkout com pagamento de teste e entrega de webhooks reais. Para uso com dados e cobranças reais, homologar tudo em ambiente separado e obter revisão de segurança, jurídica e de privacidade.
