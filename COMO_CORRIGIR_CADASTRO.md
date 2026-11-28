# Cadastro: diagnóstico e configuração local

Atualizado em **01/11/2026**. O [README](README.md) é a referência para instalação, migrações e configuração. Esta orientação substitui instruções antigas que mandavam sobrescrever o ambiente ou executar SQL legado diretamente.

## Preservar a instalação

1. Faça backup do banco, documentos e configurações antes de atualizar. Use uma cópia separada para ensaiar a atualização.
2. Preserve `backend/.env`. Se transferir o projeto para outra pasta, mantenha uma cópia privada desse arquivo para a mesma instalação. **Somente se ele não existir**, crie-o a partir de `backend/.env.example` e configure as credenciais. Não execute uma cópia do modelo sobre o arquivo existente.
3. Preserve especialmente a chave MFA de banco com usuários ativos. Rotação de credencial exposta exige procedimento próprio; trocar essa chave sem planejamento pode impedir a recuperação dos segredos existentes. Nunca envie arquivos de ambiente, backups ou links privados para terceiros.
4. No desenvolvimento, use `NODE_ENV=development` e `DEV_AUTO_VERIFY_EMAIL=false`. O arquivo padrão é `backend/.env`; para outro arquivo, selecione explicitamente `DOTENV_CONFIG_PATH`.

## Verificar o servidor

Na pasta `backend`:

```powershell
npm ci
npm run build
npm run diagnosticar
```

O diagnóstico consulta a configuração e o esquema sem imprimir credenciais. Se houver pendências, siga a seção de banco/migrações do [README](README.md) depois de backup. O runner atual registra o histórico e os checksums; não execute instalador completo sobre base com dados nem uma sequência arbitrária de migrações antigas pelo Workbench.

Depois de tratar as pendências:

```powershell
npm run dev
```

Em outro terminal na mesma pasta, execute `npm run diagnosticar-api`. Abra `http://localhost:3001/cadastro.html` pelo Express, com a porta efetivamente configurada; não use Go Live para executar a aplicação.

`GET /api/v1/health` é público e confirma conexão com MySQL. `GET /api/v1/ready` também verifica o esquema e armazenamento. Se health pedir autenticação, confira a porta e a instância em execução. Feche somente a instância antiga identificada ou ajuste `PORT`; alterar o banco não resolve uma conexão com o servidor errado.

## Comportamento esperado do cadastro

- O cadastro público cria escritório/ADMIN e trial em transação. O login exige confirmação de e-mail no fluxo normal.
- A resposta pública é genérica para e-mail novo ou já usado, inclusive com HTTP 201. Isso evita revelar a existência de contas. Não use erro 409 ou essa resposta para concluir que um endereço tem cadastro ou que uma nova conta foi criada.
- Com provedor configurado, confira o recebimento da confirmação. Link manual só aparece em desenvolvimento local quando autorizado pelo ambiente; não é uma garantia para acesso remoto.
- Para conta já existente, utilize os caminhos de login, confirmação ou recuperação de senha. Não repita cadastros para tentar recuperar acesso.
- A confirmação automática opcional destina-se apenas a testes locais descartáveis. O roteiro normal mantém a opção desativada e exercita a confirmação real.

## Interpretar falhas

| Sinal | Próximo passo |
|---|---|
| `ER_NO_SUCH_TABLE` ou `ER_BAD_FIELD_ERROR` | Conferir `npm run diagnosticar`, histórico e migrações no README; backup antes de atualizar. |
| `ER_ACCESS_DENIED_ERROR` | Conferir usuário, senha e privilégios do banco; migração não corrige credencial incorreta. |
| Plano Individual ativo ausente | Conferir o diagnóstico e a instalação/migração; não criar registros avulsos para contornar a estrutura. |
| Cadastro indisponível por envio | Conferir provedor e URL pública; em produção o cadastro depende da configuração de confirmação. |
| Erro de SMTP | Verificar configuração com os comandos de e-mail do README; registrar somente códigos de diagnóstico sem credenciais. |
| HTTP 500 sem causa identificada | Anotar código e horário, conferir terminal e versão em execução; ocultar dados pessoais, tokens, hashes e SQL antes de compartilhar contexto. |

Testes HTTP com MySQL real foram executados nesta revisão em bancos dedicados, sem enviar e-mails externos. Resultados e limites: [relatório de revisão](docs/REVISAO_PROJETO_2026-11-01.md). Isso não substitui a homologação do banco em uso nem da entrega real pelo provedor escolhido.
