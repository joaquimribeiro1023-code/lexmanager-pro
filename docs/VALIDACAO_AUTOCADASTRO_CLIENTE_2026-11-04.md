# Autocadastro de clientes — implementação e validação

Data: 4 de novembro de 2026.

## Fluxo disponível

1. O administrador abre **Solicitações de acesso → Gerar link de cadastro dos clientes** e compartilha o link do escritório. O mesmo link atende vários clientes e vale por 365 dias.
2. O cliente confere o nome do escritório, informa seus dados e escolhe a senha. Não é necessário ter uma ficha previamente cadastrada pelo administrador.
3. O cliente confirma o e-mail. A confirmação mantém a conta inativa, com mensagem explícita de aprovação pendente.
4. O administrador confere a identidade e aprova criando a ficha com os dados enviados ou vinculando uma ficha existente. O sistema sugere a ficha quando encontra o documento no mesmo escritório, para revisão explícita.
5. O cliente entra pelo login comum e consulta somente as informações autorizadas da ficha aprovada. Quando há provedor de e-mail configurado, recebe também o aviso de aprovação.

O administrador pode recusar o pedido. Fichas desativadas, documentos duplicados e fichas com outra conta ativa exigem revisão; não são assumidos automaticamente. O convite direto continua disponível para clientes já cadastrados, e o fluxo de funcionários permanece separado.

## Resultado dos testes

| Verificação | Resultado |
| --- | --- |
| `npm run check` | TypeScript aprovado; 242 testes da aplicação e 6 de implantação aprovados |
| Verificações dependentes de Git | 2 ignoradas porque Git não está instalado neste ambiente |
| `npm run test:e2e` | 52 testes aprovados com MySQL e perfis de navegador descartáveis |
| Chrome e Edge | Cadastro, confirmação, aprovação e login no portal completos por cliques |
| Desktop e celular | Larguras de 1440 e 390 pixels, sem rolagem horizontal inesperada ou exceções JavaScript |
| Aplicação local na porta 3001 | Prontidão HTTP 200, nova página HTTP 200 e nova rota de validação disponível |

Os testes cobrem bloqueio antes da aprovação, criação e vínculo de ficha, isolamento entre clientes e escritórios, documentos e e-mails duplicados, recusas, links expirados/legados, confirmação de uso único e operações concorrentes. O SMTP local simulado verifica falhas em autenticação e envio, rollback integral e repetição sem duplicar conta ou mensagem.

A revisão visual identificou um cabeçalho excessivo no celular. O ajuste reduziu a altura de aproximadamente 535 para 245 pixels, deixando os primeiros campos visíveis na primeira tela. O modal de aprovação também foi utilizado em tela de celular.

Não houve envio de e-mail externo. A entrega na caixa de entrada de um destinatário real depende do provedor configurado e não é comprovada pelos testes simulados.

## Banco local e atualização de outros ambientes

A migração `migracao_autocadastro_cliente_2026.sql` foi aplicada ao banco local de desenvolvimento após a criação do snapshot em `backend/.migration-backups/2026-11-04T23-13-19-177Z/`. As duas novas colunas e o registro da migração foram conferidos. Nenhuma conta real foi criada ou alterada para os testes.

Para outro ambiente, faça backup e execute na pasta `backend`:

```powershell
npm run migrar -- --arquivo migracao_autocadastro_cliente_2026.sql
npm run build
```

Reinicie a aplicação conforme o mecanismo de execução desse ambiente. A instalação nova pelo runner já inclui a migração. As migrações anteriores foram preservadas para manter seus checksums.

## Evidências com dados fictícios

- [Cadastro no desktop](evidencias/autocadastro-cliente-cadastro-desktop.png)
- [Cadastro no celular](evidencias/autocadastro-cliente-cadastro-mobile.png)
- [E-mail confirmado, aguardando aprovação](evidencias/autocadastro-cliente-confirmacao-pendente.png)
- [Aprovação no desktop](evidencias/autocadastro-cliente-aprovacao-desktop.png)
- [Aprovação no celular](evidencias/autocadastro-cliente-aprovacao-mobile.png)
- [Portal no desktop](evidencias/autocadastro-cliente-portal-desktop.png)
- [Portal no celular](evidencias/autocadastro-cliente-portal-mobile.png)

Instruções de uso: [Fluxo de acesso](FLUXO_DE_ACESSO.md).
