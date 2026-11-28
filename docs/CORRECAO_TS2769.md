# Correção do erro TS2769 (mysql2)

> **Registro histórico.** Este documento descreve uma etapa anterior e pode conter estados/comandos superados. Para uso atual, consulte o [índice da documentação](README.md) e o [README do projeto](../README.md).

## Origem

O TypeScript rejeitava argumentos `unknown[]` nas três chamadas a `execute()`:

- `backend/src/config/database.ts`: métodos `rows` e `run`.
- `backend/src/routes/crud.ts`: função `gravarAuditado`.

## Correção

A função `sqlParams()` transforma uma lista `unknown[]` em `SqlValue[]`, validando valores primitivos, datas e buffers. Dessa forma, `mysql2.execute()` recebe parâmetros com os tipos corretos. A transação de auditoria agora utiliza `ResultSetHeader` em vez de `any`.

A validação rejeita `undefined`, objetos arbitrários e números não finitos; esses tipos tampouco são adequados aos parâmetros parametrizados de `mysql2.execute()`.

## Atualização

Substitua os dois arquivos corrigidos na cópia local do projeto, ou use este pacote inteiro.

No terminal, dentro da pasta `backend`:

```powershell
npm install
npm run typecheck
npm test
npm run dev
```

**Banco de dados:** nenhuma migração SQL é necessária para esta correção.

**Status da validação:** conferência estática do patch e do arquivo ZIP realizada. A instalação npm não concluiu neste ambiente; portanto o typecheck integral deverá ser executado no computador do usuário.
