import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import dotenv from 'dotenv';
import {configurarGmail} from '../scripts/lib/gmail.mjs';

async function fixture(t){
  const raiz=await fs.mkdtemp(path.join(tmpdir(),'lex-gmail-teste-'));
  t.after(async()=>{const relativa=path.relative(tmpdir(),raiz);if(!relativa.startsWith('..')&&!path.isAbsolute(relativa))await fs.rm(raiz,{recursive:true,force:true});});
  await fs.writeFile(path.join(raiz,'.env'),'DB_USER=preservar\r\nJWT_SECRET=teste-preservar\r\nSMTP_PASSWORD=anterior\r\n');
  await fs.writeFile(path.join(raiz,'.env.example'),'SMTP_PASSWORD=segredo-no-modelo\n');
  return raiz;
}
test('configuração testa Gmail antes de salvar somente no .env e limpa segredo do modelo',async t=>{
  const raiz=await fixture(t);let chamadas=0;
  await configurarGmail({raiz,email:'  Remetente@Gmail.com ',senha:'abcd efgh ijkl mnop',verificar:async config=>{
    chamadas++;assert.equal(config.auth.user,'remetente@gmail.com');assert.equal(config.auth.pass,'abcdefghijklmnop');assert.equal(config.secure,true);
    assert.equal(dotenv.parse(await fs.readFile(path.join(raiz,'.env'))).SMTP_PASSWORD,'anterior');
  }});
  assert.equal(chamadas,1);
  const env=dotenv.parse(await fs.readFile(path.join(raiz,'.env')));
  assert.equal(env.SMTP_PASSWORD,'abcdefghijklmnop');assert.equal(env.SMTP_HOST,'smtp.gmail.com');assert.equal(env.DB_USER,'preservar');assert.equal(env.JWT_SECRET,'teste-preservar');
  assert.equal(dotenv.parse(await fs.readFile(path.join(raiz,'.env.example'))).SMTP_PASSWORD,'');
});
test('recusa da conta ou senha não substitui a configuração anterior',async t=>{
  const raiz=await fixture(t);const antes=await fs.readFile(path.join(raiz,'.env'),'utf8');
  await assert.rejects(configurarGmail({raiz,email:'remetente@gmail.com',senha:'abcdefghijklmnop',verificar:async()=>{throw Object.assign(Error('Falha de teste'),{code:'EAUTH'});}}),erro=>erro.code==='EAUTH');
  assert.equal(await fs.readFile(path.join(raiz,'.env'),'utf8'),antes);
});
test('configuração preserva edição concorrente do .env e rejeita entrada inválida',async t=>{
  const raiz=await fixture(t);
  await assert.rejects(configurarGmail({raiz,email:'remetente@gmail.com',senha:'abcdefghijklmnop',verificar:async()=>{await fs.appendFile(path.join(raiz,'.env'),'\nCAMPO_USUARIO=novo\n');}}),/alterado durante/);
  assert.match(await fs.readFile(path.join(raiz,'.env'),'utf8'),/CAMPO_USUARIO=novo/);
  let chamado=false;
  await assert.rejects(configurarGmail({raiz,email:'invalido',senha:'abcdefghijklmnop',verificar:async()=>{chamado=true;}}),/conta Google/);
  await assert.rejects(configurarGmail({raiz,email:'remetente@gmail.com',senha:'curta',verificar:async()=>{chamado=true;}}),/16 caracteres/);
  assert.equal(chamado,false);
});
