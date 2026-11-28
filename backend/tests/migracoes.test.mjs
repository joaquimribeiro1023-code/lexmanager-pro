import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {separarSql, sqlParaBanco} from '../scripts/lib/sql.mjs';
import {esquemaDosArquivos} from '../scripts/gerar-schema.mjs';

test('leitor SQL preserva procedure, aspas e comentários com delimitadores', () => {
  const sql="-- ; ignorado\nDELIMITER $$\nCREATE PROCEDURE p() BEGIN SELECT 'a;$$'; SELECT 'O''Brien'; END$$\nDELIMITER ;\nSELECT `a;b`; # ; comentário\nSELECT 2;";
  const statements=separarSql(sql);
  assert.equal(statements.length,3);
  assert.match(statements[0], /SELECT 'a;\$\$'/);
  assert.match(statements[0], /END$/);
  assert.match(statements[1], /SELECT `a;b`/);
  assert.throws(() => separarSql("SELECT 'sem fechar"));
});
test('migração fica restrita ao banco explicitamente selecionado', () => {
  assert.equal(sqlParaBanco('-- comentário\nUSE lexmanager_express','lexmanager_teste_1'),'USE `lexmanager_teste_1`');
  assert.match(sqlParaBanco('CREATE DATABASE IF NOT EXISTS lexmanager_express','lexmanager_teste_1'), /`lexmanager_teste_1`/);
  assert.throws(() => sqlParaBanco('USE lexmanager_express','teste`; DROP DATABASE x'));
});
test('instalador consolidado pode ser lido inteiro pelo runner', () => {
  const sql=readFileSync(new URL('../../database/lexmanager_completo_revisado_2026_11_07.sql',import.meta.url),'utf8');
  const statements=separarSql(sql);
  assert.ok(statements.length > 30);
  assert.ok(statements.some(s => /CREATE PROCEDURE/.test(s) && /END$/.test(s)));
  assert.ok(!statements.some(s => /^DELIMITER\s/m.test(s)));
});
test('manifesto de prontidão acompanha todas as colunas das migrações',()=>{
  assert.deepEqual(JSON.parse(readFileSync(new URL('../schema.json',import.meta.url),'utf8')),esquemaDosArquivos());
});
