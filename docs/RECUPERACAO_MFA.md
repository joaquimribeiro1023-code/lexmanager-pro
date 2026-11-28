# Autenticador e códigos de recuperação

## Ativação

Em **Meu perfil → Segurança da conta → Ativar verificação em duas etapas**, confirme sua senha, cadastre o segredo no autenticador TOTP e informe o código gerado pelo aplicativo.

Ao concluir, o sistema encerra as sessões e exibe dez códigos de recuperação uma única vez. Guarde-os em local privado, preferencialmente em um gerenciador de senhas ou separado do celular. O botão de download gera um arquivo no seu computador; proteja esse arquivo. Os códigos não são enviados por e-mail nem guardados no armazenamento do navegador.

Marque a confirmação de guarda para continuar para o login. Use o próximo código do autenticador: o código usado para ativar o MFA já foi consumido.

## Entrada sem o aparelho

No login, abra **Perdi acesso ao autenticador** e informe e-mail, senha e um código de recuperação guardado. O código é consumido uma vez. Um código de recuperação não substitui a senha e não confirma contas pendentes.

Esse acesso encerra as sessões anteriores e preserva o MFA. Para trocar o aparelho perdido, em Meu perfil use **Trocar ou desativar autenticador**, confirme a senha e apresente outro código de recuperação. Depois de entrar novamente, ative o novo autenticador e guarde os novos códigos.

## Renovação dos códigos

Quem ainda possui o autenticador pode usar **Gerar novos códigos de recuperação**. A operação exige senha e um novo código TOTP, invalida o lote anterior e encerra todas as sessões. Os dez códigos novos aparecem uma única vez.

Contas que já tinham MFA antes desta atualização precisam gerar o primeiro lote por esse botão. A migração não inventa códigos para segredos existentes.

## Recuperação administrativa

Outro administrador do mesmo escritório pode usar **Equipe e permissões → Redefinir MFA**, após confirmar a identidade do titular. O reset invalida o autenticador, os códigos de recuperação e as sessões da conta afetada. Um administrador não pode usar essa ação em si mesmo nem em outro escritório.

Se o único administrador já perdeu o autenticador e nunca guardou códigos de recuperação, não há uma recuperação automática por e-mail. É necessário um procedimento operacional de verificação de identidade. Essa restrição evita que a recuperação de senha elimine a proteção de dois fatores.

## Migração e armazenamento

A tabela `mfa_codigos_recuperacao` é criada por `database/migracao_mfa_recuperacao_2026.sql` e deve existir antes de usar os novos recursos. O runner de migrações do projeto aplica esse arquivo.

Cada código contém 80 bits aleatórios. O banco guarda apenas um hash SHA-256 vinculado ao ID do usuário e o instante de consumo. O consumo usa um UPDATE condicional na mesma transação que bloqueia a conta, impedindo que duas tentativas simultâneas utilizem o mesmo código. Ativação, renovação, recuperação e desativação são auditadas sem registrar códigos legíveis.

As decisões de recuperação por códigos de uso único acompanham a orientação da [OWASP sobre recuperação de MFA](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html#resetting-mfa).
