# Funcionalidade e publicação do LexManager

> **Registro histórico.** Este documento descreve uma etapa anterior e pode conter estados/comandos superados. Para uso atual, consulte o [índice da documentação](README.md) e o [README do projeto](../README.md).

Revisão de 29/10/2026, baseada no código desta pasta, na configuração local verificada sem divulgar segredos e em consultas somente de leitura ao MySQL.

## Parecer

O projeto tem um núcleo de gestão implementado e conexão local funcionando. A configuração atual é de desenvolvimento e não está pronta para ser promovida diretamente a produção. As pendências combinam configuração, operação, algumas correções de código e comprovação dos fluxos completos.

Na revisão anterior desta sessão, a API respondeu HTTP 200 em `/api/v1/health` e `/api/v1/ready`; TypeScript, build e 50 testes existentes foram aprovados. Esses testes não equivalem a testar todos os fluxos com navegador, banco, e-mail e pagamentos reais.

## O que já está implementado

| Área | Implementação encontrada | Limite da conclusão |
|---|---|---|
| Acesso | Cadastro de escritório, aprovação/convites, confirmação de e-mail, login, cookie de sessão, logout, recuperação de senha e MFA TOTP | Entrega real de e-mail e fluxos completos ainda precisam ser homologados |
| Gestão | Clientes, processos, prazos, tarefas, agenda, financeiro básico, equipe e dashboard | Não equivale a contabilidade, emissão fiscal ou gestão completa de contratos |
| Documentos | Upload, validação de conteúdo, cotas, download restrito e compartilhamento com portal | Scanner, persistência e recuperação precisam funcionar no servidor |
| Portal | Convite, ativação e consulta dos itens autorizados do cliente | É necessário comprovar isolamento com dois escritórios e perfis diferentes |
| Prazos | Cálculo auxiliar e gravação com conferência humana, calendários e feriados auxiliares | Não interpreta automaticamente intimações nem mantém todos os calendários de tribunais |
| DataJud | Consulta manual de metadados públicos por CNJ, em lista limitada de tribunais | Falta chave configurada; não há sincronização automática de todos os tribunais |
| Assinaturas | Integração Mercado Pago, checkout, webhook autenticado, sincronização e cancelamento na API | Configuração, correção de inadimplência, interface e homologação pendentes |
| Exportação | Exportação JSON das entidades principais pela Administração | Não inclui arquivos binários nem todas as entidades e históricos recentes |
| Backup | Scripts locais de backup, agendamento Windows e restauração de conferência | Existência dos scripts não comprova operação, cópia externa nem restauração no servidor |

Documentos antigos que dizem que recuperação de senha, exportação e gateway ainda não existem estão desatualizados em relação ao código.

## Configurações pendentes comprovadas

| Item | Estado local observado | Ação e critério de conclusão |
|---|---|---|
| Ambiente de produção | `NODE_ENV=development`; confirmação automática de desenvolvimento habilitada | Preparar ambiente separado, configurar `NODE_ENV=production`, desativar a opção de desenvolvimento e testar o boot com as configurações reais |
| URL pública | `APP_PUBLIC_URL` não usa HTTPS | Disponibilizar uma URL estável com certificado válido e configurar o proxy conforme a hospedagem |
| E-mail | Remetente e Resend vazios; SMTP ausente | Configurar um provedor e testar cadastro, confirmação, convite e recuperação com entrega real |
| MySQL | Usuário atual é `root` | Criar conta da aplicação com privilégios limitados e credenciais próprias de produção; separar as contas de migração e backup |
| Antivírus | `CLAMSCAN_PATH` vazio | Instalar scanner compatível, manter assinaturas atualizadas e testar upload válido e rejeição pelo scanner |
| Notificações | Coluna `usuarios.notificacoes_email` e tabela `notificacoes_enviadas` ausentes | Se oferecer resumo diário, fazer backup, aplicar a migração específica e validar agendamento/entrega. Caso o recurso seja adiado, desativá-lo explicitamente |
| Mercado Pago | `MP_ACCESS_TOKEN` e `MP_WEBHOOK_SECRET` ausentes | Configurar e homologar a integração antes de cobrar |
| DataJud | `DATAJUD_API_KEY` ausente | Configurar e testar se a consulta externa fizer parte da versão oferecida |

O próprio `backend/src/server.ts:455` impede o boot de produção com a combinação atual de URL sem HTTPS, e-mail ausente, scanner ausente e usuário root. Trocar somente `NODE_ENV` não resolve essas dependências.

O arquivo carregado pelos scripts é `backend/.env`, e não o `.env2` aberto no editor. Credenciais de produção devem ficar no ambiente privado do servidor. O `.gitignore` do projeto não cobre `.env2`; os padrões de exclusão e o empacotamento precisam ser ajustados antes de compartilhar ou versionar arquivos com segredos.

## Trabalho de código e operação antes de publicar

1. **Preparar uma implantação reproduzível.** Definir onde executar Node.js continuamente, MySQL e o scanner; preservar as pastas `frontend` e `backend` usadas pelo servidor. Usar `npm run build` e `npm start`, a partir de `backend`, com reinício automático, HTTPS e configuração de proxy adequada. Não foi encontrada configuração de deploy, serviço ou pipeline no repositório; isso não prova que nenhuma infraestrutura exista fora dele.
2. **Garantir persistência dos documentos.** O caminho atual é `process.cwd()/arquivos_privados`, em `backend/src/routes/documentos.ts:14`. Configurar disco persistente nesse caminho, ou adaptar o armazenamento à hospedagem escolhida. Validar que um documento permanece disponível depois de reiniciar e depois de atualizar a aplicação.
3. **Operar e testar backups.** Cobrir banco, documentos e recuperação das chaves necessárias. Manter cópia protegida fora do servidor e comprovar restauração em ambiente separado. O agendamento Windows atual usa sessão interativa, e precisa ser adequado a execução sem usuário conectado. A sequência dump/cópia de arquivos também precisa de um procedimento que garanta consistência durante uploads e exclusões.
4. **Corrigir a proteção de diretório da restauração.** `scripts/restaurar_backup.ps1:80` remove recursivamente o diretório informado por `PastaDocumentos` quando ele já existe. Validar o caminho absoluto e limitar o destino de restauração antes de entregar esse procedimento a operadores. O script não foi executado nesta revisão.
5. **Adicionar acompanhamento operacional.** Configurar coleta de erros, disponibilidade, falhas de backup, scanner, espaço em disco e banco. Definir atualização, reversão de deploy e encerramento do processo sem interromper operações em andamento. Os endpoints existentes não verificam todas essas dependências.
6. **Homologar autorização e fluxos completos.** Testar em ambiente separado dois escritórios e todos os perfis: acesso por IDs de outro escritório, processos sigilosos, portal, documentos compartilhados/revogados, cliente inativo, recuperação de senha/MFA, revogação de sessão, limite do plano e exportação.
7. **Completar recuperação de acesso administrativo.** Já há reset de MFA por outro administrador do mesmo escritório em `backend/src/routes/usuarios.ts:69`. Falta uma interface para essa operação e uma solução para o administrador único que perde o autenticador, como códigos de recuperação ou procedimento de suporte com verificação de identidade.
8. **Concluir os textos e procedimentos de privacidade.** `frontend/termos.html` e `frontend/privacidade.html` ainda contêm campos como razão social, CPF/CNPJ, cidade e contato. Preencher e revisar os textos conforme a operação real; definir retenção, atendimento, exportação, exclusão e resposta a incidentes. A existência das páginas não comprova conformidade.
9. **Unificar as instruções de instalação.** Criar um `.env.example` sem segredos, alinhar README/início rápido/migrações e explicitar o que cada diagnóstico verifica. O modelo citado pelas instruções não existe nesta cópia.

Se o MySQL de produção ficar em uma conexão remota que exija TLS, adaptar `backend/src/config/database.ts`: a conexão atual não oferece configuração de TLS.

## Pendências adicionais para vender assinaturas

### Correção de inadimplência

Em `backend/src/routes/cobranca.ts:64`, a conciliação procura qualquer pagamento histórico aprovado com o valor do plano. Se encontrar, pode marcar a assinatura como ativa e apagar `data_fim`, sem conferir o período pago. Isso pode desfazer a carência de uma cobrança recente recusada, aplicada em `:113`.

Em `:107`, a aprovação de uma fatura também libera acesso sem comparar competências. Portanto eventos fora de ordem e sincronização de faturas antigas precisam de tratamento por período/vencimento. O achado foi confirmado por leitura das condições e consultas; não houve teste no provedor nem cobrança real nesta revisão.

Antes de ativar a venda, corrigir a regra e testar pagamento aprovado, recusa posterior, mensalidade antiga repetida, eventos fora de ordem, cancelamento e falhas de rede. Acrescentar reconciliação periódica, já que hoje a atualização depende de webhook ou ação manual.

### Oferta e operação comercial

- Os três planos ativos no MySQL local estão com `preco_mensal=0.00`. O endpoint de contratação recusa valores não positivos. Definir preços e limites antes de habilitar cobrança.
- Os limites atuais de usuários são 1, 10 e 100, e os limites de processos ativos estão nulos, equivalendo a ausência desse limite. Alinhar esses valores à oferta apresentada ao cliente.
- O cancelamento já existe na API, mas a tela de assinatura oferece iniciar e sincronizar; completar a interface ou definir atendimento operacional explícito.
- Homologar webhook, pagamento aprovado/recusado, cancelamento e estados repetidos no Mercado Pago. Definir o tratamento de reembolsos e da operação fiscal conforme o modelo adotado.
- Planejar suporte do operador: a Administração existente é do escritório autenticado, e não um painel global para gerir todos os contratantes.

Esses itens de cobrança não impedem um piloto sem cobrança automática; impedem tratar a integração atual como uma operação comercial já validada.

## Sequência de entrega

| Etapa | Entrega verificável |
|---|---|
| 1. Homologação funcional | E-mail e schema necessários configurados; cadastro, confirmação, login, CRUD, documentos, portal e recuperação funcionando em ambiente separado |
| 2. Preparação operacional | Servidor com HTTPS, conta MySQL restrita, scanner, volume persistente, reinício, logs/alertas e restauração comprovada |
| 3. Piloto controlado | Fluxos aprovados por um escritório piloto; isolamento de escritórios e perfis comprovado; textos e suporte definidos |
| 4. Venda de assinaturas | Regra de inadimplência corrigida, preços/limites definidos, operação de cancelamento/recuperação pronta e pagamentos homologados |

## Referências externas consultadas

As recomendações de execução em produção, HTTPS e reinício acompanham a documentação oficial do Express: [confiabilidade e implantação](https://expressjs.com/en/advanced/best-practice-performance/) e [segurança](https://expressjs.com/en/advanced/best-practice-security/).

A definição dos controles de acesso, cópias de segurança separadas e procedimentos sobre dados pessoais deve considerar a operação real e as orientações do [guia de segurança da informação da ANPD](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia-vf.pdf/@@display-file/file).

Nenhuma configuração da aplicação, dado do banco ou serviço externo foi alterado para produzir este plano. Não foi realizado deploy, enviado e-mail ou efetuada cobrança.
