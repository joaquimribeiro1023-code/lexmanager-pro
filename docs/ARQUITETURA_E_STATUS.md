# Arquitetura, status e próximos passos

Atualizado em **01/11/2026**. Os resultados e limites da revisão estão em [REVISAO_PROJETO_2026-11-01.md](REVISAO_PROJETO_2026-11-01.md). As especificações RF/RNF descrevem também recursos futuros; não comprovam homologação operacional.

## Estrutura e execução

```text
Navegador: frontend/*.html, css/ e js/
       | fetch JSON, cookie HttpOnly e cabeçalho de proteção de requisições
       v
Express/TypeScript: backend/src/routes/, middleware/, services/ e config/
       | mysql2, parâmetros SQL e transações
       v
MySQL 8: tabelas vinculadas a escritorio_id
```

Interface e API `/api/v1` são servidas pela mesma aplicação. O frontend usa JavaScript sem build; o backend usa `tsx` no desenvolvimento e JavaScript compilado em `dist/` na execução de produção. O diretório privado de documentos fica fora da árvore pública. As referências principais entre entidades usam chaves estrangeiras compostas por escritório.

As rotas concentram HTTP e permissões; serviços reúnem regras como cálculo auxiliar de prazos, exportação, MFA, notificações e conciliação SaaS. O CRUD compartilha configuração de campos e regras no backend e no frontend. A revisão centralizou a paginação dos seletores e a normalização financeira para reduzir divergências entre fluxos.

## Recursos disponíveis no código

| Funcionalidade | Estado e limite |
|---|---|
| Cadastro e autenticação | Escritório e ADMIN criados em transação, trial de 14 dias, confirmação de e-mail, JWT em cookie HttpOnly, logout e revogação de sessões. Envio real depende do provedor configurado. |
| Recuperação de acesso | Redefinição de senha por token temporário de uso único; MFA TOTP com códigos de recuperação e redefinição por outro ADMIN do escritório. |
| Equipe | Convite de 48 horas, criação de senha pelo destinatário, reenvio/cancelamento, papéis e ativação/desativação. Solicitação por aprovação continua como alternativa para funcionários. |
| Clientes e processos | Cadastro PF/PJ com CPF/CNPJ, processos com cliente/responsável e controle de sigilo, desativação e reativação de cliente com histórico. Reativação não devolve automaticamente acesso ao portal. |
| Prazos | Registro manual, responsáveis, conclusão/cancelamento, histórico transacional e justificativa de alteração de data. Filtro de atrasados e contadores no painel. |
| Assistente de prazos | Estimativa por dias úteis/corridos, recesso e dias sem expediente informados. ADMIN/ADVOGADO registram após conferência e fundamentação; não interpreta intimações automaticamente. |
| Tarefas e agenda | Atribuição, prioridades, situações e filtros de tarefas; compromissos manuais com compartilhamento opcional. Workflow configurável e comentários continuam pendentes. |
| Financeiro do escritório | Receitas/despesas, valor em centavos, cliente opcional e baixa manual. Indicadores agrupam lançamentos pagos por vencimento. Não existe data de pagamento, conciliação bancária, contrato de honorários ou parcelamento contratual. |
| Assinatura SaaS | Planos, limites de equipe/processos/armazenamento e cobrança mensal Mercado Pago com checkout, webhook autenticado, conciliação por período e cancelamento. Depende de preços e credenciais; não houve homologação de pagamento real nesta revisão. |
| Documentos | Upload/download privados, compartilhamento/revogação e exclusão pelo ADMIN com confirmação na interface e auditoria. Scanner obrigatório em produção. Versionamento, assinatura eletrônica documental e storage remoto não estão implementados. |
| Portal | Convite pessoal vinculado ao cliente; leitura dos próprios processos e itens explicitamente compartilhados, respeitando sigilo e revogação. |
| Consulta judicial | Consulta manual DataJud de metadados públicos, condicionada à chave e à disponibilidade do serviço. Não existe monitoramento automático de publicações. |
| Legislação | Catálogo e vínculos com processos, feriados de referência e dias sem expediente do escritório para conferência profissional. |
| Notificações | Resumo diário opcional de prazos, compromissos e tarefas; reserva por usuário/dia e tentativa posterior em caso de falha de envio. Não é comprovante de ciência ou garantia de entrega. |
| Exportação | ADMIN exporta JSON ou pacote `tar.gz` com dados e documentos, manifesto de arquivos indisponíveis e exclusão de segredos. Disponível também após bloqueio comercial de alterações. |
| Operação | Migrações rastreadas, health/ready, scripts de backup/restauração e implantação Docker com MySQL, ClamAV e proxy HTTPS. A execução no servidor de destino e a restauração operacional precisam de homologação própria. |

## Segurança e validação

O backend valida papéis, escritório, referências e acesso aos processos. Senhas usam bcrypt; tokens de convite/recuperação ficam em hash; o segredo TOTP é cifrado. Há proteção de origem/cabeçalho para gravações, rate limits, bloqueio de tentativas de login, limites de upload, identificação do tipo real de arquivo e auditoria. As migrações incluem proteção contra alteração/exclusão da auditoria pela aplicação; isso não protege contra um administrador do próprio banco.

As operações críticas usam transações e bloqueios, incluindo criação de equipe, limites de plano, alteração de prazo, ciclo de convites e conciliação. Isso não equivale a afirmar que qualquer operação possível ou ameaça foi exaustivamente coberta.

`npm run check` executa TypeScript, testes de regras, HTTP com dependências simuladas, interface e implantação. `npm run test:e2e` testa HTTP com MySQL real em bancos dedicados, sem cobrar clientes ou enviar mensagens externas. Houve execução de E2E nesta revisão; veja o relatório principal para os resultados finais e as limitações. HTTPS público, scanner, envio real, DataJud e ciclo real Mercado Pago exigem validação no ambiente escolhido.

## Próximas evoluções

1. CRM, propostas e contratos de honorários vinculados ao processo, com parcelas e data de baixa.
2. Workflow configurável, comentários/checklists, aprovações e segunda conferência de prazo.
3. Relatórios por cliente/processo, centros de custo, conciliação bancária e integração fiscal.
4. Assinatura eletrônica documental, versionamento e armazenamento remoto.
5. Integrações judiciais autorizadas, monitoramento operacional e política comercial de mudanças de plano.
6. Homologação com escritório piloto, teste periódico de restauração e validação dos documentos legais e procedimentos de atendimento.

Veja [modelo-negocio.md](modelo-negocio.md), [requisitos-funcionais.md](requisitos-funcionais.md) e [TESTES_MANUAIS.md](TESTES_MANUAIS.md).
