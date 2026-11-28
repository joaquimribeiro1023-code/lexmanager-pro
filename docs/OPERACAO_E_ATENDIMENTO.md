# Operação e atendimento

Este roteiro acompanha a implementação de 29/10/2026. Configure responsáveis e canais reais antes de abrir o serviço ao público. Não envie senhas, chaves ou códigos de recuperação em chamados.

## Rotina operacional

- Acompanhar disponibilidade, respostas de `/api/v1/health` e `/api/v1/ready`, erros da aplicação, espaço no disco e resultado do backup. Saúde do processo não comprova entrega de e-mail nem pagamento.
- Manter Node, MySQL, scanner, assinaturas antivírus e dependências atualizados. Revalidar a aplicação antes de atualizar a imagem de produção.
- Conferir cópia externa protegida de banco, documentos e chaves, com acesso restrito. As chaves MFA são necessárias para ler os segredos já cifrados; não substituí-las sem um plano de migração.
- Fazer restauração periódica em banco e pasta separados. Registrar data, duração e resultado, sem expor dados pessoais no relatório.
- Aplicar migrações somente depois de backup. DDL do MySQL não possui rollback transacional completo: uma falha exige examinar e retomar a migração, não presumir que tudo foi desfeito.
- Para múltiplas instâncias, antes de escalar, adequar limites de requisição a armazenamento compartilhado e garantir acesso comum aos documentos. A primeira implantação fornecida usa uma instância da aplicação.

## Recuperação de acesso

1. Senha esquecida: usar o fluxo de recuperação por e-mail. O token é de uso único e invalida sessões após a troca.
2. Autenticador perdido: usar senha e um dos códigos de recuperação guardados. Cada código serve uma vez. Entrar no perfil para trocar o autenticador.
3. Outro administrador disponível: o administrador do mesmo escritório pode redefinir o MFA pela gestão de usuários. A ação é auditada e revoga sessões.
4. Sem autenticador, códigos ou outro administrador: não remover MFA apenas porque alguém controla um e-mail ou abriu um chamado. Verificar identidade e autorização por procedimento documentado antes de qualquer intervenção do operador. Esse caso não tem desbloqueio automático no sistema.

## Solicitações sobre dados pessoais

- Registrar a solicitação no canal público configurado e confirmar identidade, vínculo com o escritório e autoridade do solicitante antes de fornecer ou alterar dados.
- A Administração do escritório permite exportar dados; o pacote completo inclui os anexos disponíveis. Entregar por canal autenticado, com proteção adequada ao conteúdo.
- Verificar as finalidades e obrigações de conservação antes de executar uma eliminação. O cancelamento da assinatura não elimina automaticamente os dados.
- A remoção de documentos deve usar a aplicação, que aplica autorização e auditoria. Uma exclusão integral de escritório exige procedimento específico considerando referências, auditoria e retenção; não executar DELETE em massa sobre a base de produção sem plano e validação.
- Registrar eliminações atendidas separadamente, com acesso restrito. Após restaurar um backup, reaplicar as eliminações pertinentes para não reintroduzir dados já removidos.
- Os textos públicos são preenchidos pelas variáveis OPERADOR_*, CONTATO_EMAIL e PRIVACIDADE_*. Eles devem refletir os procedimentos efetivamente adotados; configurar dados não equivale a uma avaliação jurídica concluída.

## Falha ou incidente

1. Identificar impacto e preservar logs relevantes com acesso restrito. Nunca copiar `.env`, tokens ou dados de clientes para canais públicos.
2. Quando necessário, restringir o acesso ao serviço e interromper operações que agravem o problema; manter registro das ações do operador.
3. Verificar integridade do banco, documentos, acessos administrativos e credenciais afetadas. Preparar uma cópia de recuperação sem sobrescrever a produção.
4. Decidir comunicação e providências conforme a situação concreta e a avaliação dos responsáveis. As orientações aplicáveis devem ser consultadas no canal oficial da ANPD.
5. Retomar o serviço após validar a correção, o acesso entre escritórios, o backup e os fluxos afetados.

Referência: [orientações de segurança da informação da ANPD](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia-vf.pdf/@@display-file/file).
