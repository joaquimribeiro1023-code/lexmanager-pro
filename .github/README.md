# Integração contínua

O workflow [ci.yml](workflows/ci.yml) executa em pushes, pull requests e acionamento manual:

- `npm ci --ignore-scripts`, verificação dos arquivos para publicação e `npm run check` com Node.js 24 no Ubuntu 24.04 e no Windows 2022. Os testes de manutenção do Windows usam Windows PowerShell 5.
- `npm run test:e2e` no Ubuntu, com MySQL 8.4 descartável em Docker. A porta do banco fica vinculada somente a `127.0.0.1` do runner. As suítes criam bancos e usuários aleatórios de teste e removem somente esses recursos ao terminar; o serviço é descartado pelo GitHub após o job.

Não são necessários segredos do repositório. A senha identificada como fixture no YAML vale apenas para esse serviço descartável. O preparo cria chaves aleatórias e um arquivo de ambiente vazio em `RUNNER_TEMP`, desativa os provedores de e-mail, pagamento e DataJud e recusa arquivos privados `.env*` no checkout. Os testes SMTP usam servidor local simulado e os testes de cobrança usam um provedor simulado.

Por padrão, as contas temporárias dos E2E usam `localhost`. Somente o job isolado define `E2E_DB_ACCOUNT_HOST=%`, junto de `CI=true` e `GITHUB_ACTIONS=true`, para a conexão atravessar a rede Docker. Essa opção pertence exclusivamente aos testes.

As duas ações oficiais estão fixadas pelo SHA das releases [checkout v6.0.2](https://github.com/actions/checkout/releases/tag/v6.0.2) e [setup-node v6.4.0](https://github.com/actions/setup-node/releases/tag/v6.4.0). Ao atualizá-las, confira novamente a release e seu commit completo. O token do workflow tem apenas `contents: read`; o checkout não persiste credenciais.

A configuração segue a documentação de [service containers](https://docs.github.com/en/actions/tutorials/use-containerized-services/use-docker-service-containers) e a [imagem oficial MySQL](https://hub.docker.com/_/mysql). O workflow não cria repositório, não publica artefatos e não faz deploy. Sua primeira execução real no GitHub ainda precisa ser conferida depois de o projeto ser enviado a um repositório.
