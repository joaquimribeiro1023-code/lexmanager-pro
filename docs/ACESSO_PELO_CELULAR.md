# Acessar o LexManager pelo celular durante os testes

O endereço `localhost` aponta para o próprio aparelho que está abrindo a página. No computador, ele aponta para o computador; no celular, aponta para o celular. Para acessar o servidor que está no PC, o celular precisa usar o endereço de rede do PC.

Este guia é para testes em uma rede local de confiança. O computador deve permanecer ligado, com o MySQL e o servidor do LexManager em funcionamento.

## 1. Conecte os aparelhos à mesma rede

- Conecte o celular ao mesmo Wi-Fi do computador. O computador também pode estar conectado por cabo ao mesmo roteador.
- Durante o teste, confira se o celular está usando esse Wi-Fi, em vez de apenas os dados móveis.
- Evite a rede de visitantes. Ela pode impedir a comunicação entre os aparelhos, mesmo quando ambos têm internet.
- Uma VPN ou o isolamento de dispositivos do roteador também pode impedir o acesso local.

## 2. Descubra o endereço do computador

No terminal do computador, execute:

```powershell
ipconfig
```

Procure o **Endereço IPv4** do adaptador Wi-Fi ou Ethernet que está conectado ao roteador. Desconsidere adaptadores desconectados e endereços de VPN ou redes virtuais.

Neste guia, usaremos o exemplo **192.168.1.10**. Substitua esse exemplo pelo IPv4 encontrado no seu computador.

## 3. Inicie e confira o servidor

No terminal, dentro da pasta `backend`:

```powershell
npm run dev
```

Deixe esse terminal aberto. Para este exemplo, a porta é `3001`; se o projeto estiver configurado para outra porta, use essa mesma porta em todos os endereços abaixo.

Primeiro, abra no próprio computador:

```text
http://192.168.1.10:3001/api/v1/health
```

Se aparecer uma resposta de diagnóstico, tente o mesmo endereço no celular. Depois, abra a página de login:

```text
http://192.168.1.10:3001/login.html
```

Digite o endereço completo, incluindo `http://` e `:3001`. Para este teste local, evite que o navegador troque o endereço para `https://`.

## 4. Faça os convites apontarem para o endereço acessível

No arquivo privado **`backend/.env`**, ajuste a origem usada nos links:

```dotenv
APP_PUBLIC_URL=http://192.168.1.10:3001
```

Use somente a origem: protocolo, IPv4 e porta. Não acrescente `/login.html` ou outro caminho. Preserve as demais configurações e as credenciais existentes. O arquivo `.env.example` é apenas um modelo; `.env2` não é carregado por padrão.

Reinicie `npm run dev` após salvar e teste novamente o login pelo IP.

**Os e-mails já enviados continuam com o endereço antigo.** Alterar `APP_PUBLIC_URL` não atualiza o conteúdo dessas mensagens. Se o convite antigo contém `localhost`, ele continuará abrindo o próprio celular.

Depois de confirmar que o endereço pelo IP funciona:

- Para funcionário: em **Equipe**, clique em **Reenviar convite**.
- Para cliente: em **Portal de clientes**, clique em **Reenviar convite**.
- Para confirmação pelo caminho opcional de aprovação: use **Reenviar confirmação** em **Solicitações de acesso**.
- Para confirmação do novo escritório ou recuperação de senha: solicite outro link pela página de login.

Abra a mensagem mais recente. O reenvio de convite substitui o link anterior. O destinatário deve criar a própria senha do LexManager pelo convite; a senha de app do Gmail serve somente à configuração de envio no servidor.

O endereço IPv4 pode mudar depois de reiniciar o roteador ou trocar de rede. Se mudar, atualize a configuração e gere novos links para os convites ainda pendentes.

## 5. Se continuar sem abrir

| O que acontece | O que conferir |
|---|---|
| O link no celular contém `localhost` ou `127.0.0.1` | Abra o IP do computador e reenvie o convite após ajustar `APP_PUBLIC_URL`. |
| O endereço pelo IP também não abre no computador | Confira o terminal do servidor, a porta utilizada e se a aplicação aceita conexões da rede. |
| Funciona no computador pelo IP, mas não no celular | Confira a mesma rede, rede de visitantes, VPN, isolamento do roteador e permissão de entrada no firewall. |
| O navegador tenta abrir `https://` | Digite explicitamente o endereço local com `http://`. A publicação externa deve usar HTTPS. |
| O diagnóstico abre, mas acusa problema no banco | Confira se o MySQL está ligado e consulte o diagnóstico no terminal do backend. |
| A página abre, mas o convite está expirado ou cancelado | Peça ao administrador que envie um novo convite e abra o e-mail mais recente. |

Se o Windows solicitar permissão de rede para o Node.js, use somente a **rede de confiança** deste teste. Uma regra de entrada deve ficar limitada à porta TCP da aplicação, ao IP e à interface do computador, ao perfil dessa rede e à sub-rede local. Não desative o firewall, não libere o MySQL para o celular e não abra portas no roteador para resolver um teste na mesma rede.

### Bloqueio do Node no Firewall do Windows

Se até `/api/v1/health` ficar carregando no celular, o problema acontece antes da interface. Acessar o IP no próprio computador não comprova que conexões de outro aparelho conseguem entrar.

O auxiliar `scripts/liberar-celular.ps1` prepara uma exceção para **TCP 3001**, limitada ao executável do Node, ao IPv4 e à interface do computador, ao perfil atual e à sub-rede local. Ele não troca o perfil da rede, não desativa o firewall e não altera regras de outros programas. Bloqueios personalizados ou políticas incompatíveis interrompem a operação para revisão.

Na raiz do projeto, revise o plano sem alterar regras, substituindo o IP de exemplo pelo IP do computador:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\liberar-celular.ps1 -EnderecoLocal 192.168.1.10 -WhatIf
```

Para aplicar, abra um PowerShell **como administrador**, na raiz do projeto, e execute o mesmo comando sem `-WhatIf`. O LexManager precisa estar rodando na porta 3001 para o auxiliar confirmar o processo correto.

Se existir o bloqueio automático do Windows para o Node em todas as portas TCP do perfil atual, o auxiliar preserva o bloqueio nas portas `1–3000` e `3002–65535` e permite a porta 3001 somente no escopo local indicado. Uma regra Allow isolada não supera um bloqueio explícito do Windows.

O estado anterior fica em `.local-network/firewall-3001.json`. Para desfazer, no PowerShell como administrador:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\liberar-celular.ps1 -Restaurar
```

Se a configuração ou a restauração informar falha parcial, preserve o backup e revise a mensagem antes de tentar novamente.

O erro de conexão recusada acontece antes de o formulário de login ser carregado. Primeiro faça o endereço pelo IP abrir; depois confira convite, e-mail e senha.

## Se o login abre, mas demora

Atualize a página pelo endereço com IP, usando o Wi-Fi da mesma rede. O formulário móvel aparece abaixo da marca, sem a apresentação e as animações da versão para computador.

O servidor compacta arquivos públicos quando o navegador aceita gzip, deflate ou Brotli. Na verificação desta alteração, o CSS principal passou de 30.552 para 8.821 bytes com gzip. Isso reduz a transferência; não é uma medição do tempo de abertura no aparelho. As fontes locais usam cache de um dia e são descobertas diretamente pelas páginas. HTML, CSS e JavaScript continuam revalidando para receber atualizações.

A consulta inicial de sessão tem limite de espera de cinco segundos. Se a rede demorar, o formulário é liberado com uma orientação para entrar. APIs e documentos privados preservam as regras de acesso e de cache; a compactação foi limitada aos arquivos públicos.

O computador continua sendo o servidor durante esses testes. O sinal do Wi-Fi, a carga do computador e o tempo de resposta do banco também podem afetar a experiência.

## Acesso de outra rede

O IPv4 local do computador normalmente não é acessível pelo celular em dados móveis ou em outro Wi-Fi. Para funcionários e clientes usarem o software fora dessa rede, é necessário preparar a hospedagem com endereço público e HTTPS, manter o servidor disponível e configurar esse endereço em `APP_PUBLIC_URL`.

O roteiro está em [DEPLOY_PRODUCAO.md](DEPLOY_PRODUCAO.md). Os testes locais deste guia não significam que a aplicação já foi publicada.
