# Assistente de prazos, DataJud e assinatura SaaS

Atualizado em **01/11/2026**. Os três módulos fazem parte do projeto atual. Utilize o [README](README.md) para instalar ou atualizar; este guia não exige executar migração legada individual pelo Workbench.

1. Preserve `backend/.env`, suas chaves, banco e documentos. Antes de atualizar uma base existente, faça backup e ensaie a atualização em cópia separada. Só crie `.env` a partir do modelo quando nenhum arquivo existir.
2. Na pasta `backend`, execute `npm ci`, `npm run build` e `npm run diagnosticar`. Consulte `npm run migrar -- --status` para o histórico.
3. **Banco novo e vazio:** use `npm run migrar -- --instalar` com conta de migração. **Banco existente:** siga a sequência atual e as opções `--arquivo` do README, após backup. Não aplique `migracao_prazos_datajud_cobranca_2026.sql` diretamente: ela é histórica e suas alterações integram o consolidado atual.
4. Execute `npm run check` e, com ambiente de teste adequado, `npm run test:e2e`. Inicie o desenvolvimento com `npm run dev`.
5. Abra `assistente-prazos.html`, `consulta-tribunais.html` e `assinatura.html` pelo servidor, com perfil autorizado.

## Configuração por módulo

- **Assistente de prazos:** estima datas a partir das regras e exceções informadas. ADMIN/ADVOGADO registram o prazo após conferência e fundamentação; alterações dos dados exigem recalcular. Confira início, calendário e suspensões aplicáveis antes do registro.
- **DataJud:** configure `DATAJUD_API_KEY` para a consulta manual autorizada de metadados públicos. A disponibilidade depende do serviço; não há monitoramento automático de intimações/publicações.
- **Assinatura SaaS:** configure HTTPS, credenciais Mercado Pago e preços positivos definidos pelo operador. Só uma ação do ADMIN cria recorrência. Webhook e conciliação conferem pagamento e competência; consulte [COBRANCA_E_CONCILIACAO.md](docs/COBRANCA_E_CONCILIACAO.md). Esta assinatura é a mensalidade do sistema, separada dos lançamentos do escritório e da assinatura eletrônica documental, que ainda não existe.

Os testes locais usam provedores simulados. Entrega externa, consulta real, pagamento e cancelamento precisam de homologação no ambiente escolhido. Não compartilhe credenciais, tokens ou links de checkout/convite em logs ou chamados.
