# Cadastro e acesso ao LexManager

O administrador controla quem entra no escritório e define as permissões. Cada pessoa cria a própria senha. Funcionários e clientes usam a mesma página de login, que direciona cada perfil à sua área. Clientes podem solicitar acesso antes de terem uma ficha cadastrada: confirmam o e-mail e aguardam a aprovação. O botão **Criar escritório** é exclusivo de quem deseja abrir um novo escritório no sistema.

## Funcionário: caminho principal

1. O administrador abre **Equipe → Convidar colaborador**.
2. Informa nome, e-mail e perfil. O perfil inicial do formulário é Secretaria; selecione o perfil adequado antes de enviar.
3. O sistema envia um convite de uso único, válido por 48 horas.
4. A pessoa abre o link. A tela verifica se o convite continua válido antes de mostrar o formulário de senha.
5. Ao criar a senha, o e-mail é confirmado e a conta fica pronta para entrar. Não há uma segunda aprovação.
6. A pessoa abre o login e informa seu e-mail e a senha que acabou de criar. Se ativou o autenticador, também informa o segundo fator.

O administrador não escolhe nem recebe a senha do funcionário. O perfil vem do convite; a pessoa convidada não escolhe suas permissões.

Na Equipe, os estados distinguem convite pendente, convite expirado, conta ativa, conta desativada, aprovação pendente e confirmação pendente. **Reenviar convite** gera outro link e invalida o anterior. **Cancelar convite** invalida os links e desativa a conta pendente, preservando o histórico. Para retomar um convite cancelado, o administrador pode reativar a conta em Editar e então reenviar o convite.

Se o funcionário usar **Confirmar meu e-mail → Solicitar novo link** no login, ele recebe novamente o convite para criar a senha. A conta continua pendente até a senha ser criada; uma confirmação comum não substitui essa etapa.

## Cliente: cadastro próprio com aprovação

1. Em **Solicitações de acesso**, o administrador gera o **link de cadastro de clientes** do escritório. O mesmo link pode ser compartilhado com vários clientes e vale por 365 dias; não é necessário cadastrar cada pessoa primeiro.
2. O cliente abre `cadastro-cliente.html#escritorio=...`. A página confere o link e apresenta o nome do escritório antes do formulário. No login, **Sou cliente — solicitar acesso** também permite abrir esse caminho e informar o link recebido.
3. O cliente informa nome, e-mail, tipo de pessoa, CPF/CNPJ e telefone opcional, cria a própria senha e aceita os termos.
4. Recebe a confirmação por e-mail. Mesmo depois de confirmar, a conta permanece sem acesso ao portal enquanto aguarda a aprovação.
5. Em **Solicitações de acesso → Analisar**, o administrador confere a identidade e os dados. Pode **criar a ficha com os dados informados** ou **vincular a uma ficha existente do mesmo escritório**. Uma coincidência de CPF/CNPJ é apresentada para conferência; não autoriza acesso automaticamente.
6. Depois da aprovação, o cliente entra pela tela comum de login. O portal mostra somente os dados vinculados à ficha aprovada e liberados pelo escritório.

O administrador pode recusar a solicitação. Antes da aprovação, a tentativa de login informa que o cadastro está aguardando análise e não libera dados do escritório. A aprovação de pedidos novos exige e-mail confirmado. Uma ficha desativada ou com outra conta ativa não pode ser assumida por esse fluxo.

O link identifica o escritório, sem dar acesso ao portal nem permitir escolher permissões. Links genéricos antigos de cliente continuam inválidos; somente links novos marcados para autocadastro são reutilizáveis. O link individual de funcionário continua com validade de 48 horas e uso único.

## Cliente: convite vinculado ao cadastro existente

1. O escritório cadastra a pessoa em **Clientes**.
2. O administrador abre **Portal do cliente**, seleciona o cadastro e informa o e-mail do destinatário.
3. O sistema envia um convite individual válido por 48 horas, já vinculado ao cliente correto.
4. O cliente abre o link, informa o nome e cria a senha.
5. O sistema confirma o e-mail e abre o portal. Nos próximos acessos, o cliente usa a página comum de login.

Não existe uma segunda confirmação após criar a senha pelo convite. O cliente não pode escolher outra ficha ou outro escritório. O portal permite consultar seus processos não sigilosos e os documentos, compromissos e cobranças compartilhados pelo escritório.

O painel do portal mostra convites pendentes, expirados, aceitos e cancelados. É possível reenviar ou cancelar um convite que ainda não foi aceito. Para desativar uma conta já criada, use **Gerenciar contas de clientes**; cancelar um convite antigo não remove o acesso de uma conta já ativada.

## Cadastro com aprovação: alternativa para funcionários

Em **Solicitações → Cadastro com aprovação (opcional)**, o administrador pode gerar um link individual para o funcionário solicitar acesso. Nesse caminho, a pessoa escolhe a senha no cadastro, o administrador recebe o pedido no painel, escolhe o perfil e aprova. O funcionário confirma o e-mail pelo link enviado antes de entrar.

Esse caminho preserva os pedidos existentes. O convite direto pela Equipe já autoriza a pessoa e dispensa essa aprovação adicional. Clientes podem usar o cadastro próprio com aprovação ou o convite direto pelo portal.

## E-mails, senhas e segurança

- O envio é automático pelo provedor configurado no servidor. A senha de app do Gmail serve somente para o servidor enviar mensagens; cada pessoa entra com a senha que criou no LexManager.
- Configure o arquivo privado `backend/.env`. `.env.example` é apenas o modelo e `.env2` não é carregado. Consulte [Configurar Gmail](CONFIGURAR_GMAIL.md).
- Um convite enviado ao serviço de e-mail ainda pode cair no spam ou ser recusado posteriormente pelo destinatário. A situação do convite indica se foi aceito, não comprova entrega na caixa de entrada.
- Se o provedor recusar o envio, o painel apresenta o erro. Reenviar com falha preserva o convite anterior; não há fallback de entrega local quando um SMTP configurado falha.
- Sem provedor configurado, os testes em desenvolvimento podem apresentar um link privado ao administrador. Em produção, o envio real é obrigatório.
- Links de confirmação e convite transportam o token no fragmento da URL; a tela o remove do endereço ao abrir. Links antigos com token na query continuam aceitos até sua validade terminar. O link público do escritório permanece no endereço da página de cadastro para permitir recarregá-la; ele não concede acesso a dados.
- O link público de cadastro não confirma a identidade do cliente. A confirmação do e-mail e a revisão do vínculo pelo administrador são necessárias antes de liberar o portal.
- As permissões são conferidas na API. Alterar o perfil visual ou o endereço da página não concede acesso.
- Administradores recebem um aviso para ativar o autenticador em **Meu perfil → Segurança da conta**. A verificação em duas etapas está disponível, sem ativação obrigatória ou bloqueio de contas existentes. Guarde os códigos de recuperação exibidos uma única vez.
- Para testar administrador e funcionário ao mesmo tempo, use perfis diferentes do navegador ou uma janela anônima. As abas de um mesmo perfil compartilham a sessão. No login, **Entrar com outra conta** encerra a sessão atual antes de apresentar o formulário.

## Verificação técnica

Na pasta `backend`, execute `npm run check` e `npm run test:e2e`. Os testes de integração criam bancos temporários próprios, sem alterar as contas do escritório e sem enviar e-mails externos. A suíte inclui autocadastro, confirmação anterior à aprovação, criação/vínculo de ficha, recusa, falhas de envio e nova tentativa, validade de links, reenvio, cancelamento, uso único, concorrência e isolamento entre escritórios. Os testes de navegador usam perfis descartáveis quando há Chrome ou Edge disponível.

Antes de atualizar uma base existente, faça backup e aplique `npm run migrar -- --arquivo migracao_autocadastro_cliente_2026.sql`. A migração acrescenta o marcador de links reutilizáveis e os dados das solicitações; não aprova contas existentes. Instalações novas pelo runner já incluem essa etapa. Migrações anteriores permanecem inalteradas para preservar seus checksums.

O teste automatizado não comprova entrega pelo Gmail real. Essa confirmação depende de autenticação válida no provedor e de um envio real ao destinatário escolhido.
