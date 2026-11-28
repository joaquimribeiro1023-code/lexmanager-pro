# Telas complementares — 10/11/2026

A revisão da navegação encontrou as telas principais presentes. Esta entrega completa quatro consultas que estavam limitadas às listas, formulários de edição ou resumos.

| Tela | Como acessar | Conteúdo e permissão |
|---|---|---|
| `frontend/processo.html?id=ID` | Processos → Ver processo; processos recentes do dashboard | Identificação, descrição, cliente, responsável, prazos, compromissos e documentos. ADMIN, ADVOGADO, ESTAGIARIO e SECRETARIA, respeitando responsabilidade e sigilo. |
| `frontend/cliente.html?id=ID` | Clientes → Ver ficha | Contatos, observações internas e processos vinculados com paginação. ADMIN, ADVOGADO e SECRETARIA. Cliente desativado permanece disponível para reativação na lista, sem abrir a ficha. |
| `frontend/auditoria.html` | Menu Auditoria; Administração → Atividade administrativa → Ver histórico | Histórico com filtros por ação, área e período; paginação por cursor. Somente ADMIN do escritório. Não retorna o campo de detalhes da auditoria nem credenciais. |
| `frontend/portal-cobrancas.html` | Portal → Cobranças → Ver todas | Receitas compartilhadas, valores, vencimento e situação, com filtros e paginação. Somente CLIENTE vinculado a cadastro ativo do próprio escritório. |

As telas incluem carregamento, lista vazia, falha e nova tentativa. A ficha de processo oferece criação de prazo/compromisso conforme o perfil, acesso à legislação e download de documentos. A ficha de cliente oferece edição, criação de processo e, para ADMIN, convite ao portal. Os formulários recebem o cliente/processo selecionado e a edição por ID também funciona para registros fora da primeira página da lista.

## API

- `GET /api/v1/processos?cliente=ID`: filtra processos do cliente dentro da autorização existente.
- `GET /api/v1/prazos?processo=ID` e `GET /api/v1/agenda?processo=ID`: filtram os vínculos sem ampliar acesso.
- `GET /api/v1/documentos?processo=ID`: filtra documentos e mantém sigilo e responsabilidade. Os três tipos de lista continuam com até 50 itens por página e cursor `antes`.
- `GET /api/v1/administracao/auditoria`: aceita `antes`, `acao`, `entidade`, `dataInicio` e `dataFim`; retorna `{itens, proximoCursor}`. Data final inclusiva, filtros validados e SQL parametrizado.
- `GET /api/v1/portal/cobrancas`: aceita `antes` e `situacao=PENDENTE|PAGO|VENCIDO`; retorna até 50 cobranças. Escritório e cliente são derivados da sessão e conferidos a cada página.

Não exige migração nem configuração privada nova. Em desenvolvimento, o frontend é servido diretamente; em produção, recompile e reinicie o backend para disponibilizar as novas consultas.

## Validação e limites

Os testes de fichas, auditoria e cobranças verificam permissões, consultas isoladas por escritório, filtros, paginação, proteção do HTML, respostas atrasadas e recuperação de falhas. A validação visual usa navegador e API com dados fictícios, sem acessar o banco ou sessões reais. As capturas ficam em `docs/evidencias/telas-*.png`.

Resultados desta entrega: TypeScript e build aprovados; suíte geral com **310 testes, 306 aprovados, 2 ignorados e 2 falhas anteriores** pela ausência de `database/lexmanager_completo_2026.sql`; testes de implantação **12/12** e navegador **6/6** aprovados; triagem do repositório sem padrões detectados. O teste de navegador isolado é `node --test backend/tests/e2e-telas-novas-browser.test.mjs`, executado separadamente da suíte unitária.

A suíte também identificou que a ferramenta de preços estava novamente criando a conexão manual sem TLS. Foi restabelecida a chamada a `conexaoBanco()` já prevista na correção de segurança; os testes de TLS e identidade do servidor passaram.

Cobranças no portal são consultas aos lançamentos compartilhados; o pagamento e a baixa continuam sob responsabilidade do escritório. Os totais dessa tela representam os registros carregados, identificados como tal. Não foram criados dados de demonstração na aplicação real.

Contratos de honorários, CRM, mensagens, assinatura de documentos e relatórios PDF/Excel continuam descritos como evolução nos requisitos: dependem de regras e serviços próprios, além de telas.
