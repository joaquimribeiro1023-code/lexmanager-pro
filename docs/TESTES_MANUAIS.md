# Roteiro de homologação manual

Atualizado em **01/11/2026**. Use dados fictícios e ambiente de teste separado. A revisão executou testes automatizados, incluindo HTTP com MySQL real em bancos dedicados; os resultados finais e limites estão em [REVISAO_PROJETO_2026-11-01.md](REVISAO_PROJETO_2026-11-01.md). Este roteiro orienta a validação de navegador e dos provedores que continua necessária no ambiente escolhido.

## Preparação

1. Siga o [README](../README.md), preserve as configurações existentes e aplique as migrações previstas para a versão. Execute `npm run check` e `npm run test:e2e` na pasta `backend`, com as credenciais necessárias para criar somente bancos de teste. O runner E2E cria e remove bancos `lexmanager_teste_*`; não aponta a aplicação de teste para os dados em uso.
2. Inicie o servidor e confira `/api/v1/health` e `/api/v1/ready`. Para homologação de produção, execute também `npm run prepublicacao` e trate as pendências no servidor escolhido. Passar nesses comandos não publica o sistema nem comprova entrega externa.

## Cadastro, sessão e equipe

3. Em `cadastro.html`, crie dois escritórios fictícios com e-mails distintos, um por vez. O cadastro exige confirmação de e-mail; não deve autenticar automaticamente uma conta sem confirmação. No desenvolvimento local, o link só aparece quando o ambiente permite; com provedor, confira a mensagem recebida.
4. Repetir e-mail não deve criar escritório órfão; a resposta pública permanece genérica. Confira senhas divergentes, curtas e entradas inválidas. Não é necessário usar dados pessoais reais para testar.
5. Faça login em cada escritório em perfis de navegador separados. Confira nome/perfil/escritório no menu, troca de conta e logout. Se houver falha de conexão, a tela deve indicar o erro.
6. Em Equipe, convide funcionário: o ADMIN escolhe nome, e-mail e perfil, sem criar senha para o destinatário. Abra o link, crie a senha e entre com a identidade do convidado. Reenviar deve invalidar o link anterior; cancelar ou expirar deve impedir ativação.
7. Exercite separadamente a alternativa de solicitação de funcionário e aprovação. O link genérico de funcionário não deve criar conta de cliente. CLIENTE entra somente pelo convite pessoal do Portal de clientes.
8. Confira os papéis: só ADMIN gerencia equipe/aprovações; ADMIN e FINANCEIRO usam lançamentos; SECRETARIA não grava prazos; ESTAGIARIO só altera tarefas/prazos atribuídos a si e deve respeitar a responsabilidade/sigilo dos processos.
9. Desative funcionário e tente consultar a API com a sessão anterior. O acesso deve ser recusado na próxima requisição. Exercite o limite do plano com a opção de limite ativa.

## Clientes, processos e operação diária

10. Cadastre PF/PJ com CPF/CNPJ de teste válidos e inválidos, confira rótulos/máscaras e duplicidade. Crie processo vinculado e use os atalhos para continuar o cadastro ou emitir convite.
11. Em carteira com mais de 50 clientes, processos e usuários fictícios, confira a disponibilidade dos registros antigos nos seletores de processos, prazos, documentos, portal, legislação e consulta judicial. Os seletores não devem parar na primeira página.
12. Desative um cliente com processo/documento/portal. O histórico permanece; a conta no portal perde acesso. A aba Desativados deve permitir reativar com confirmação, sem devolver automaticamente o acesso ao portal.
13. Crie processo sigiloso e teste com ADMIN, responsável e outro usuário do mesmo escritório. Tente também referências de outro escritório; consultas/gravações devem ser recusadas quando não houver acesso.
14. Registre prazo com segundos no horário. Editar outro campo deve preservar a data; alterar data deve exigir justificativa e registrar histórico. O atalho Concluir deve respeitar a responsabilidade do usuário.
15. No assistente, confira a estimativa com o calendário oficial aplicável antes de registrar. Alterar início, quantidade, recesso ou feriados após calcular deve exigir novo cálculo. Duas respostas em ordem invertida não podem exibir uma prévia antiga com dados novos.
16. Crie prazo aberto e tarefa pendente com vencimento passado, inclusive no mesmo dia com hora anterior. Confira abas Atrasados/Atrasadas e avisos do dashboard. Concluir/cancelar deve retirar o prazo dos atrasados; concluir deve retirar a tarefa. Itens sigilosos alheios não podem vazar nos contadores.
17. Crie compromissos e tarefas em situações diferentes. O cartão do quadro do dashboard deve abrir a etapa e a busca da tarefa correspondente. Compare horários e datas no navegador, inclusive em tela pequena.
18. Faça buscas e troque abas rapidamente; depois pressione Carregar mais repetidamente. A lista deve corresponder ao filtro mais recente e não duplicar registros.

## Financeiro, documentos e portal

19. Registre receita e despesa com cliente opcional, baixa/reabertura e compartilhamento. Rejeite valor inválido ou fração de centavo. Confira que os totais mensais usam o vencimento do lançamento pago; isso não demonstra recebimento conciliado nem registra data de pagamento.
20. Envie um PDF de teste, baixe e compare o conteúdo. Confira tipos/tamanho permitidos e limite de armazenamento. ESTAGIARIO precisa escolher processo autorizado; não pode enviar arquivo solto. Download de outro escritório deve ser recusado.
21. Convide cliente pelo cadastro selecionado. O e-mail pode ser sugerido a partir do cadastro; com mais de 50 clientes, o antigo também deve estar disponível. Cliente ativa uma vez e vê apenas processos permitidos do próprio vínculo e documentos, compromissos e lançamentos liberados.
22. Revogue compartilhamento e confira nova consulta/download no portal. Processo sigiloso deve ficar oculto. CLIENTE não deve abrir páginas administrativas nem obter dados de outro cliente/escritório.
23. Só ADMIN deve receber a ação Excluir documento. Cancelar a confirmação não pode enviar exclusão; confirmar remove o acesso do escritório e portal e registra auditoria. Use apenas arquivo descartável.
24. Em Administração, exporte JSON e pacote com documentos. Confira dados do escritório, ausência de senhas/tokens/segredos e manifesto de arquivos indisponíveis. Após bloqueio comercial de alterações, a consulta e a exportação devem continuar disponíveis.

## Recuperação, provedores e operação

25. Solicite redefinição de senha e use o link uma vez. A nova senha deve funcionar; o link reutilizado e as sessões anteriores devem falhar.
26. Ative MFA, guarde os códigos apresentados, saia e teste TOTP. Use um código de recuperação e tente reutilizá-lo; a segunda tentativa deve falhar. Regenerar/desativar/resetar MFA deve revogar sessões conforme o fluxo; ADMIN só redefine MFA de outro colaborador do mesmo escritório.
27. Configure notificações em ambiente de homologação e habilite a preferência de uma conta fictícia. Confira conteúdo/permissões, envio diário e tentativa após falha. Mensagem aceita pelo provedor não comprova leitura pelo destinatário.
28. Com chave autorizada, execute consulta manual DataJud para um processo público e confira o aviso de origem/limitação. Indisponibilidade ou processo não encontrado devem ter mensagem compreensível. O teste não comprova monitoramento automático.
29. Homologue Mercado Pago com credenciais e destinatários de teste próprios: checkout, pagamento aprovado/recusado, repetição de webhook, timeout, competência antiga, reembolso/contestação e cancelamento. Siga [COBRANCA_E_CONCILIACAO.md](COBRANCA_E_CONCILIACAO.md). A suíte local usa provedor simulado; não demonstra cobrança real aprovada. Nunca use o módulo Financeiro do escritório como prova de pagamento da mensalidade SaaS.
30. No servidor de destino, homologue HTTPS, cookies, envio real, scanner, reinício e persistência. Gere backup do banco, documentos e chaves e ensaie restauração em ambiente separado conforme os guias de operação. Registre o que foi efetivamente testado e qualquer pendência.
31. Se usar `preview.html`, confirme sua identificação como demonstração. O dashboard autenticado deve mostrar somente dados do escritório consultados no banco.

Registre versão, ambiente, resultado e evidência de cada cenário executado. A assinatura eletrônica documental, contratos/parcelas de honorários, CRM, workflow configurável e contabilidade completa continuam recursos futuros; este roteiro não os considera entregues.
