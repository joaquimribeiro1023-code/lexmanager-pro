# Preparar e enviar ao GitHub

Preparação de **02/11/2026**. O código próprio mantém os direitos reservados em
[LICENSE](../LICENSE); os componentes de terceiros conservam suas próprias
[licenças e avisos](../THIRD_PARTY_NOTICES.md). Definir uma licença aberta exige
uma decisão explícita dos titulares.

## O que foi preparado

- Modelo de ambiente sem senhas/chaves e sem conta de e-mail pessoal.
- Verificador de credenciais e arquivos privados: `npm run repo:verificar`.
- CI em Ubuntu e Windows com Node 24; testes HTTP/MySQL em serviço descartável.
- Política de segurança, guia de contribuição e licenças das fontes locais.
- Índices da documentação e captura real da prévia com dados fictícios.

As configurações privadas da instalação foram preservadas. Retirar uma senha do
modelo não a revoga no provedor. Se o valor anterior foi enviado a terceiros ou
publicado, revogue essa credencial e configure uma nova localmente. A titularidade
dos ativos visuais ainda deve ser confirmada conforme os avisos de terceiros.

## Conferir os arquivos

Na pasta `backend`:

```sh
npm ci
npm run repo:verificar
npm run check
```

Use `npm run test:e2e` quando houver MySQL de teste e conta de manutenção
autorizada. A suíte cria e remove bancos próprios; não deve receber credenciais
de produção. O script de preparação da CI é exclusivo dos runners GitHub.

O verificador usa o Git, quando disponível, para conferir arquivos versionados,
novos arquivos não ignorados e o conteúdo preparado para commit. Assim, acrescentar
`.env` ao `.gitignore` depois de versioná-lo ou limpar o arquivo sem atualizar o
índice não oculta o problema. Sem Git, o comando faz uma triagem dos arquivos
locais, com escopo reduzido. Ele não analisa todo o histórico nem identifica
qualquer segredo possível.

## Criar o repositório

Esta cópia não possui diretório `.git` ou remoto configurado. Instale o Git antes
dos comandos seguintes. Para iniciar um histórico novo, na raiz do projeto:

```sh
git init -b main
git add .
git diff --cached --name-only
```

Confira a lista: não deve incluir ambiente privado, chaves, documentos de
clientes, backups, `node_modules` ou `dist`. Depois de preparar os arquivos, rode
novamente em `backend`:

```sh
npm run repo:verificar
```

Se corrigir um arquivo, use `git add` nele novamente antes de repetir a
verificação. Quando a revisão estiver concluída, na raiz:

```sh
git commit -m "Prepara LexManager para versionamento"
```

Crie o repositório na sua conta do GitHub e escolha a visibilidade de acordo com
a intenção de distribuição do código e dos ativos. Use a URL fornecida pelo
GitHub para configurar `origin` e enviar o commit. Não coloque um token na URL
nem em scripts do projeto. Siga o [roteiro oficial para enviar código local](https://docs.github.com/en/migrations/importing-source-code/using-the-command-line-to-import-source-code/adding-locally-hosted-code-to-github).

## Conferir a primeira execução remota

Em **Actions**, confira os jobs de check Ubuntu/Windows e E2E com MySQL. O
workflow usa credenciais sintéticas somente no serviço descartável; não requer
SMTP, Mercado Pago, DataJud ou banco real. A validação local do YAML não equivale
a executar esses jobs no GitHub.

Configure também as proteções de branch, os recursos de proteção de segredos
disponíveis na conta e o canal privado indicado em [SECURITY.md](../SECURITY.md).
Essas opções da conta não são ativadas apenas pela criação dos arquivos locais.

As pendências de [produção](DEPLOY_PRODUCAO.md) e a [revisão funcional de
01/11](REVISAO_PROJETO_2026-11-01.md) permanecem documentadas. Enviar o código ao
GitHub não inicia o servidor nem configura os provedores externos.
