# Contribuir

Antes de propor uma alteração, leia o [README](README.md), o [índice de
documentação](docs/README.md), a [política de segurança](SECURITY.md) e os [direitos
do código](LICENSE). A existência deste guia não concede uma licença de uso ou
distribuição do código. Combine contribuições e suas condições com os titulares.

## Preparar o ambiente

Use Node.js 24 e siga a instalação do README. Preserve configurações existentes;
crie `backend/.env` a partir do modelo apenas se o arquivo ainda não existir.
Use dados fictícios e um banco de desenvolvimento separado.

Na pasta `backend`:

```sh
npm ci
npm run repo:verificar
npm run check
```

Para mudanças de SQL, autorização, convites ou fluxos transacionais, execute
também `npm run test:e2e` com MySQL 8 e uma conta autorizada a criar/remover os
bancos e usuários temporários do teste. Esse comando não deve usar uma conta de
produção. Consulte o README para a configuração e os limites da suíte.

## Preparar a alteração

- Faça uma mudança com objetivo claro e descreva o problema e o comportamento
  resultante. Inclua a validação executada e os limites conhecidos.
- Valide permissões no backend, referências por escritório e sigilo. Acrescente
  regressões para mudanças de comportamento e preserve o isolamento dos testes.
- Crie uma nova migração para alterações de esquema; não edite uma migração
  registrada, pois o runner verifica checksums. Documente backup e atualização.
- Mantenha dados reais, ambiente privado, documentos, backups e resultados de
  build fora do commit. Antes de enviar, confira `git diff --cached --stat` e os
  arquivos preparados em um terminal privado; não copie segredos para a discussão.
- Atualize a documentação pertinente. Capturas da interface devem usar a prévia
  com dados fictícios, sem cookies ou acesso a uma instalação real.

As Actions verificam o código enviado, mas a primeira execução remota e as
proteções da branch dependem da configuração do repositório no GitHub.
