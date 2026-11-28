# Envio pelo Gmail

O destinatário Gmail só recebe a confirmação depois de existir uma conta remetente autenticada no backend. Informar um endereço Gmail no cadastro não configura o serviço de envio.

Com o provedor configurado, criar um escritório solicita o envio automaticamente;
não é preciso executar um comando para cada cadastro. O teste `email:verificar`
confere conexão e autenticação e não envia uma mensagem.

## Preparação da conta remetente

1. Entre na conta Google que enviará as mensagens e ative a verificação em duas etapas.
2. Abra https://myaccount.google.com/apppasswords e crie uma senha de app para o LexManager.
3. Salve essa senha somente no campo `SMTP_PASSWORD` do arquivo privado `backend/.env`, sem os espaços de separação. Não cole a senha no chat nem em chamados e não use a senha comum do Gmail.

Algumas contas não disponibilizam senhas de app, por exemplo por restrições da organização ou Proteção Avançada. Se a opção não estiver disponível, siga a orientação da Conta Google ou escolha outro serviço de e-mail compatível; não desative controles de segurança para tentar enviar.

## Configuração

Para evitar editar o arquivo modelo por engano, prefira a configuração assistida no terminal do VS Code, dentro de `backend`:

```powershell
npm run email:configurar
```

O comando usa a conta remetente já salva e pede apenas a senha de app no campo oculto. Cole a senha e pressione Enter; os caracteres não aparecem. Se ainda não houver uma conta configurada, o primeiro campo pede um endereço de e-mail e é validado antes da senha. O comando testa autenticação primeiro, salva no `.env` somente se o Gmail aceitar e remove a senha do modelo. Não passe a senha como argumento de linha de comando.

Para escolher outra conta remetente explicitamente, use `npm run email -- --conta endereco@gmail.com`. Se uma senha de app for colada em campo visível ou compartilhada por engano, exclua essa senha de app na Conta Google e gere outra antes de continuar.

Se aparecer `EAUTH`/`535`, o Google não aceitou a combinação de conta e senha de app; o configurador não substitui a configuração anterior. Confira a conta aberta na página de senhas de app e gere outra senha para ela.

A configuração manual equivalente é:

```dotenv
EMAIL_FROM="LexManager <sua-conta@gmail.com>"
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=sua-conta@gmail.com
SMTP_PASSWORD=
```

O endereço de `SMTP_USER` deve ser o da conta que gerou a senha de app. `EMAIL_FROM` deve usar essa conta ou um remetente autorizado por ela. O arquivo `.env2` não é carregado por padrão.

Depois de salvar, no diretório `backend`:

```powershell
npm run email:verificar
```

O comando autentica a conexão, sem enviar mensagem e sem imprimir segredos. Quando aprovado, reinicie `npm run dev`. No login, clique em **Não recebeu a confirmação? Confirmar meu e-mail** e solicite um novo link. Confira Caixa de entrada, Spam e a busca do Gmail pelo assunto “Confirme seu acesso ao LexManager”. Autenticação SMTP aceita não comprova entrega na Caixa de entrada.

O comando de desenvolvimento também acompanha alterações no `.env`. Para usar essa configuração de acompanhamento, inicie novamente `npm run dev` se ele já estava aberto antes da atualização.

## Conta já existente

Para usar confirmação real, mantenha `DEV_AUTO_VERIFY_EMAIL=false`. Quando um
provedor está configurado, o cadastro prioriza o envio real mesmo que uma
configuração antiga ainda mantenha essa flag ligada. A ativação automática fica
restrita a testes locais sem provedor e não confirma retroativamente usuários já
cadastrados nem contas aprovadas/convites de funcionários.

Repetir o cadastro com um e-mail pendente também solicita a confirmação, sem
alterar senha, perfil ou dados existentes. O reenvio respeita intervalo mínimo de
dois minutos e cinco reservas por hora por conta. Para uma conta já confirmada,
use o login; o cadastro mantém uma resposta genérica para proteger a privacidade.
O link “Não recebeu? Solicitar novo link” leva o endereço digitado para a tela de
confirmação, onde também é possível pedir o reenvio.

O link de teste local só aparece quando o envio está desconfigurado e a requisição atende às regras locais de desenvolvimento. Com SMTP configurado, o link deve chegar ao e-mail cadastrado; não se deve marcar a conta como confirmada diretamente no banco para contornar a entrega.

Referências oficiais: [senhas de app do Google](https://support.google.com/accounts/answer/185833?hl=pt-BR) e [configurações SMTP do Gmail](https://support.google.com/a/answer/176600?hl=pt-BR).
