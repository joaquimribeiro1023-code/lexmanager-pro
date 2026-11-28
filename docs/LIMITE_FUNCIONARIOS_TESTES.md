# Limite de funcionários — suspensão temporária para testes

Registro em 30/10/2026. Valores consultados no banco local antes da alteração:

| Plano | Limite registrado de acessos internos ativos |
|---|---:|
| Individual | 1 |
| Profissional | 10 |
| Empresarial | 100 |

O administrador ocupa uma vaga. Contas CLIENTE do portal não ocupam vagas. Convites de funcionários já ativos, ainda que aguardem confirmação de e-mail, também entram na contagem.

Os valores de `planos.max_usuarios` permanecem preservados. A suspensão temporária é controlada no arquivo carregado pela aplicação, `backend/.env`:

```dotenv
LIMITE_FUNCIONARIOS_ATIVO=false
```

Essa exceção só funciona com `NODE_ENV=development` ou `NODE_ENV=test`. Ela permite convidar, aprovar, reativar e converter contas de clientes para equipe acima do limite do plano. As permissões do administrador, a confirmação de e-mail, o vínculo ao escritório e a existência de um plano continuam sendo exigidos.

A página Plano e assinatura informa que o limite está suspenso e mostra o valor originalmente registrado. Os demais limites dos planos não são alterados.

## Restaurar o limite

Altere em `backend/.env` e reinicie o servidor:

```dotenv
LIMITE_FUNCIONARIOS_ATIVO=true
```

Remover essa variável também restaura o comportamento padrão, que aplica o limite. A restauração não desativa nem apaga as contas já criadas; novas inclusões serão bloqueadas enquanto a equipe estiver no limite ou acima dele.

Produção não aceita a suspensão. O Compose mantém a variável em `true`, e o validador de produção recusa `false`. O arquivo `.env2` não é selecionado automaticamente pelo projeto.
