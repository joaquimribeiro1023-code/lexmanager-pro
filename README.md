# LexManager

Gestão de escritórios de advocacia com frontend HTML/CSS/JavaScript, backend Node.js/Express/TypeScript e MySQL 8. A aplicação serve interface e API na mesma origem. Utilize Node.js 24 e mantenha o MySQL disponível.

## Interface de demonstração

![Dashboard do LexManager com dados fictícios](docs/imagens/dashboard-demo.png)

Captura real de `frontend/preview.html` em navegador com perfil separado. Nomes, processos e valores são fictícios; a prévia não acessa API, banco ou sessão real. Ela apresenta o layout do dashboard e seus atalhos.

## Navegação do repositório

- [Índice da documentação](docs/README.md): arquitetura, negócio, regras, operação e histórico.
- [Contribuições](CONTRIBUTING.md) e [política de segurança](SECURITY.md): como propor alterações e comunicar vulnerabilidades.
- [Verificações de CI](.github/workflows): automação dos checks do repositório.
- [Preparar o envio ao GitHub](docs/PUBLICAR_GITHUB.md): conferir o commit, criar o remoto e validar a primeira execução das Actions.
- [Licença do código próprio](LICENSE) e [avisos de terceiros](THIRD_PARTY_NOTICES.md): direitos de uso e componentes distribuídos. O código próprio mantém direitos reservados.

A disponibilização do repositório e a execução de CI são distintas da homologação dos provedores e do servidor de produção descrita adiante.

Preparação de **02/11/2026**: modelos de ambiente higienizados, verificador `npm run repo:verificar`, CI em Windows/Ubuntu com Node 24 e MySQL de teste, documentação de segurança/contribuição e avisos de terceiros. A captura acima usa a demo isolada. Configurações privadas continuam fora do versionamento.

## Novidades de 21/12/2026 — automações e conta limitada do MySQL

**Automações** (menu *Administração*, só administrador): 18 regras prontas no formato "quando acontecer X, faça Y", agrupadas por assunto. Cada uma é ligada, ajustada e **simulada** (botão *Simular agora*: mostra o que faria, sem gravar nem enviar nada) na própria tela.

| Grupo | Regra | Quando | Então |
|---|---|---|---|
| Prazos e processos | Avisar prazo vencido | Prazo passa da data e continua em aberto (últimos 7 dias) | Avisa o responsável (e, por padrão, os administradores); avisa de novo se a data mudar e vencer outra vez |
| | Prazo com responsável desativado | Prazo em aberto com alguém cuja conta foi desativada | Avisa os administradores |
| | Lembrete de audiência | Audiência no próximo dia útil (na sexta, inclui fim de semana e segunda) | Avisa o responsável; opcional: e-mail ao cliente (só se o compromisso aparecer no portal; sem título nem observações internas); opcional: incluir reuniões |
| | Revisar processo parado | Processo ativo sem movimentação há N dias (padrão 60) | Tarefa de revisão; repete a cada N dias parado |
| | Tarefas de encerramento | Processo encerrado | Lista de tarefas editável (prestar contas, devolver documentos, arquivar) |
| Publicações do DJEN | Avisar sobre publicação nova | Publicação ligada a processo | Avisa o responsável (opcional: administradores, se não houver), sem texto nem nome do cliente |
| | Tarefa para analisar publicação | Publicação nova | Tarefa "Analisar publicação" para o responsável |
| | Publicações esquecidas | Publicações sem leitura há N dias (padrão 2) | Um aviso por dia aos administradores, com a quantidade |
| Financeiro | Lembrar antes do vencimento | Receita **compartilhada com o cliente** vence em até N dias (padrão 3) | Um lembrete por e-mail ao cliente |
| | Lembrar parcela atrasada | Receita compartilhada vencida há N dias (padrão 3) | Um lembrete por e-mail ao cliente |
| | Renovar contrato de honorários | Contrato vigente termina em até N dias (padrão 30) | Tarefa de renovação |
| | Cobrar honorários de êxito | Processo com contrato de êxito/misto (ou % de êxito) é encerrado | Tarefa de cobrança |
| | Resumo mensal de horas | Começa um mês | Horas faturáveis e valor do mês anterior, por cliente, aos administradores (e ao Financeiro) |
| Clientes, comercial e portal | Tarefas para cliente novo | Cliente cadastrado | Lista padrão de tarefas (até 10, editável) |
| | Retomar oportunidade parada | Oportunidade em aberto no funil sem movimentação há N dias (padrão 15) | Tarefa de retorno; repete a cada período |
| | Avisar o cliente de documento novo | Documento compartilhado no portal | Um e-mail por cliente com acesso ao portal, listando os documentos |
| | Pedido de acesso esquecido | Pedido de acesso pendente há N dias (padrão 2) | Lembra os administradores |
| | Convite do portal expirado | Convite expira sem uso | Avisa quem convidou |

- **Avisos:** os avisos à equipe aparecem no botão **Avisos** (ícone de caixa de entrada, ao lado do sino), com contador e "Marcar todos como lidos", e também chegam por e-mail quando o envio estiver configurado. Cada pessoa vê só os seus. Tabela `avisos`.
- **Horário comercial:** e-mails a **clientes** só saem em dias úteis (sem fim de semana nem os dias sem expediente cadastrados pelo escritório), das 8h às 18h. Fora disso, nada é reservado e o envio acontece no próximo horário. Ajuste com `AUTOMACOES_HORARIO_CLIENTE=8-18` no `.env`.
- **Tarefas:** toda tarefa precisa de responsável; quando a regra não define um e o processo não tem, a tarefa vai para o administrador do escritório.
- O servidor confere as regras ligadas **a cada 15 minutos** (e há o botão **Executar agora**, no máximo uma vez por minuto). Cada ação é registrada em `automacoes_execucoes` com chave única: **nunca se repete**, nem com o servidor reiniciado. O histórico aparece na tela.
- As regras de evento só olham o que acontecer **depois de ligadas** (não disparam lote antigo) e todas ficam pausadas se a assinatura do escritório não estiver em dia.
- "Movimentação" do processo = publicação, prazo, compromisso, documento ou alteração registrada na auditoria.
- Falha de envio de e-mail fica registrada como **Falhou** no histórico e não é repetida (evita mensagem em dobro).
- Variável opcional `AUTOMACOES_ATIVAS=false` desliga a rodada automática.
- **Só para testes:** `AUTOMACOES_IGNORAR_ASSINATURA=true` deixa as automações (tela e rodada) funcionarem mesmo com a assinatura vencida. Não use em produção; volte para `false` depois dos testes.

**Migrações obrigatórias:** `migracao_automacoes_2026_12_21.sql` e `migracao_avisos_2026_12_21.sql` (faça backup e rode `npm run migrar -- --arquivo NOME.sql` para cada uma).

**Conta limitada do MySQL:** o servidor deve usar uma conta só com `SELECT, INSERT, UPDATE, DELETE` no banco do sistema (`DB_USER`/`DB_PASSWORD` no `.env`). A conta administrativa (root), que cria tabelas e faz backup, fica em `backend/.env.migracao` (fora do git, mesmo formato: `DB_USER=` e `DB_PASSWORD=`). `npm run migrar`, `npm run backup:migracao` e os testes `test:e2e` usam o `.env.migracao` automaticamente; sem ele, usam o `.env`. Para criar a conta da aplicação:

```sql
CREATE USER 'lexmanager_app'@'localhost' IDENTIFIED BY 'uma-senha-forte';
GRANT SELECT, INSERT, UPDATE, DELETE ON lexmanager_express.* TO 'lexmanager_app'@'localhost';
```

## Novidades de 02/12/2026 — publicações do DJEN

**Publicações** (menu *Gestão jurídica*): o sistema busca no **Diário de Justiça Eletrônico Nacional (DJEN)**, pela API pública e gratuita do CNJ, as intimações e comunicações das OABs cadastradas pelo escritório.

- Cadastre a OAB de cada advogado (número + UF) na própria tela. A primeira busca traz os últimos 30 dias; depois o sistema busca sozinho **a cada 6 horas** (e há o botão **Buscar agora**, no máximo a cada 5 minutos).
- Cada publicação entra **uma vez só** e é **ligada ao processo** quando o número confere (também as que chegaram antes de o processo ser cadastrado).
- Lista **Não lidas / Todas**, busca no texto, **marcar como lida** (fica registrado quem leu), **Criar prazo** (abre o prazo novo já com processo, título e origem preenchidos) e **Ver no tribunal** (só links `https` de domínios `.jus.br`).
- O número de não lidas aparece no item do menu.
- **Sigilo:** publicação de processo sigiloso só aparece para o responsável e o administrador; o estagiário vê só as dos próprios processos. Financeiro não acessa. Cadastrar OAB, buscar agora e ligar a processo: administrador e advogado.
- O texto do Diário é guardado como texto puro (sem HTML) e sempre exibido escapado.
- É um apoio: **não substitui a leitura do Diário nem a conferência nos autos**.
- Variável opcional `DJEN_SINCRONIZACAO_ATIVA=false` desliga a busca automática. Sem OAB cadastrada, o servidor não faz nenhuma chamada ao CNJ.

**Migrações obrigatórias do DJEN:** `migracao_publicacoes_djen_2026_12_02.sql` cria as tabelas; `migracao_djen_cursor_2026_12_03.sql` adiciona os cursores de retomada. Ambas entram no fluxo normal de `npm run migrar`; ao atualizar um banco existente, faça backup e aplique a nova migração explicitamente.
## Novidades de 26/11/2026 — página inicial nova, Pessoas e telas juntadas

**Página inicial (`index.html`)** refeita com o método scroll-craft: a página é o próprio LexManager funcionando com dados fictícios (rótulo "Demonstração · dados fictícios"). Ao rolar, a intimação vira prazo em dias úteis, o contrato vira parcelas e, no ponto alto, a mesma tela passa para a visão do cliente: tudo o que o portal não mostra é **lacrado**, com a mesma regra do servidor (`backend/src/routes/portal.ts`). O botão **Ver como Escritório / Cliente** no topo faz o mesmo na hora. O campo "Nome do seu escritório", no fim, abre o cadastro já preenchido (guardado só na aba, nunca na URL). Arquivos: `index.html`, `css/inicio.css`, `js/inicio.js` e o motor `js/scrollcraft.js` + `css/scrollcraft.css` (MIT, licença em `js/scrollcraft.LICENSE.txt`; não editar o motor). Com "reduzir movimento" ligado, tudo aparece completo, sem animação de posição.

**Pessoas:** Clientes e Equipe ficaram no mesmo item do menu, com as abas Acesso ao portal e Solicitações. O botão **+ Cadastrar pessoa** pergunta "Cliente ou colaborador?" e abre o formulário certo. Os cadastros continuam separados por baixo (cliente é ficha com CPF/CNPJ; colaborador é conta com perfil e convite, só o administrador cria). Advogado e secretaria veem só Clientes, com o botão "Novo cliente".

**Favoritos no menu:** passe o mouse numa tela do menu lateral e clique na estrela. Ela sobe para **PRINCIPAL** (depois de Dashboard, Processos e Pessoas) e sai da seção de origem; clique de novo para tirar. Até 12 favoritos, **salvos na conta** (acompanham a pessoa em qualquer computador ou celular; cada pessoa só vê os seus) e copiados no navegador para o menu abrir na hora. Favoritar não libera telas que o perfil não pode abrir. No celular a estrela fica sempre visível. **Requer a migração** `database/migracao_favoritos_menu_2026_11_26.sql` (acrescenta a coluna `usuarios.favoritos_menu`; não apaga dados): `npm run migrar -- --arquivo migracao_favoritos_menu_2026_11_26.sql`. Antes dela, os favoritos continuam funcionando só no navegador.

**Telas juntadas:**

| Antes | Agora |
|---|---|
| `esqueci-senha.html` + `redefinir-senha.html` | `redefinir-senha.html`: sem link pede o e-mail; com link define a nova senha (convites da equipe continuam iguais). A tela antiga redireciona. |
| `portal-compromissos.html` + `portal-documentos.html` | Dentro de `portal.html`: "Ver todos" carrega a lista completa no próprio painel. As telas antigas redirecionam. |

## Novidades de 23/11/2026 — telas agrupadas e mecânicas do OfficeManager

**Menu mais enxuto:** telas afins viraram abas de um único item, com a barra de abas no topo de cada tela.

| Item do menu | Abas |
|---|---|
| Agenda | Compromissos · Prazos · Tarefas |
| Ferramentas jurídicas | Calcular prazos · Consulta CNJ · Legislação |
| Pessoas (desde 26/11) | Clientes · Equipe · Acesso ao portal · Solicitações (com o contador de pendências) |

Cada perfil só vê as abas que pode abrir; grupo com uma aba só mostra o nome da tela, sem abas.

**Mecânicas novas** (seção *Comercial e financeiro* do menu):

| Tela | O que faz | Quem acessa |
|---|---|---|
| `horas.html` | Horas trabalhadas por cliente/processo, faturáveis ou internas, com valor da hora. Cada pessoa lança e altera só as próprias; advogado e financeiro veem as da equipe (sem processo sigiloso alheio). | Toda a equipe |
| `oportunidades.html` | Funil comercial: prospecção → proposta → negociação → ganha/perdida, com avanço em um clique. **Oportunidade ganha vira contrato de honorários** (uma vez). | Admin, Advogado, Secretaria |
| `contratos.html` | Contratos de honorários (fixos, mensais/partido, êxito, fixo + êxito), vínculo opcional ao processo, aba "Vencem em 30 dias". **Gerar parcelas** lança os honorários a receber no Financeiro. | Admin, Advogado, Financeiro (parcelas: Admin e Financeiro) |
| `financeiro.html` | Categoria, centro de custo, **data do pagamento** (o "recebido no mês" passa a usar a data real) e **repetir todo mês** (2 a 36 meses) ao criar. | Admin, Financeiro |
| `relatorios.html` | Fluxo de caixa do ano (previsto × realizado, por categoria e centro de custo) e horas por cliente com **recebido por hora**. | Fluxo: Admin, Financeiro · Horas: também Advogado |

**Migração obrigatória para usar as telas novas:** `database/migracao_honorarios_horas_crm_2026_11_23.sql` (acrescenta 4 colunas em `lancamentos` e cria `apontamentos`, `contratos` e `oportunidades`; não apaga dados). Depois do backup: `npm run migrar -- --arquivo migracao_honorarios_horas_crm_2026_11_23.sql` ou execute o arquivo no MySQL Workbench. Antes dela, o Financeiro continua funcionando como antes e as telas novas avisam que o banco precisa de migração.

## Estado desta versão — 01/11/2026

Implementados: gestão de clientes/processos/prazos/tarefas/agenda/financeiro, documentos privados, portal do cliente, recuperação de senha, MFA com códigos de recuperação, exportação, consulta manual DataJud e cobrança recorrente com conciliação por período.

A [revisão do projeto de 01/11/2026](docs/REVISAO_PROJETO_2026-11-01.md) registra a comparação com softwares jurídicos/GitHub, as correções, os testes e as lacunas de produto. Esta versão inclui reativação auditada de clientes, filtros e avisos de atrasos, exclusão de documentos pela interface do administrador e seletores que percorrem páginas. Foram corrigidas falhas de concorrência em senha/vínculo de cliente, permissões de estagiários e consistência da conciliação. **Não exige nova migração SQL.**

Validação desta revisão: **222 testes da aplicação + 32 HTTP/MySQL + 6 de implantação aprovados**; auditoria das dependências de produção sem vulnerabilidades reportadas. A pré-publicação ainda identifica pendências de configuração do ambiente de desenvolvimento; consulte o relatório antes de operar publicamente.

A implantação Docker inclui MySQL, contas separadas, persistência dos documentos, ClamAV e proxy HTTPS. Ela precisa ser executada e homologada no servidor de destino. A existência dos arquivos e dos testes locais não comprova operação de serviços externos nem publicação concluída.

Os dados da empresa, os preços e os provedores externos ainda devem ser configurados pelo operador. Os documentos legais usam variáveis de ambiente; a inicialização em produção recusa campos obrigatórios vazios. Não há exclusão automática dos dados após cancelamento.

## Desenvolvimento local

Na pasta `backend`:

```powershell
npm ci
# Somente em uma instalação nova: copie .env.example para .env e preencha.
# Se .env já existe, preserve-o; não copie o modelo sobre suas chaves.
npm run build
npm run diagnosticar
npm run dev
```

Abra `http://localhost:3001/login.html`, usando a porta definida em `PORT` se ela for diferente. O arquivo carregado é **backend/.env**. `.env2` não é selecionado automaticamente. Para escolher outro arquivo, defina `DOTENV_CONFIG_PATH` explicitamente. Variáveis já fornecidas pelo servidor prevalecem sobre o arquivo.

Se a porta 3001 estiver ocupada por outro projeto, use `PORT=3002` e ajuste a porta de `APP_PUBLIC_URL` em `backend/.env`. O auxiliar `iniciar_porta_3002.cmd` também inicia nessa porta. Nesse caso, abra `http://localhost:3002/login.html`. A configuração deste workspace usa Live Server em 5501 com proxy de `/api/v1` para `http://127.0.0.1:3002/api/v1`; o backend precisa estar iniciado em 3002. Após mudar o proxy, pare e inicie o Live Server para aplicar a configuração. Um HTTP 404 em `/api/v1/health` ou no login pode indicar que o proxy está apontando para outro servidor; confira com `npm run diagnosticar-api` na pasta `backend`.

Gere chaves aleatórias diferentes para JWT e MFA, sem substituir a chave MFA de um banco já em uso:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Confirmação e recuperação sem e-mail real só oferecem links em desenvolvimento e acesso local. Para o resumo diário, configure um provedor e `NOTIFICACOES_ATIVAS=true`; se optar por deixá-lo desligado no desenvolvimento, use `false`. Não utilize `npm run dev` para operar o servidor público.

Para testar a equipe sem o limite de funcionários, existe a opção local `LIMITE_FUNCIONARIOS_ATIVO=false`. Os valores dos planos continuam registrados; veja [como restaurar o limite](docs/LIMITE_FUNCIONARIOS_TESTES.md). Produção mantém o limite ativo.

### Testar no celular (rede local)

Os links de convite e de confirmação usam o endereço de `APP_PUBLIC_URL`. Com `localhost`, o celular tenta abrir o próprio aparelho e o site não carrega. Para testar dentro do seu Wi-Fi:

1. Descubra o IPv4 do computador (`ipconfig`), defina `APP_PUBLIC_URL=http://IP:3001` em `backend/.env` e reinicie o servidor.
2. No celular, ligado ao **mesmo Wi-Fi** e com os dados móveis desligados, abra `http://IP:3001/login.html`.
3. Se não abrir, o Firewall do Windows provavelmente bloqueia o Node.js porque a rede está como **Pública**. Em um PowerShell **como administrador**:

```powershell
Set-NetConnectionProfile -InterfaceAlias 'Wi-Fi' -NetworkCategory Private
New-NetFirewallRule -DisplayName 'LexManager teste rede local' -Direction Inbound -Protocol TCP -LocalPort 3001 -Action Allow -Profile Private -RemoteAddress LocalSubnet
# Para desfazer: Remove-NetFirewallRule -DisplayName 'LexManager teste rede local'
```

Uma regra de **bloqueio** vence uma de liberação: se existir bloqueio do `node.exe` para o perfil Particular, remova-o. Se ainda não abrir, o roteador pode estar isolando os aparelhos (comum em rede de convidados). O IP do computador pode mudar; reserve-o no roteador.

Isso serve só para teste: o tráfego não é criptografado e ninguém fora do seu Wi-Fi abre o link. Para convidar funcionários e clientes de qualquer lugar, publique o sistema com HTTPS (veja Publicação). Quando o endereço dos convites for `localhost`, um IP de rede local ou HTTP sem HTTPS, o sistema avisa o administrador a cada convite enviado e no início do servidor.

## Banco e migrações

Use uma conta própria para migrações. A conta da aplicação em produção recebe somente os privilégios necessários; o container já separa essas contas. Não registre segredos no código nem publique arquivos `.env*`, backups ou `deploy/secrets`.

**Banco novo e vazio**, com as credenciais administrativas temporariamente disponíveis para o comando:

```powershell
npm run migrar -- --instalar
```

O comando instala `database/lexmanager_completo_revisado_2026_11_07.sql`, que já reúne o instalador de 2026 e as migrações de notificações, MFA, cobrança e autocadastro. Registra checksum e pode ser repetido quando a instalação base estiver registrada. Não instala silenciosamente sobre um banco legado sem histórico.

**Banco existente**, depois de backup:

```powershell
npm run backup:migracao
npm run diagnosticar
```

Se o diagnóstico apontar tabelas ou colunas faltando, ensaie primeiro em uma cópia e depois aplique `npm run migrar -- --arquivo lexmanager_completo_revisado_2026_11_07.sql` (o arquivo é reexecutável e não apaga dados) ou abra-o no MySQL Workbench. Os arquivos antigos (`lexmanager_completo_2026.sql` e `migracao_*_2026.sql`) não estão mais na pasta `database/`; bancos que já os registraram continuam reconhecidos pelo runner.

O runner seleciona `DB_NAME`, suporta `DELIMITER`, impede concorrência de migrações e rejeita alteração em arquivo já registrado. DDL do MySQL faz commits implícitos: backup continua necessário. `npm run migrar -- --status` consulta o histórico.

Snapshots de atualizações anteriores não substituem o backup operacional dos documentos e das chaves. Nesta revisão de 01/11/2026, o diagnóstico do banco existente foi somente de leitura; as migrações e alterações de dados dos testes ocorreram em bancos temporários separados.

## Verificações

```powershell
npm run check
npm run test:e2e
npm run prepublicacao
```

- `check`: TypeScript e testes existentes de funções, APIs com dependências simuladas e interface. O runner compila os testes e usa Node, sem depender do processo auxiliar do `tsx`.
- `test:e2e`: cria bancos novos `lexmanager_teste_*` e testa HTTP com MySQL real. Requer conta administrativa no ambiente de teste; pode usar `.env.migracao` privado para essas credenciais. Não envia e-mails nem faz pagamentos externos. Os bancos e usuários criados pelo teste são removidos ao terminar.
- `prepublicacao`: verifica configuração de produção, documentos legais, esquema, diretório privado e executável antivírus. Pendências produzem saída diferente de zero. Não publica e não envia e-mails. Ainda é necessário testar HTTPS, entrega real, scanner, pagamentos e recuperação no servidor escolhido.
- `diagnosticar`: verifica todas as tabelas/colunas previstas nas migrações e as configurações locais sem imprimir segredos.
- `/api/v1/health`: conexão com MySQL. `/api/v1/ready`: esquema completo previsto e acesso ao armazenamento; pode retornar 503 enquanto faltam migrações.

O snapshot de atualização pode ser conferido com `npm run backup:verificar -- --ultimo`: restaura em banco temporário novo e confere integridade, sem sobrescrever o banco em uso. Use uma conta de manutenção para essa operação.

## Publicação

Siga [docs/DEPLOY_PRODUCAO.md](docs/DEPLOY_PRODUCAO.md). O roteiro prepara segredos persistentes, banco privado, migrações, scanner, volumes e HTTPS. Os campos do domínio, e-mail e identidade devem ser preenchidos antes de iniciar a aplicação pública.

No servidor Linux com Docker/Compose, o ponto inicial é:

```sh
node deploy/setup.mjs
# Preencha deploy/production.env e os arquivos de credenciais externas indicados no guia.
docker compose --env-file deploy/production.env config --quiet
docker compose --env-file deploy/production.env up -d --build
```

O setup nunca troca um segredo existente. Ao atualizar, preserve os volumes e as chaves. Não use `docker compose down -v` em um ambiente com dados que precisa manter. O app inicia sem usuário root, recebe encerramento gracioso e gera logs de erro/HTTP sem cookies ou query strings.

Se utilizar MySQL remoto que exija TLS, configure `DB_SSL=true` e, quando necessário, `DB_SSL_CA_FILE`. O primeiro deploy fornecido usa banco na rede privada do Compose, sem porta MySQL pública.

## Operação e módulos externos

- [Fluxo de acesso](docs/FLUXO_DE_ACESSO.md): cadastro de cliente com aprovação, convites, reenvio, cancelamento e ativação por perfil.
- [Acesso pelo celular](docs/ACESSO_PELO_CELULAR.md): teste na mesma rede Wi-Fi, endereço dos convites e diagnóstico de conexão.
- **Como cada pessoa entra:** o dono cria o escritório em `cadastro.html` e vira administrador. **Colaboradores** são convidados em *Equipe e permissões → Convidar colaborador* (nome, e-mail e perfil): recebem um link de 48 horas e uso único e **criam a própria senha**, que o administrador nunca conhece; *Reenviar convite* gera outro link e invalida o anterior. Quem preferir pode usar o link individual de cadastro em *Solicitações de acesso*, sujeito a aprovação. **Clientes** podem se cadastrar pelo link público do escritório, gerado em *Solicitações de acesso*, sem ficha prévia: informam os dados, criam a senha, confirmam o e-mail e aguardam o administrador conferir e criar ou vincular a ficha na aprovação. Esse link (`cadastro-cliente.html#escritorio=...`) atende vários clientes por 365 dias. O convite direto pelo *Portal de clientes* continua disponível para fichas existentes. Links genéricos antigos de cliente continuam inválidos. Todos usam a mesma tela de login.
- [Recuperação MFA](docs/RECUPERACAO_MFA.md): guarde os códigos exibidos uma vez; há reset por outro administrador do mesmo escritório, que exige a senha de quem redefine.
- **Código por e-mail** (*Meu perfil → Segurança da conta*): depois da senha, o sistema envia um código de 6 dígitos para o e-mail da conta. Vale 10 minutos, funciona uma vez, fica só na memória do servidor (como hash) e um novo envio só é aceito depois de 60 segundos; 5 erros descartam o código e 10 erros em 15 minutos suspendem a verificação da conta. Ativar exige a senha e um código recebido. Pode ser usado sozinho ou junto com o autenticador (qualquer um dos dois libera a entrada). Exige o SMTP configurado e a migração `database/migracao_mfa_email_2026_11_17.sql`. Se o e-mail parar de chegar, outro administrador redefine a verificação em *Equipe e permissões*.
- [Cobrança e conciliação](docs/COBRANCA_E_CONCILIACAO.md): configure preços, credenciais e webhooks somente quando for habilitar a oferta comercial. Nenhuma cobrança é feita apenas por instalar o projeto.
- [Operação e atendimento](docs/OPERACAO_E_ATENDIMENTO.md): recuperação, backup, privacidade e resposta a falhas.
- DataJud exige `DATAJUD_API_KEY`; a consulta é manual e de metadados públicos. O assistente de prazos exige conferência profissional e não interpreta automaticamente intimações.

Os relatórios antigos registram revisões anteriores. Para o estado atual, utilize este README, os guias acima e os resultados dos testes da versão que será publicada.
