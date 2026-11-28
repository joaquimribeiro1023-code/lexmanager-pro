# Revisão do projeto — 01/11/2026

O LexManager atende ao núcleo de um SaaS de gestão para advogados autônomos e escritórios pequenos/médios: carteira de clientes, processos, prazos, agenda, tarefas, documentos privados, equipe e portal. A cobrança da assinatura do software está separada dos lançamentos financeiros do escritório. A revisão corrigiu falhas nesses fluxos e completou mecanismos que estavam sem caminho utilizável pela interface.

A configuração local é de desenvolvimento. Os testes locais aprovados não significam publicação nem homologação dos serviços externos. Não foi feita alteração dos registros do banco em uso, das credenciais, dos documentos privados ou das migrações já registradas. As escritas de teste ocorreram em bancos temporários dedicados.

## Comparação com as referências

As páginas oficiais foram consultadas em 01/11/2026. A avaliação abaixo é uma conclusão desta revisão a partir das funcionalidades anunciadas e do código local, não uma certificação dos fornecedores nem uma comparação de desempenho.

| Referência | O que foi conferido | Relação com o LexManager |
|---|---|---|
| [ADVBOX](https://advbox.com.br/software-juridico) | Processos, prazos, equipe, financeiro, Kanban, CRM e workflow | O núcleo operacional existe; CRM, workflow parametrizável e relatórios avançados continuam no roadmap. |
| [Astrea](https://www.aurum.com.br/astrea/) | Gestão processual, tarefas, financeiro e portal do cliente | Os mesmos grupos de trabalho estão presentes; integrações de cobrança do cliente final e automações processuais não têm a mesma abrangência. |
| [CPJ-3C](https://preambulo.com.br/software-cpj-3c/) | Gestão em escala, controladoria, integração financeira, comunicação e indicadores | Referência para evolução. O código atual não comprova operação de grande porte, BI ou controladoria configurável. |
| [OpenLawOffice no GitHub](https://github.com/NodineLegal/OpenLawOffice) | Repositório anuncia gestão de casos, cobrança e tarefas; README informa mudança de repositórios | Referência histórica de organização funcional. O destino Web indicado respondeu 404 durante a consulta, portanto não foi tratado como base atual de implementação. |
| [ERPNext no GitHub](https://github.com/frappe/erpnext) | Separação entre clientes, projetos, tarefas e contabilidade | Referência geral de organização de ERP. Não é equivalente jurídico nem foi incorporado ao projeto. |

Não há diretório `.git` nesta cópia nem endereço remoto identificado. A pesquisa no GitHub abrangeu referências públicas; não foi possível comparar branches, commits ou issues do repositório original desta cópia.

## Falhas corrigidas e mecanismos completados

| Área | Problema encontrado | Comportamento resultante |
|---|---|---|
| Seletores | Clientes/processos/equipe além dos primeiros 50 não apareciam em formulários | Helper `listarOpcoes` percorre as páginas por cursor; usado nos módulos, documentos, convites, legislação, consulta e assistente. |
| Listagens | Resposta antiga podia substituir a busca/aba atual; cliques repetidos duplicavam paginação | Versão da consulta e bloqueio de carregamento impedem aplicar resultados obsoletos e duplicar páginas. |
| Prazos | Formulário não oferecia justificativa exigida para mudar a data e descartava segundos | Justificativa disponível na edição, validação antes do envio e preservação de segundos. |
| Atrasos | Painel destacava próximos vencimentos sem um caminho direto para pendências já vencidas | Contadores e links no dashboard, com abas de atrasados em prazos e tarefas. Concluídos não contam; sigilo e escritório continuam filtrados. |
| Clientes | Desativação bloqueava o CPF/CNPJ sem permitir recuperar o cadastro | Abas Ativos/Desativados/Todos e reativação auditada. Reativar o cadastro mantém sessões e convites antigos do portal revogados. |
| Estagiário | Leitura da agenda não seguia a responsabilidade pelo processo; leitura de prazo do próprio processo permitia alterar prazo de outro responsável | Agenda limitada aos processos atribuídos; escrita de prazo exige que o prazo já esteja atribuído ao estagiário, inclusive na atualização de status. |
| Senha | Validação antes da transação permitia sobrescrever uma troca concorrente; links anteriores permaneciam válidos | Conferência do estado sob bloqueio e revogação transacional de tokens e sessões. Recuperação usa ordem consistente de bloqueios. |
| Conta de cliente | Mudança de perfil e aprovação legada não sincronizavam o vínculo com a ativação do portal | Bloqueio do cadastro do cliente antes da conta e leitura atual para impedir duas contas ativas concorrentes para o mesmo cliente. |
| Compartilhamento | Publicação de documento e auditoria eram gravações separadas | Alteração e auditoria na mesma transação; falha de auditoria desfaz a publicação. |
| Documentos | Exclusão restrita a ADMIN existia na API, sem ação na tela | Ação na interface apenas para ADMIN, com confirmação antes da requisição. Upload de estagiário exige processo. |
| Assistente | Uma resposta de cálculo anterior podia ser registrada após alteração dos parâmetros | Prévia vinculada à entrada correspondente e invalidada ao editar parâmetros ou preencher feriados. |
| Financeiro | Entrada aceitava frações de centavo arredondadas silenciosamente pelo MySQL | Validação de duas casas decimais e limite correspondente a `DECIMAL(12,2)`. |
| Conciliação SaaS | Página curta podia encerrar consulta antes do total; retentativa transferia competência; datas impossíveis podiam ser normalizadas | Paginação completa e validada; rejeição de datas inválidas; competência persistida da mesma fatura preservada. |
| Backup Windows | Scripts ignoravam TLS configurado para o banco | Argumentos MySQL centralizados, com `VERIFY_IDENTITY` e certificado CA quando `DB_SSL=true`. |
| DataJud | Limite de 15 movimentos era aplicado antes da ordenação, podendo selecionar os mais antigos | Movimentos normalizados e ordenados por data antes do limite, independentemente da ordem do retorno. |
| Legislação por processo | Consulta de normas permitia acesso do estagiário a processos não atribuídos | Escopo alinhado aos processos sob sua responsabilidade, preservando sigilo e escritório. |

## Organização e limpeza

- Schemas de entrada e configuração dos seis módulos de gestão foram separados em `backend/src/routes/crud/modelos.ts`, reduzindo a mistura entre validação, catálogo de módulos e controle HTTP.
- Paginação do provedor foi isolada em `backend/src/services/paginacaoCobranca.ts` e os argumentos dos clientes MySQL foram centralizados em `scripts/backup_common.ps1`.
- A documentação atual foi alinhada às implementações; relatórios antigos continuam como histórico, sem substituir este relatório e o README.
- Removido `frontend/img/logo-temis-512.png`: nenhuma referência em código, estilos, scripts, documentos ou manifesto; o logo ativo e a imagem transparente usada no CSS permanecem disponíveis.
- Removidos `cors`, `@types/cors` e o transitivo `object-assign`, sem referências na aplicação; origem e proteção de requisições são verificadas no servidor. Imports e parâmetros sem uso também foram limpos.
- Configurações privadas, backups, migrações antigas e a demonstração `preview.html` têm finalidade identificada e foram preservados. `.env2` não é carregado automaticamente, mas não foi excluído por poder conter configuração do operador.

## Dependências

As atualizações foram dirigidas aos pacotes identificados pela auditoria, com lockfile preservando as demais resoluções: Nodemailer `10.3.1`, Multer `2.5.0`, body-parser `1.20.9`, qs `6.16.2` e Zod `4.6.7`. A migração do Zod centraliza a configuração em `backend/src/config/validacao.ts`, aplica mensagens em português e inclui regressões de limites de coleções, centavos, coerção, campos opcionais e e-mails aceitos anteriormente. Não foi usado `npm audit fix --force`.

Após essas alterações, `npm audit --omit=dev --json` consultou o registro oficial e retornou **zero vulnerabilidades reportadas nas dependências de produção**. Esse resultado se limita à base de avisos disponível na consulta e não substitui os testes da aplicação.

Entre as fontes primárias verificadas estão o [aviso do Nodemailer sobre interpretação incorreta de destinatários](https://github.com/nodemailer/nodemailer/security/advisories/GHSA-8c8m-p3m8-cjg8), o [aviso de consumo de memória do Zod](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) e o [guia oficial de migração do Zod 4](https://zod.dev/v4/changelog). Testes locais reproduzem formatos de endereços envolvidos nos avisos do Nodemailer, sem enviar mensagens reais.

## Validação

Os comandos são executados a partir de `backend`:

```powershell
npm run check
npm run test:e2e
npm run diagnosticar
npm run prepublicacao
```

`check` inclui compilação TypeScript, testes de serviços/API/interface e testes operacionais. `test:e2e` usa HTTP e MySQL reais em bancos novos, com provedores de pagamento e e-mail simulados; os bancos e usuários temporários são removidos ao final.

| Verificação final | Resultado |
|---|---|
| TypeScript (`typecheck` e build) | Aprovado. |
| Checagem adicional de imports/parâmetros sem uso | Aprovada com `--noUnusedLocals --noUnusedParameters`. |
| Testes da aplicação, serviços e interface | **222 aprovados**, zero falhas. |
| Testes de implantação/scripts | **6 aprovados**, zero falhas. |
| E2E HTTP/MySQL | **32 aprovados**, zero falhas. |
| Total de testes reportados pelo Node | **260 aprovados**, sem testes ignorados. |
| Dependências instaladas (`npm ls --omit=dev --depth=0`) | Árvore válida, sem dependências inválidas. |
| Auditoria de produção (`npm audit --omit=dev --json`) | **Zero vulnerabilidades reportadas**. |
| Diagnóstico do banco existente | Conectado; tabelas e colunas verificadas. |
| Pré-publicação | Reprovada por **14 pendências da configuração local**, descritas abaixo. |

As regressões adicionadas verificam autorização entre perfis/escritórios, concorrência na troca de senha e no vínculo de cliente, rollback de compartilhamento, paginação e buscas da interface, alteração de prazos, reativação, atrasos, valores financeiros e consistência da cobrança. Os testes de backup verificam a construção dos argumentos, sem alegar conexão TLS real ou restauração operacional.

O diagnóstico da base existente confirmou conexão, tabelas e colunas. Não é necessária migração SQL para as alterações desta revisão.

## Publicação e limites da avaliação

A pré-publicação encontrou **14 pendências de configuração** no ambiente local: limite de funcionários desligado, URL pública sem HTTPS, usuário MySQL administrativo, scanner ausente, confirmação automática de desenvolvimento e campos do operador/privacidade/retenção não preenchidos, inclusive termos e política. Consulte `npm run prepublicacao` para o estado atual e [DEPLOY_PRODUCAO.md](DEPLOY_PRODUCAO.md) para configurar o servidor. Nenhuma dessas configurações foi inventada ou substituída automaticamente.

Não foram homologados entrega externa de e-mails, pagamentos/webhooks reais, DataJud com credenciais reais, scanner, HTTPS público, Docker/Linux ou restauração completa de backup. Os testes da interface são comportamentais em ambiente JavaScript; não houve inspeção visual em navegador.

Seletores percorrem páginas para atender carteiras maiores que 50 registros; para grandes volumes, autocomplete no servidor é uma evolução de desempenho. O financeiro atual continua com lançamentos manuais agrupados por vencimento: não registra data efetiva de pagamento nem equivale a fluxo de caixa conciliado.

## Lacunas de produto que permanecem no roadmap

| Evolução | Entrega necessária para considerar pronta |
|---|---|
| Contratos de honorários e parcelas por processo | Contrato, geração de parcelas, baixa com data efetiva, revisão/cancelamento auditados e relatórios por caso. |
| CRM | Oportunidades, histórico de contatos, propostas, responsáveis e conversão para cliente/processo. |
| Controladoria e workflow | Etapas configuráveis, dependências, checklists, segunda conferência e alçadas. |
| Financeiro avançado | Integração com recebimentos do cliente final, conciliação, centros de custo e contabilidade/fiscal. |
| Automações judiciais | Fonte contratada/autorizada, sincronização, tratamento de falhas e conferência profissional de prazos. A consulta DataJud atual é manual. |
| Recursos avançados de documentos/portal | Versionamento, assinatura eletrônica documental e mensagens/solicitações com rastreabilidade. |

Esses pontos exigem fluxos completos e critérios de aceite próprios. Não são anunciados como implementados nesta revisão; o produto pode ser avaliado como núcleo de gestão jurídica, sem alegar equivalência funcional aos planos avançados das referências.
