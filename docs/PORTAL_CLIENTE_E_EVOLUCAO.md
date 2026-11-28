# Portal do cliente — implementação inicial e plano de evolução

> **Registro histórico.** Este documento descreve uma etapa anterior e pode conter estados/comandos superados. Para uso atual, consulte o [índice da documentação](README.md) e o [README do projeto](../README.md).

Este documento registra uma etapa anterior do projeto. Para o fluxo atual de convite, reenvio, cancelamento e segurança, consulte [Fluxo de acesso](FLUXO_DE_ACESSO.md) e o README.

## Entregue no código deste pacote

1. Cadastro público de **escritório** continua exclusivo para administrador do novo tenant. O público não pode se cadastrar como cliente de um escritório existente.
2. **ADMIN** encontra a página `portal-admin.html`, seleciona um cliente ativo, informa o endereço do próprio cliente e gera convite válido por 48 h.
3. O token é salvo somente como hash. Em produção, o convite é enviado ao endereço informado pelo serviço de e-mail configurado; em desenvolvimento, a interface mostra um link local para teste. Um cliente pode ter uma conta ativa no portal; a emissão de novo convite revoga o anterior. A ativação confere novamente se o cliente continua ativo.
4. Ao abrir `ativar-cliente.html?token=...`, o convidado cadastra seu nome e senha. A ativação cria `usuarios.papel=CLIENTE` com vínculo a `usuarios.cliente_id`.
5. O `portal.html` lista processos vinculados, compromissos futuros explicitamente liberados e relacionados aos processos, cobranças expressamente liberadas desse cadastro e documentos expressamente liberados no painel de documentos.
6. Um cliente não acessa CRUDs do escritório, dashboard interno, usuários, planos ou documentos de terceiros. Todos os filtros são aplicados **no backend**.
7. Usuários CLIENTE não contam para o limite interno de colaboradores dos planos. O limite existente ainda não trata outros recursos do portal.

## Instalação

- **Instalação nova:** `database/lexmanager_express.sql` (nunca em banco que já possui dados).
- **Banco existente:** faça backup do banco e dos arquivos privados e execute `database/migracao_revisao_2026.sql`. O script consolida as alterações de portal e segurança, verifica colunas/índices antes de criá-los, não confirma e-mails antigos automaticamente e não altera datas de assinatura. Ele pode ser repetido após falha parcial, mas ainda deve ser ensaiado em uma cópia do banco antes da produção.
- `migracao_portal_cliente.sql` e `migracao_seguranca_v2.sql` são scripts legados; não execute junto com a migração consolidada.
- Convites antigos não possuem um campo de revogação separado até a migração ser aplicada; após a migração, reemitir convite invalida os pendentes anteriores.

## Testes manuais mínimos

1. Criar um escritório A, dois clientes A1 e A2, e um processo para cada.
2. Criar um documento vinculado ao processo A1; conferir que ele NÃO aparece no portal até o advogado permitir compartilhamento.
3. Como ADMIN, gerar convite para A1 em `/api/v1/portal/admin/convites`. Ativar, fazer logout, entrar como CLIENTE e conferir apenas processos/documentos de A1.
4. Confirmar que CLIENTE recebe 403 em `/api/v1/processos`, `/api/v1/dashboard`, `/api/v1/usuarios`, `/api/v1/assinatura` e `/api/v1/documentos` (roteamento interno).
5. Confirmar que link de convite utilizado ou vencido retorna erro.
6. Criar escritório B, cliente B1 e documento B1; testar que cliente A1 não obtém acesso a B1 por manipulação de IDs.
7. Após revogar compartilhamento de documento A1, confirmar que a listagem e download do portal retornam acesso negado.
8. Confirmar que usuários de portal NÃO bloqueiam limite de colaboradores internos de assinatura.

## Limitações para produção

- A ativação do cliente convidado é vinculada a convite de uso único; o endereço recebe o link quando o provedor de e-mail de produção está configurado. Ainda não há troca/validação posterior do e-mail do cliente, aprovação de documentos, assinatura eletrônica ou mensageria.
- MFA e revogação global de sessões existem para usuários internos; recuperação de senha e recuperação do segundo fator ainda não existem.
- Os limites de SaaS e cobrança ainda não são aplicados automaticamente, apenas consulta e limite de equipe.
- A exposição de títulos de agenda/processos/honorários exige revisão de privacidade e autorização documental do escritório.
- Não existem testes integrados ou ensaios de intrusão executados neste ambiente. Não habilitar em produção com dados jurídicos reais antes de verificação independente.

## Requisitos futuros por fase

- **RF-CL-01:** multi-contato por cliente PJ com aprovadores e políticas de acesso.
- **RF-CL-02:** documento por destinatário, não somente por cliente vinculado ao caso.
- **RF-CL-03:** envio de documento pelo cliente com aprovação prévia do escritório.
- **RF-CL-04:** notificações e mensagens com criptografia em trânsito e retenção definida.
- **RF-CL-05:** geração e revogação de novos convites, bloqueios e trocas de e-mail auditadas.
- **RF-CL-06:** termo de aceite e confirmação de endereço por canal transacional.
- **RF-CL-07:** disponibilidade e status de processos exibidos segundo política definida por advogado responsável.

## Privacidade por padrão

Documentos, compromissos e cobranças estão privados por padrão. O escritório deve liberar explicitamente na tela de Documentos, Agenda ou Financeiro. Compromisso só pode ser compartilhado se tiver processo; cobrança só se tiver cliente vinculado. Um registro liberado continua visível apenas ao cliente associado no mesmo escritório.
