# Entrega da implementação — 30/10/2026

> **Registro histórico.** Este documento descreve uma etapa anterior e pode conter estados/comandos superados. Para uso atual, consulte o [índice da documentação](README.md) e o [README do projeto](../README.md).

## Implementado

- Cobrança por competência, validade finita, proteção contra eventos antigos, conciliação periódica, trava MySQL e cancelamento na interface. Criação incerta preserva a referência e evita nova cobrança automática em caso de dúvida.
- Recuperação de MFA com dez códigos de uso único, guardados apenas como hash, exigência de senha, consumo transacional, revogação de sessões e interface para trocar autenticador ou redefinir pelo outro administrador autorizado.
- Exportação JSON ampliada e pacote `.tar.gz` com documentos disponíveis e manifesto dos arquivos ausentes/recusados. As entidades são lidas em snapshot paginado; arquivos são transmitidos por streaming e caminhos/links inseguros são recusados. Exportação de auditoria não fica limitada a cinco mil registros.
- Configuração centralizada com caminho estável de `.env`, suporte a segredos por arquivo, validação de produção, MySQL TLS opcional, armazenamento privado configurável e bloqueio de armazenamento dentro da árvore pública.
- Diagnóstico de todas as tabelas/colunas previstas, manifesto gerado das migrações, runner com checksums e trava de concorrência, além de pré-verificação de publicação que mostra configurações pendentes sem publicar.
- Encerramento com drenagem de HTTP/jobs, logs HTTP sem cookies ou query strings, prontidão verificando esquema/armazenamento e renderização segura dos dados do operador nas páginas legais.
- Docker/Compose com Node sem root, MySQL privado e contas separadas, persistência, ClamAV e proxy HTTPS; setup idempotente de segredos e guias operacionais.
- Backup/restauração Linux e PowerShell com validação de caminhos, proteção contra junctions/links, cópia externa configurável, retenção e restauração em destinos separados.
- `.env.example`, exclusões de arquivos de ambiente/segredos/backups, README e início rápido atualizados. Preços não definidos aparecem como valor ainda não definido.

## Banco local

Foi gerado um snapshot MySQL com gzip e SHA256 antes de aplicar:

1. `migracao_notificacoes_2026.sql`;
2. `migracao_mfa_recuperacao_2026.sql`;
3. `migracao_cobranca_periodos_2026.sql`.

As três migrações foram aplicadas e registradas. O diagnóstico verificou o esquema sem objetos faltantes. O snapshot anterior foi restaurado em banco novo separado, com 24 tabelas verificadas, e o banco temporário foi removido. O snapshot e seu resultado ficam na pasta privada `backend/.migration-backups`; ele protege a atualização do banco e não inclui os documentos.

## Validação

- TypeScript e build aprovados.
- Suíte local: 116 testes aprovados, abrangendo regras, APIs com dependências simuladas, interface, recuperação, cobrança, exportação e SMTP local real com nodemailer.
- Infraestrutura/manutenção: 5 testes aprovados, incluindo preservação de segredos e proteção de caminhos/junctions no Windows.
- HTTP com MySQL real isolado: 14 testes aprovados, incluindo dois escritórios, perfis, sigilo, documentos, portal/revogação, recuperação, consumo concorrente de código MFA, exportação com anexos e mais de 5 mil eventos de auditoria, cobrança finita, estorno, eventos antigos, concorrência de criação e recuperação de timeout sem duplicar contratação.
- Os testes criam e removem somente seus bancos/usuários temporários. Nenhum e-mail externo ou cobrança real foi disparado.

## O que continua dependendo do ambiente escolhido

- Não houve publicação externa. O usuário deixou os dados da empresa e os preços para depois e ainda está definindo domínio, hospedagem e provedor de e-mail.
- Os arquivos de configuração reais, as chaves existentes e os preços do banco não foram substituídos por valores inventados.
- O pré-check de produção aponta os campos externos ainda ausentes. Ele recusa iniciar a versão pública enquanto faltam configurações obrigatórias.
- Docker e Bash não estão disponíveis neste ambiente Windows. A imagem, o Compose, a emissão HTTPS, o ClamAV real e os scripts Linux ainda precisam ser executados no servidor de destino.
- A entrega real de e-mail, o checkout/webhook real do Mercado Pago, a consulta DataJud, a cópia externa/restauração conjunta e a operação pública precisam de homologação no ambiente configurado.
- A validação acima não equivale a uma navegação visual completa em navegador nem a uma avaliação independente de segurança ou jurídica.

## Proposta de cadastro discutida

A proposta de cadastro, aprovação do administrador e confirmação de e-mail é compatível com o modelo. O perfil deve ser confirmado pelo administrador: cliente vinculado ao cadastro correto ou funcionário com função e permissões definidas.

A confirmação existente utiliza link por e-mail. A sugestão de substituí-lo por um código digitável foi discutida, mas não foi implementada nesta etapa. Um código desse tipo precisaria de expiração, uso único e limitação de tentativas; não substitui a decisão de autorização do administrador.

Guias atuais: `README.md`, `docs/DEPLOY_PRODUCAO.md`, `docs/RECUPERACAO_MFA.md`, `docs/COBRANCA_E_CONCILIACAO.md` e `docs/OPERACAO_E_ATENDIMENTO.md`.
