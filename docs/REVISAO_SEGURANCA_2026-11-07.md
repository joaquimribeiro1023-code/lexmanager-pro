# Revisão de segurança — 7 de novembro de 2026

**Atualização:** este documento registra o diagnóstico anterior às correções.
Os problemas selecionados foram implementados no código local; comportamentos,
configuração necessária e resultados estão em
[Correções de segurança](CORRECOES_SEGURANCA_2026-11-07.md).

Revisão do código e da configuração disponíveis nesta pasta. Nenhum código da aplicação, credencial, migração ou dado de negócio foi alterado para corrigir os achados. Foram executados testes existentes, auditoria de dependências e provas isoladas com dados fictícios. O relatório não inclui valores de senhas, chaves, tokens nem dados de clientes.

Há falhas confirmadas de autorização e encerramento de sessão, além de problemas de transporte que se tornam relevantes em determinadas configurações. Não foi identificada uma vulnerabilidade crítica confirmada. A configuração local atual é de desenvolvimento e precisa ser tratada como tal antes de permitir acesso com dados reais.

**Escopo e limites**

Foram revisados autenticação, sessões, MFA, recuperação e convites; papéis e isolamento entre escritórios; CRUD, portal, documentos, exportação, notificações, integrações jurídicas, cobrança e webhook; frontend HTML/JavaScript; configuração HTTP, Docker/Compose, CI, scripts administrativos, publicação e backups.

A análise usa os arquivos locais, sem referência a um commit: Git não está disponível neste ambiente. Não houve pentest contra uma instalação publicada, acesso ao MySQL real, envio de e-mail externo, execução de migrações ou restauração de backups. A pasta `database/` constava do inventário inicial, mas não estava disponível quando ocorreram os testes e a leitura independente dos SQL. A causa dessa mudança não foi determinada; por isso, a auditoria dos SQL/seeds e da estrutura efetivamente instalada permanece incompleta.

A gravidade abaixo considera impacto e condições necessárias. Um achado condicionado a banco remoto ou acesso prévio ao token não significa que essa exploração esteja ocorrendo na instalação atual.

| ID | Gravidade | Problema | Condição principal |
| --- | --- | --- | --- |
| S01 | Alta, condicional | TLS do MySQL não exige validação do hostname | Banco remoto, TLS habilitado e atacante capaz de interceptar a conexão com certificado aceito pela CA |
| S02 | Média | Resumo por e-mail revela agenda fora da permissão do estagiário | Notificações e preferência do usuário habilitadas |
| S03 | Média | Logout comum não revoga o JWT | Atacante já obteve uma cópia válida do token |
| S04 | Média | Script de preços ignora TLS do banco | Execução da ferramenta contra MySQL remoto |
| S05 | Média, condicional | SMTP em portas alternativas pode aceitar transporte sem TLS | Porta diferente de 465/587 e ausência/remoção de STARTTLS |
| S06 | Média | Recuperação e reenvio permitem invalidar links e enviar mensagens repetidamente | Conhecimento do e-mail; limites atuais são por IP |
| S07 | Média, disponibilidade | Dez tentativas incorretas bloqueiam login de outra pessoa | Conhecimento do e-mail; sessões já abertas não são encerradas |
| C01 | Alta se exposto | Ambiente de desenvolvimento permite HTTP e exceções locais | Uso em rede com dados reais ou publicação/proxy sem configuração de produção |
| C02 | Média, configuração | Aplicação local usa conta root do MySQL | Comprometimento da aplicação ou uso indevido das credenciais |
| C03 | Média, condicional | Backups comprimidos não são criptografados | Acesso ao arquivo, cópia indevida ou comprometimento do destino |

**S01 — TLS do MySQL sem validação do hostname**

Onde corrigir: `backend/src/config/database.ts:9` e `backend/scripts/lib/ambiente.mjs:17`.

As duas fábricas de conexão configuram `ssl.rejectUnauthorized: true`, mas omitem `ssl.verifyIdentity: true`. Na versão instalada, `mysql2@3.24.6`, a validação do nome do servidor depende explicitamente dessa segunda opção. Quando ela está ausente, o driver seleciona um callback que aceita o nome apresentado, embora continue validando a cadeia de confiança.

Um atacante que consiga interceptar/redirecionar a conexão e apresentar um certificado aceito pela CA configurada, mas emitido para outro endereço, pode personificar o banco. Isso afeta a confidencialidade e a integridade das consultas. Não significa que qualquer certificado autoassinado seja aceito. A configuração observada usa banco local, portanto não foi demonstrado um ataque de rede na instalação atual.

Correção: adicionar `verifyIdentity: true` nos dois objetos TLS, conservar `rejectUnauthorized: true` e usar `DB_HOST` compatível com o certificado. Ao usar MySQL por rede externa, exigir TLS também na validação de ambiente. A rede interna do Compose tem um modelo de exposição diferente e deve ser avaliada separadamente.

```ts
ssl: {
  rejectUnauthorized: true,
  verifyIdentity: true,
  // Preservar o carregamento de CA já existente, quando configurado.
}
```

Evidência: no driver instalado, `lib/base/connection.js:430` e `:450` selecionam a checagem por essa opção; `lib/connection_config.js:170` define o padrão de `rejectUnauthorized`, sem habilitar `verifyIdentity`. Uma prova sem rede, com configuração e certificado fictícios, confirmou que a opção permanece indefinida e que o callback selecionado aceita o nome divergente; `tls.checkServerIdentity` rejeita o mesmo caso com `ERR_TLS_CERT_ALTNAME_INVALID`.

Validação após a correção: uma conexão TLS com cadeia confiável e hostname incorreto deve falhar; com hostname e cadeia corretos deve funcionar, tanto na API quanto nos scripts. A seleção está no [código oficial do mysql2 na versão usada](https://github.com/sidorares/node-mysql2/blob/v3.24.6/lib/base/connection.js#L450).

**S02 — Notificações contornam a permissão de agenda do estagiário**

Onde corrigir: `backend/src/services/notificacoes.ts:87`. Comparar com a regra de leitura em `backend/src/routes/crud.ts:26`.

Na API, estagiários só consultam compromissos vinculados a processos sob sua responsabilidade. No resumo diário, a condição específica desse papel exige apenas que o compromisso tenha um processo. A condição anterior aceita qualquer processo não sigiloso do escritório, mesmo quando atribuído a outra pessoa.

Impacto: o e-mail pode incluir título do compromisso, data, horário, local e número de processo que a API impede esse estagiário de consultar. O conteúdo é montado em `notificacoes.ts:65`. O problema ocorre dentro do mesmo escritório; não foi observado acesso entre escritórios nem liberação de processos sigilosos por esse caminho. O próprio usuário pode habilitar sua preferência de avisos.

Correção: aplicar também `p.responsavel_id = ?` para `ESTAGIARIO`, vinculando o ID do destinatário. Compartilhar a política de autorização entre API, exportações e notificações evita novas divergências.

Evidência: o código atual foi exercitado em memória, com as consultas reais de agenda executadas em SQLite e envio substituído por captura. Com um processo não sigiloso de outro responsável, a política da API retornou zero itens, mas o resumo enviou um e-mail contendo o compromisso e o número do processo alheio. Nenhum e-mail externo foi enviado.

Validação após a correção: cobrir estagiário responsável e não responsável, processo sigiloso e não sigiloso, compromisso sem processo e escritórios diferentes. O conteúdo do resumo deve respeitar o mesmo acesso da API.

**S03 — Logout comum não invalida a sessão no servidor**

Onde corrigir: `backend/src/routes/auth.ts:277` e `backend/src/middleware/security.ts:11`. O frontend chama essa operação em `frontend/js/api.js:9`.

O logout remove o cookie do navegador, mas não altera a versão da sessão no banco nem revoga o JWT. Uma cópia obtida antes do logout continua aceita até a expiração, por no máximo quatro horas desde a emissão. A prova isolada chamou o handler atual e depois o middleware: o cookie foi apagado, não houve alteração no banco e o JWT copiado continuou aceito.

Isso exige comprometimento prévio do token; não é um método de obter o JWT. Já existe revogação global em `/logout-todos`, `auth.ts:340`, e alterações de senha, perfil e MFA também revogam versões antigas.

Correção preferida: identificar sessões individualmente, por exemplo com `jti` aleatório e registro revogável no servidor, e revogar a sessão corrente no logout. Alternativa menor: incrementar `sessao_versao` ao sair, deixando claro que isso encerra também os outros dispositivos. Uma lista de revogação precisa expirar entradas e ser compartilhada entre instâncias.

Validação após a correção: guardar um cookie de teste, executar logout e reapresentar esse cookie deve resultar em 401. Também validar o comportamento esperado dos demais dispositivos. A invalidação no servidor é a orientação da [OWASP para encerramento de sessão](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html#manual-session-expiration).

**S04 — Ferramenta de preços abre conexão sem TLS**

Onde corrigir: `backend/scripts/configurar-precos.mjs:2` e `:9`.

O comando `npm run definir-preco` cria sua própria conexão MySQL, sem a opção `ssl`. Ele ignora `DB_SSL`, `DB_SSL_CA_FILE` e o carregamento comum de segredos por arquivo. Assim, uma configuração segura da API não se aplica automaticamente a essa ferramenta. Um servidor que exige transporte seguro pode rejeitá-la; um servidor permissivo permite a operação sem TLS.

Correção: importar `conexaoBanco` de `./lib/ambiente.mjs` e usar `mysql.createConnection(conexaoBanco())`, depois de corrigir S01. Remover o carregamento de ambiente independente que possa fazer o script usar um arquivo diferente do esperado.

Validação após a correção: executar contra uma fixture TLS, confirmar validação de CA e hostname e verificar uso de `DB_PASSWORD_FILE`. Não foi executada alteração real de preços nesta revisão.

**S05 — SMTP admite transporte sem TLS em portas alternativas**

Onde corrigir: `backend/src/services/email.ts:23`.

O transporte usa TLS implícito na porta 465 e exige STARTTLS na 587. Nas outras portas aceitas pela configuração, o upgrade fica oportunista. Um servidor sem STARTTLS, ou uma interferência que remova seu anúncio, pode levar ao envio de credenciais SMTP e mensagens sem criptografia. As mensagens contêm convites, links de recuperação e informações de compromissos.

A configuração local observada usa porta 465; portanto, este achado não comprova exposição atual do SMTP. O próprio teste `backend/tests/email-smtp.test.mjs` exerce envio com `NODE_ENV=production` contra um servidor local sem STARTTLS em porta alternativa, e passou nesta revisão.

Correção: preservar `secure: porta === 465` e exigir `requireTLS: porta !== 465`, mantendo validação de certificado. Outra opção é restringir explicitamente as combinações de porta e modo TLS suportadas. Testes locais devem usar fixture TLS ou uma dependência substituída no teste, sem criar uma exceção insegura de produção.

Validação após a correção: servidor sem STARTTLS deve ser recusado antes de AUTH/DATA; servidor com TLS válido deve funcionar; certificados inválidos devem ser recusados. A [documentação oficial do Nodemailer](https://nodemailer.com/smtp#tls-options) explica a diferença entre TLS oportunista e obrigatório.

**S06 — Pedidos anônimos podem substituir links legítimos de recuperação/ativação**

Onde corrigir: `backend/src/routes/auth.ts:122`, `:159` e `:172`.

Os endpoints de recuperação e reenvio limitam cinco pedidos por hora e por IP. Não há limite compartilhado por destinatário, cooldown de reenvio ou outra proteção equivalente por conta. Um solicitante que conhece o e-mail pode gerar novos pedidos, invalidando links enviados anteriormente e produzindo mensagens repetidas. Diversos IPs ampliam o abuso.

Em `/esqueci-senha`, os tokens anteriores são invalidados e o novo token é confirmado no banco antes do envio. Se o envio falhar, os links anteriores continuam inutilizados. Em `/reenviar-confirmacao`, o envio ocorre dentro da transação e falhas causam rollback; nesse segundo fluxo não se deve afirmar invalidação persistente após falha de SMTP. Manter SMTP dentro da transação também ocupa conexão e locks durante uma operação externa.

Impacto: interrupção temporária da recuperação/ativação, abuso de envio e consumo de recursos. Isso não permite descobrir tokens nem assumir uma conta.

Correção: combinar limites por origem, destinatário e volume global em armazenamento compartilhado; aplicar cooldown por conta e fila/outbox para entrega. Evitar que todo novo pedido anônimo revogue imediatamente links legítimos ainda válidos. Os tokens precisam continuar aleatórios, com prazo e uso único; ao concluir a redefinição, revogar todos os demais. Preservar respostas genéricas para não revelar contas existentes.

Validação após a correção: pedidos de IPs diferentes para o mesmo endereço devem respeitar o cooldown; falha de envio não deve inutilizar silenciosamente o único link já entregue; consumir um token deve impedir seu reuso e revogar os demais. A [OWASP recomenda controle de pedidos por conta](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html#forgot-password-request).

**S07 — Bloqueio de login pode ser provocado por terceiros**

Onde avaliar: `backend/src/routes/auth.ts:224`, `:229`, `:243` e `:249`.

Dez falhas bloqueiam uma conta por quinze minutos. O limite da rota permite quinze tentativas por IP nesse período. Logo, alguém que conhece um e-mail consegue provocar o bloqueio de novos logins com dez senhas incorretas, sem possuir credenciais. A senha correta também é recusada durante o bloqueio. Sessões já abertas permanecem válidas.

O bloqueio protege contra tentativas de adivinhar senhas, mas traz esse custo de disponibilidade. Ajustar a política combinando conta, origem e risco, com atrasos progressivos e um caminho seguro de recuperação, sem simplesmente retirar a proteção contra força bruta.

Validação após o ajuste: manter proteção contra ataques distribuídos e verificar que uma única origem não consegue impedir repetidamente o titular de autenticar. Este item foi confirmado pela lógica e pelos limites do código; não foram feitas tentativas contra contas reais.

**C01 — Configuração local de desenvolvimento e exposição de rede**

Onde avaliar: `backend/.env:3`, `:5`, `:16` e `:19`; `backend/src/server.ts:462`; `backend/src/middleware/security.ts:15`; `backend/src/routes/auth.ts:30`; `backend/src/services/email.ts:46` e `:82`.

O ambiente local usa `NODE_ENV=development`, URL HTTP, confirmação automática de e-mail para testes locais e ausência de scanner. O cookie só recebe `Secure` em produção. O servidor é iniciado sem endereço de bind explícito, permitindo escutar nas interfaces disponíveis conforme o sistema operacional. O acesso efetivo depende também do firewall, que não foi homologado nesta revisão.

Se o sistema for utilizado por Wi-Fi com HTTP e dados reais, credenciais e sessões trafegam sem a proteção de TLS. Arquivos enviados em desenvolvimento podem passar sem antivírus. Esses comportamentos são relevantes antes de permitir uso fora do computador de desenvolvimento.

A confirmação automática é restrita a sockets loopback e só vale para novos escritórios. Não há bypass direto dessa flag no cadastro de clientes. Entretanto, um proxy/túnel local exposto faz visitantes remotos aparecerem como loopback. Nesse cenário, a exceção pode se tornar acessível remotamente. Se também não houver provedor de e-mail configurado, a regra de links de desenvolvimento pode devolver links de recuperação ao solicitante remoto. Essa combinação não foi observada como uma instalação publicada e não se aplica a `NODE_ENV=production`.

Correção: usar bind em loopback como padrão de desenvolvimento; manter `DEV_AUTO_VERIFY_EMAIL=false` fora de fixtures isoladas; publicar com `NODE_ENV=production`, HTTPS e scanner, usando o roteiro de deploy. Não colocar um túnel público à frente do modo de desenvolvimento. A validação de produção já exige HTTPS, scanner e desativa a flag; essa proteção deve ser preservada.

**C02 — Conta root do banco na configuração local**

Onde corrigir: `backend/.env:9`. Avaliar também o fallback de desenvolvimento em `backend/src/config/database.ts:7`.

A configuração efetivamente carregada usa `DB_USER=root`. Isso aumenta o impacto de eventual comprometimento da aplicação ou das credenciais: a conta pode ter acesso além das tabelas e operações necessárias ao sistema. Não foi consultado `SHOW GRANTS`, portanto os privilégios efetivos não foram medidos.

Correção: criar usuário próprio com apenas as permissões de execução necessárias, mantendo migrações e backup com identidades separadas. O provisionamento de produção em `deploy/mysql/01-users.sh` já segue essa separação. A inicialização em produção rejeita `DB_USER=root`; o achado refere-se ao ambiente local, especialmente se usado com dados reais.

**C03 — Backups têm compressão e hashes, mas não criptografia**

Onde corrigir: `deploy/backup.sh:40` e `:44`; `scripts/backup_local.ps1:72` e `:85`; `backend/scripts/backup-migracao.mjs:22`.

ZIP/GZIP/TAR não protegem a confidencialidade dos arquivos. O backup Linux inclui também `secrets.tar.gz` com chaves e credenciais, junto dos dados e documentos. O snapshot de migração contém dump do banco, incluindo dados de negócio e hashes de senha. A revisão confirmou a presença desse tipo de registro em snapshots locais sem divulgar conteúdo.

Há controles positivos: arquivos ignorados na publicação, diretórios restritos no fluxo Linux e manifestos de integridade. Nos snapshots Windows examinados não foram encontradas permissões amplas para Everyone, Authenticated Users ou BUILTIN Users. Portanto, não há demonstração de leitura indevida local. O risco está na cópia/roubo dos arquivos ou no destino de armazenamento comprometido; um volume externo criptografado é possível, mas não é exigido nem comprovado pelo script.

Correção: criptografar e autenticar o backup antes de armazenar/copiar para um destino externo, ou exigir armazenamento criptografado comprovado; guardar a chave de recuperação separadamente; restringir ACL no Windows; definir retenção e validar restauração. Incluir documentos e chaves no planejamento de recuperação sem reunir todos os fatores de proteção no mesmo arquivo desprotegido. Checksums atuais detectam corrupção, mas não impedem alteração por quem consegue substituir também o manifesto.

**Reforços recomendados**

- Ações administrativas sensíveis: `backend/src/routes/usuarios.ts:135` redefine o MFA de outra conta com apenas uma sessão ADMIN, sem pedir autenticação recente. Exigir senha e segundo fator recentes para remover MFA, promover administradores e operações equivalentes. Não foi identificado um bypass que transforme um usuário comum em administrador por essa rota.
- MFA obrigatório para administradores: `frontend/js/layout.js:99` apenas exibe aviso. Aplicar eventual obrigatoriedade no backend, com fluxo de recuperação definido.
- Concorrência de uploads: `backend/src/routes/documentos.ts:70` recebe o arquivo e executa o scanner antes da verificação final de cota em `:85`. Já há limite de 10 MB e 30 uploads por IP a cada cinco minutos. Acrescentar limite de concorrência por escritório e global, reserva de capacidade temporária e limpeza após interrupção do processo. Não foi executado teste de saturação.
- Auditoria contínua de dependências: `.github/workflows/ci.yml:56` e `:109` usam `--no-audit` sem etapa independente de auditoria. Acrescentar verificação periódica e na CI, com tratamento definido para indisponibilidade do serviço e vulnerabilidades relevantes. O resultado limpo de hoje não cobre avisos futuros.
- Segredos na distribuição manual: `.env`, `.env2`, documentos privados e `.migration-backups` estão ignorados no Git/Docker, mas copiar ou compactar a pasta inteira pode incluí-los. Usar uma lista explícita de arquivos de entrega. A existência local de credenciais não comprova vazamento; só é necessário revogá-las se houver exposição ou compartilhamento indevido.
- Tokens em páginas: em `frontend/js/solicitar-acesso.js:4`, considerar remover o fragmento da barra imediatamente após ler o token, mantendo-o apenas em memória. Hoje a limpeza ocorre após o envio. Essa medida reduz retenção acidental; não foi demonstrada exfiltração.

**Proteções verificadas**

Não foram confirmados SQL injection, DOM XSS, CSRF, IDOR entre escritórios, SSRF ou path traversal nos caminhos revisados. Isso delimita o resultado da revisão e não prova ausência dessas classes em qualquer cenário.

As consultas inspecionadas usam parâmetros e listas de campos/tabelas permitidos; referências e acessos conferem o escritório. A API valida papéis no servidor e reconsulta a situação do usuário. JWT verifica algoritmo, emissor, público e versão; cookies são HttpOnly e SameSite Strict. O perfil salvo no navegador é revalidado e não determina a autorização da API.

MFA usa segredo cifrado, proteção contra reuso de TOTP e códigos de recuperação com hash e consumo atômico. Convites e recuperação usam tokens aleatórios com hash, expiração e validação transacional. CSP restringe scripts e conexões à mesma origem; o frontend escapa as entradas textuais revisadas. Documentos ficam fora da árvore pública, recebem nomes internos aleatórios e são baixados como anexos. O webhook de cobrança verifica assinatura e consulta o provedor.

O Compose mantém MySQL sem porta publicada para o host, usa conta de aplicação separada, executa a aplicação sem root e aplica restrições ao contêiner. A publicação Docker usa lista de arquivos permitidos e não inclui `.env` ou documentos privados.

**Validação realizada**

| Verificação | Resultado |
| --- | --- |
| `npm audit --json` | Zero vulnerabilidades conhecidas informadas pelo registro; 154 dependências contabilizadas, incluindo desenvolvimento |
| TypeScript, via `npm run check` | Aprovado |
| Testes da aplicação, via `npm run check` | 244 testes: 240 aprovados, 2 falharam, 2 ignorados |
| Falhas de migração | `ENOENT` para `database/lexmanager_completo_2026.sql`; leitura do instalador e comparação do manifesto de esquema |
| `npm run test:deploy`, executado separadamente | 6 testes aprovados |
| `node backend/scripts/verificar-repositorio.mjs` | 283 arquivos verificados, sem ocorrência dos padrões cobertos; modo sem Git |
| Prova isolada de notificações | API: 0 itens autorizados; resumo: e-mail com compromisso de outro responsável |
| Prova isolada de logout | Cookie apagado; JWT copiado ainda aceito; sem alteração no banco |
| Prova isolada de TLS MySQL | Configuração omite verificação de nome; certificado fictício divergente só é recusado com a checagem de identidade |

O teste completo não ficou verde por causa dos dois testes dependentes do SQL ausente. Não foi executada a suíte E2E contra MySQL nem validado backup/restauração real. O resultado do npm audit cobre os avisos conhecidos do ecossistema npm naquele momento; não é uma auditoria das imagens Docker, do sistema operacional ou das falhas de lógica do projeto.

**Ordem de correção sugerida**

1. Se houver uso em rede com dados reais, ajustar primeiro o ambiente, HTTPS, usuário de banco e scanner. Confirmar onde o sistema está efetivamente publicado.
2. Corrigir a identidade TLS do MySQL e padronizar a conexão do script de preços antes de usar banco remoto.
3. Corrigir a autorização dos resumos por e-mail e adicionar o caso de regressão de estagiário sem vínculo.
4. Revogar a sessão no logout comum e verificar a reutilização do cookie anterior.
5. Tornar TLS obrigatório no SMTP e acrescentar cooldown/limites por conta à recuperação e à ativação.
6. Ajustar a política de bloqueio, exigir autenticação recente nas ações administrativas e proteger os backups.
7. Restabelecer a disponibilidade dos SQL corretos, repetir os testes de migração e executar E2E em banco descartável, com dois escritórios e todos os papéis. Homologar a implantação e a restauração antes de considerar a revisão concluída também em produção.
