# Revisão do SQL — 07/11/2026

Arquivo entregue: [lexmanager_completo_revisado_2026_11_07.sql](../database/lexmanager_completo_revisado_2026_11_07.sql).

O arquivo consolida os dois anexos e a migração v3. Inclui as 26 tabelas e todas as colunas exigidas por `backend/schema.json`. É um script independente para o MySQL Workbench, com suporte a instalação nova e atualização das estruturas conhecidas dos anexos.

## Execução

1. Faça backup do banco, dos documentos privados e das chaves de configuração.
2. Pare a aplicação e os demais processos que escrevem no banco.
3. Confirme o nome `lexmanager_express` nas instruções `CREATE DATABASE` e `USE`. Se necessário, altere ambas para o banco pretendido.
4. Abra o arquivo no MySQL Workbench com a conta de manutenção e execute inteiro, com parada no primeiro erro. No cliente `mysql`, não use `--force`.
5. Confira os resultados finais e execute o diagnóstico do backend antes de reiniciar a aplicação.

DDL do MySQL faz commits implícitos. Em caso de falha, passos anteriores podem ter sido aplicados. Corrija a causa em manutenção e reexecute o arquivo inteiro; registros incompatíveis não são apagados ou corrigidos automaticamente.

## Correções

- Removido o caminho de arquivo solto que interrompia o SQL de um dos anexos.
- Tabelas são criadas antes dos reparos de colunas, índices e FKs; índices dos pais passam a existir antes das referências compostas.
- Tabelas existentes também recebem as relações compostas por escritório, inclusive em cobrança e pagamentos. FKs equivalentes são reconhecidas pelas colunas completas, tabela/banco de destino e ações referenciais.
- Incluídos notificações, códigos de recuperação de MFA, preferências do usuário, autocadastro e campos de conciliação de cobranças/pagamentos.
- Campos financeiros novos ficam `NULL` nos registros históricos; a atualização não confirma pagamentos nem ativa assinaturas.
- Preservados senhas, verificação de e-mail, datas/status de assinaturas, preferências e preços/limites já cadastrados. Planos e referências de normas são inseridos somente quando ausentes.
- Quando a preferência de notificações ainda não existe, recebe `0`, sem iniciar envios automaticamente. Convites antigos recebem `reutilizavel=0`.
- O tipo conhecido de perfil é ampliado para incluir `CLIENTE`; tipos personalizados são recusados. A alteração de nulabilidade de `escritorios.documento` preserva o tamanho e a collation do `VARCHAR` existente.
- Auditoria com FK de cascata ou `SET NULL` é recusada. Os triggers bloqueiam `UPDATE` e `DELETE`; a conta da aplicação deve ficar sem privilégios de DDL e administrativos. Os triggers são recriados com a aplicação parada.

## Integração com migrações existentes

Este nome novo não está na lista permitida de `backend/scripts/migrar.mjs`; use o Workbench ou cliente `mysql`. O script não altera o histórico `esquema_migracoes` nem substitui arquivos cujos checksums já foram registrados.

A pasta `database` estava ausente no workspace recebido. Os cinco arquivos históricos exigidos pelo runner e pela geração de `schema.json` continuam ausentes; este novo consolidado não reconstrói seus checksums. A suíte global não foi executada por depender desses arquivos. A validação do SQL foi feita diretamente em uma instância descartável separada.

## Validação

Os testes de leitura de SQL com delimitadores e seleção de banco passaram:

```powershell
cd backend
node --test --test-name-pattern='leitor SQL|migração fica restrita' tests/migracoes.test.mjs
```

As verificações de integração foram executadas em MySQL 8.0.46, iniciado com `--no-defaults`, diretório de dados exclusivo e porta local separada. Foram usados somente dados fictícios, sem carregar `.env` ou conectar ao serviço existente. A instalação e a atualização foram comparadas ao manifesto completo de tabelas/colunas do backend; a reexecução foi conferida por snapshots dos registros.

Resultado final: **35 verificações aprovadas**, 90 instruções SQL e duas execuções completas pelo cliente nativo `mysql.exe`, sem `--force`. Foram conferidos:

- Instalação nova, todas as colunas previstas e reexecução com preservação dos registros.
- Atualização das 12 tabelas principais legadas, inicialmente sem os índices/FKs compostos e sem os campos de portal/segurança.
- Preservação de senha, verificação de e-mail, preferências, auditoria, preços/limites e datas/status de assinaturas.
- Bloqueio de alteração/exclusão da auditoria, vínculos entre escritórios e duplicação de tokens, avisos diários e códigos de MFA.
- Recusa de FK de auditoria com cascata e de dados inconsistentes entre escritórios; os dados foram preservados na falha, e a atualização pôde ser retomada depois da correção explícita da fixture.
- Recusa de perfis personalizados em letras minúsculas, preservação de documento de 25 caracteres em `VARCHAR(40)` e reparo da unicidade de uma tabela de códigos de MFA preexistente sem chave.

SHA-256 do arquivo SQL validado:

```text
0a7dd58915f5348b47e300acb52bcdf122d0a54ab515b3c539f1eb45cfda6783
```

Referências técnicas: [triggers](https://dev.mysql.com/doc/refman/8.0/en/create-trigger.html), [TRUNCATE](https://dev.mysql.com/doc/refman/8.0/en/truncate-table.html), [commits implícitos de DDL](https://dev.mysql.com/doc/refman/8.0/en/implicit-commit.html). As referências do catálogo jurídico foram preservadas dos anexos; esta revisão trata da estrutura SQL.
