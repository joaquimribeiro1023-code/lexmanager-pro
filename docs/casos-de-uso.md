# Casos de uso e atores

> **Registro histórico.** Este documento descreve uma etapa anterior e pode conter estados/comandos superados. Para uso atual, consulte o [índice da documentação](README.md) e o [README do projeto](../README.md).

## Atores

1. **Administrador do escritório (ADMIN):** configura equipe, clientes, processos e consulta assinatura.
2. **Advogado (ADVOGADO):** processos, prazos, documentos, agenda, tarefas.
3. **Estagiário (ESTAGIARIO):** processos não sigilosos e tarefas/prazos atribuídos ao próprio estagiário; não pode criar ou editar processos.
4. **Secretaria (SECRETARIA):** cadastro de clientes, agenda, tarefas, documentos.
5. **Financeiro (FINANCEIRO):** contratos, lançamentos e relatórios financeiros.
6. **Cliente externo:** acesso inicial por convite, leitura de casos vinculados e documentos liberados; mensagens e envio de documentos pendentes.
7. **Administrador da plataforma:** ator proposto, acesso NÃO implementado.

## UC-01 — Cadastrar escritório

Ator: novo contratante. Pré-condição: plano de referência cadastrado. Fluxo principal: informar nome e dados do escritório (CPF/CNPJ opcional no primeiro acesso) → verificar e-mail único → transação cria escritório/assinatura/usuário ADMIN → emite token. Exceções: documento inválido, e-mail repetido, falta de plano, falha transacional. Pós-condição: escritório tem um responsável, sem dados de outro tenant.

## UC-02 — Criar processo

Ator: ADMIN/ADVOGADO. Pré-condição: login, cliente(s) e responsável do próprio escritório. Fluxo: preencher dados e número padrão CNJ → selecionar um cliente vinculado ao escritório → validar vínculos → gravar processo. Exceções: número repetido, IDs alheios, vínculo duplicado. **Nota:** verifica formato, não autenticidade no tribunal.

## UC-03 — Cadastrar prazo

Ator: ADMIN/ADVOGADO/ESTAGIARIO. Fluxo: selecionar processo → informar origem, critério e data MANUAL → atribuir responsável → salvar. Alteração posterior de data exige justificativa. **Não há contagem jurídica automatizada.**

## UC-04 — Anexar documento

Ator: ADMIN/ADVOGADO/ESTAGIARIO/SECRETARIA. Pré-condição: processo ou cliente do próprio escritório, plano ativo. Fluxo: selecionar PDF/DOCX/PNG/JPG de até 10 MB → associar → verificar cota → gravar arquivo privado e metadados → auditar. Exceções: tipo/tamanho inválido, vínculo externo, cota ultrapassada. **Risco pendente:** antivírus e análise de conteúdo no storage definitivo.

## UC-05 — Registrar lançamento

Ator: ADMIN/FINANCEIRO. Fluxo: informar natureza, categoria, valor e vencimento → gravar → opcionalmente registrar pagamento → contabilizar apenas nas métricas correspondentes. Exceções: valores inválidos ou autorização ausente.

## UC-06 — Operar assinatura (futuro)

Ator: administrador do escritório + provedor de pagamento. Fluxo alvo: solicitar plano → checkout PSP → webhook autenticado/idempotente → registrar fatura → aplicar direitos do plano → aviso de renovação. **Ainda não implementado.**

## Diagramas (Mermaid)

```mermaid
flowchart LR
  A[Administrador do escritório] --> B[Cadastrar cliente]
  A --> C[Criar processo]
  C --> D[Registrar prazo]
  C --> E[Anexar documento]
  A --> F[Consultar assinatura]
  G[Financeiro] --> H[Gerenciar lançamentos]
  I[Advogado] --> D
  I --> E
```


## UC-07 — Convidar cliente ao portal

Ator: ADMIN. Pré-condição: cadastro de cliente ativo no próprio escritório. Fluxo: abrir Portal de clientes → selecionar cliente → informar o e-mail do próprio cliente → gerar token randômico de uso único válido por 48h → enviar pelo provedor transacional em produção (ou mostrar link local durante desenvolvimento). O token é persistido como hash; cliente desativado não pode ativar o convite.

## UC-08 — Ativar acesso e consultar o portal

Ator: CLIENTE convidado. Fluxo: receber link → informar nome e senha forte → token validado e consumido → entrar no portal → consultar detalhes dos próprios processos, compromissos futuros, cobranças e documentos explicitamente liberados. O portal não mostra descrição e observações internas do processo. Negar tentativa de consultar recurso de outro cliente, outro escritório ou endpoints internos.

## UC-09 — Compartilhar ou revogar documento

Ator: ADMIN/ADVOGADO. Fluxo: anexar documento a um processo → acessar Documentos → habilitar `Visível ao cliente` → cliente vinculado visualiza e baixa pelo portal. Revogação deve cortar a leitura imediatamente. Documento sem processo não pode ser compartilhado.
