# Cobrança e conciliação — implementação de 29/10/2026

A recorrência Mercado Pago tem checkout externo, confirmação por consulta ao provedor, webhook autenticado e cancelamento pelo administrador. A validade para alterações tem data final. Consultas e exportação continuam permitidas depois do cancelamento, conforme o middleware existente.

## Preparação

1. Faça backup e aplique `database/migracao_cobranca_periodos_2026.sql` depois da estrutura base. Ela pode ser repetida. Contas MP legadas `ATIVA` sem vencimento passam a ter vencimento imediato até o provedor comprovar um período pago; nenhuma conta sem vínculo MP é afetada.
2. Configure `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET` e `APP_PUBLIC_URL` HTTPS. Configure o endpoint `/api/v1/cobranca/webhook` no provedor para `subscription_preapproval` e `subscription_authorized_payment`.
3. Defina preços reais dos planos pelo procedimento do operador. O código não escolhe preços nem cria cobrança com preço zero.
4. O servidor chama `iniciarConciliacaoCobranca()` após iniciar e guarda a função de parada para encerramento. Variáveis: `COBRANCA_CONCILIACAO_ATIVA=true|false` (padrão true), `COBRANCA_CONCILIACAO_MINUTOS=30` (5–1440), `COBRANCA_CONCILIACAO_LOTE=25` (1–100). Sem credenciais completas o job não inicia.

## Regras aplicadas

- O status `authorized` da recorrência e o retorno do checkout não provam pagamento. É preciso `payment.status=approved` na fatura e valor/moeda correspondentes ao contrato registrado na criação.
- A integração oferece uma mensalidade em BRL. A competência é calculada pelo início de `auto_recurring.start_date`, usando o mês de `debit_date`; datas do dia 29–31 são ajustadas ao último dia do mês e recuperam o dia original nos meses seguintes. Isso é uma política da aplicação para períodos mensais, não um campo de competência fornecido pelo Mercado Pago.
- O Mercado Pago pode mover `debit_date` ao tentar novamente a cobrança. Ancorar o ciclo mensal evita estender o acesso a cada retentativa. Cobranças com início/período incompatível precisam de conferência do operador; não há aprovação por aproximação de preço.
- Uma mensalidade antiga só comprova seu período original. Eventos repetidos não somam meses. Períodos adiantados estendem cobertura contínua, sem preencher lacuna inadimplente.
- A carência existente de cinco dias só vale para a renovação imediatamente seguinte a um período pago; conta do início da competência, não da data do webhook. Reembolso/contestação não são tratados como pagamento aprovado. Cancelamento/pausa impedem alterações independentemente de histórico pago.
- `last_modified` das faturas e `version`/`last_modified` da recorrência impedem que snapshots antigos substituam estados novos. Locks de conexão MySQL serializam criação, conciliação, webhook e cancelamento do mesmo escritório entre instâncias. O histórico é lido com paginação, até 1.000 faturas; ultrapassar o limite exige conferência.
- Antes do POST de criação, referência e payload são persistidos. Após timeout/resposta incerta, a referência é preservada e a próxima tentativa pesquisa a recorrência pelo pagador, exigindo correspondência exata da referência. Não envia automaticamente outro POST incerto. Uma recusa HTTP conclusiva pode ser tentada novamente com a mesma referência e payload. Incerteza persistente precisa de suporte; não se presume que a cobrança falhou.
- Datas novas do provedor/competências são armazenadas em UTC. `assinaturas.data_fim` mantém a convenção local usada pelo restante da aplicação. O job e os webhooks consultam e registram o estado; apenas a ação explícita do administrador inicia/cancela recorrência.

## Fontes oficiais consultadas

- [Obter fatura](https://www.mercadopago.com.br/developers/pt/reference/online-payments/subscriptions/get-authorized-payment/get): identificadores, valor/moeda, `debit_date`, `last_modified` e `payment.status`.
- [Obter assinatura](https://www.mercadopago.com.br/developers/pt/reference/online-payments/subscriptions/get-preapproval/get): `auto_recurring`, `version`, início e estado da recorrência.
- [Buscar faturas](https://www.mercadopago.com.br/developers/pt/reference/online-payments/subscriptions/authorized-payment-search/get) e [buscar assinaturas](https://www.mercadopago.com.br/developers/pt/reference/online-payments/subscriptions/search-preapproval/get): pesquisa vinculada à recorrência, pesquisa por pagador e paginação.
- [Recorrência e retentativas](https://www.mercadopago.com.br/developers/pt/docs/subscriptions/integration-configuration/subscription-no-associated-plan/authorized-payments): retentativas podem alterar a data de débito. Os campos oficiais foram usados para definir a política acima; a homologação do ciclo real do operador continua necessária.

## Validação

`backend/tests/cobranca.test.ts` cobre vencimento, carência fixa, eventos antigos/duplicados, estorno, valor/moeda, referências, fim de mês e rotas permitidas. `backend/tests/cobranca-frontend.test.mjs` cobre a ação de cancelamento no painel. O serviço exporta `criarServicoCobranca({pool, api, agora})` para testes de integração em banco isolado com provedor simulado, sem cobrar clientes.

Antes de ativar cobrança comercial, testar credenciais do operador, checkout, pagamento e rejeição, entrega/repetição de webhooks, timeout, reembolso/contestação e cancelamento no ambiente de homologação do Mercado Pago. Os testes locais não comprovam que uma conta externa foi aprovada para cobrar. Reembolso iniciado pela aplicação, emissão fiscal e mudança de plano comercial não são oferecidos por esta implementação.
