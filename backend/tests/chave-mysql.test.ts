import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chaveServidorMysql} from '../src/config/database.js';

test('MySQL sem TLS: chave pública só fixada, na própria máquina ou com permissão explícita',()=>{
 const dir=mkdtempSync(join(tmpdir(),'lex-chave-'));
 try{
  const arquivo=join(dir,'mysql.pem');writeFileSync(arquivo,'-----BEGIN PUBLIC KEY-----\nabc\n-----END PUBLIC KEY-----\n');
  assert.deepEqual(chaveServidorMysql({DB_HOST:'db.exemplo.com',DB_SERVER_PUBLIC_KEY_FILE:arquivo}),{serverPublicKey:'-----BEGIN PUBLIC KEY-----\nabc\n-----END PUBLIC KEY-----\n'},'chave fixada vale para qualquer host');
  for(const host of [undefined,'127.0.0.1','localhost','LOCALHOST','::1'])assert.deepEqual(chaveServidorMysql({DB_HOST:host}),{allowPublicKeyRetrieval:true},String(host));
  assert.deepEqual(chaveServidorMysql({DB_HOST:'db.exemplo.com'}),{},'host remoto não pede a chave pela rede');
  assert.deepEqual(chaveServidorMysql({DB_HOST:'db',DB_ALLOW_PUBLIC_KEY_RETRIEVAL:'true'}),{allowPublicKeyRetrieval:true},'rede privada com permissão explícita');
  assert.deepEqual(chaveServidorMysql({DB_HOST:'db',DB_SSL:'true',DB_ALLOW_PUBLIC_KEY_RETRIEVAL:'true'}),{},'com TLS não precisa');
  assert.throws(()=>chaveServidorMysql({DB_SERVER_PUBLIC_KEY_FILE:join(dir,'nao-existe.pem')}),'arquivo configurado e ausente falha logo, sem cair no modo inseguro');
 }finally{rmSync(dir,{recursive:true,force:true});}
});
