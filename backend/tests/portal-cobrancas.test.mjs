import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

process.env.NODE_ENV='test';
process.env.JWT_SECRET='portal-cobrancas-fixture-segredo-'.repeat(3);
process.env.DOTENV_CONFIG_PATH ||= join(tmpdir(),'lexmanager-cobrancas-fixture-inexistente.env');
const {pool}=await import('../dist/config/database.js');
const {sign}=await import('../dist/middleware/security.js');
const {default:portal}=await import('../dist/routes/portal.js');

async function ambiente(executar){
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE clientes(id INTEGER,escritorio_id INTEGER,ativo INTEGER);
  CREATE TABLE usuarios(id INTEGER,escritorio_id INTEGER,cliente_id INTEGER,nome TEXT,email TEXT,papel TEXT,sessao_versao INTEGER,email_verificado_em TEXT,ativo INTEGER);
  CREATE TABLE lancamentos(id INTEGER,escritorio_id INTEGER,cliente_id INTEGER,tipo TEXT,compartilhar_cliente INTEGER,descricao TEXT,valor TEXT,vencimento TEXT,status TEXT,observacoes TEXT);
  INSERT INTO clientes VALUES(20,10,1),(21,10,1),(22,10,0),(30,11,1);
  INSERT INTO usuarios VALUES
   (1,10,20,'Cliente','cliente@example.invalid','CLIENTE',0,'2026-11-01',1),
   (2,10,30,'Vínculo indevido','indevido@example.invalid','CLIENTE',0,'2026-11-01',1),
   (3,10,22,'Cliente desativado','inativo@example.invalid','CLIENTE',0,'2026-11-01',1),
   (4,10,NULL,'Admin','admin@example.invalid','ADMIN',0,'2026-11-01',1);
  INSERT INTO lancamentos VALUES
   (1000,10,20,'DESPESA',1,'Despesa privada','10.00','2026-11-09','PENDENTE','SEGREDO'),
   (1001,10,20,'RECEITA',0,'Receita não compartilhada','10.00','2026-11-09','PENDENTE','SEGREDO'),
   (1002,10,21,'RECEITA',1,'Outro cliente','10.00','2026-11-09','PENDENTE','SEGREDO'),
   (1003,11,20,'RECEITA',1,'Outro escritório','10.00','2026-11-09','PENDENTE','SEGREDO');`);
 const inserir=db.prepare('INSERT INTO lancamentos VALUES(?,10,20,\'RECEITA\',1,?,?,?,?,\'SEGREDO\')');
 for(let id=1;id<=55;id++)inserir.run(id,`Honorário ${id}`,'15.75',id===1?'2026-11-09':'2026-11-10',id===2?'PAGO':'PENDENTE');
 let consultasFinanceiras=0;
 const executarPool=mock.method(pool,'execute',async(sql,params=[])=>{
  if(sql.includes('FROM lancamentos'))consultasFinanceiras++;
  return [db.prepare(sql.replaceAll('CURDATE()',"'2026-11-10'")).all(...params),[]];
 });
 const app=express();app.use('/api/v1/portal',portal);
 app.use((erro,_req,res,_next)=>res.status(erro.name==='ZodError'?400:500).json({erro:'Falha da fixture'}));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');
 const address=server.address();
 const requisitar=(query='',id=1)=>{
  const user=db.prepare('SELECT * FROM usuarios WHERE id=?').get(id);
  const token=sign({id,escritorioId:user.escritorio_id,nome:user.nome,email:user.email,papel:user.papel},0);
  return fetch(`http://127.0.0.1:${address.port}/api/v1/portal/cobrancas${query}`,{headers:{Cookie:`lex_sessao=${token}`}});
 };
 try{await executar({db,requisitar,consultas:()=>consultasFinanceiras});}
 finally{await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));executarPool.mock.restore();db.close();}
}

test('portal pagina somente receitas compartilhadas do cliente e do escritório da sessão',async()=>ambiente(async({requisitar})=>{
 const primeira=await requisitar();assert.equal(primeira.status,200);
 const itens=await primeira.json();assert.equal(itens.length,50);assert.equal(itens[0].id,55);assert.equal(itens.at(-1).id,6);
 assert.deepEqual(Object.keys(itens[0]).sort(),['descricao','id','status','valor','vencimento']);
 assert.ok(itens.every(x=>x.id<1000));
 const segunda=await requisitar('?antes=6');assert.equal(segunda.status,200);
 const restantes=await segunda.json();assert.deepEqual(restantes.map(x=>x.id),[5,4,3,2,1]);
 assert.equal(new Set([...itens,...restantes].map(x=>x.id)).size,55);
}));

test('filtros de cobranças preservam vínculo e diferenciam pendente, pago e vencido',async()=>ambiente(async({requisitar})=>{
 const vencidas=await requisitar('?situacao=VENCIDO');assert.deepEqual((await vencidas.json()).map(x=>x.id),[1]);
 const pagas=await requisitar('?situacao=PAGO');assert.deepEqual((await pagas.json()).map(x=>x.id),[2]);
 const pendentes=await requisitar('?situacao=PENDENTE&antes=6');assert.deepEqual((await pendentes.json()).map(x=>x.id),[5,4,3,1]);
}));

test('vínculo revogado, cliente desativado e perfil administrativo não leem cobranças do portal',async()=>ambiente(async({db,requisitar,consultas})=>{
 for(const id of [2,3,4])assert.equal((await requisitar('',id)).status,403);
 assert.equal(consultas(),0);
 assert.equal((await requisitar()).status,200);
 db.exec('UPDATE clientes SET ativo=0 WHERE id=20 AND escritorio_id=10');
 assert.equal((await requisitar('?antes=6')).status,403);assert.equal(consultas(),1);
}));

test('portal rejeita filtros, cursores e escopos adulterados antes da consulta financeira',async()=>ambiente(async({requisitar,consultas})=>{
 for(const query of ['?antes=-1','?antes=0','?antes=2abc','?antes=1.5','?antes=9007199254740992','?antes=1&antes=2','?situacao=TODOS','?cliente_id=21','?escritorio_id=11']){
  assert.equal((await requisitar(query)).status,400,query);
 }
 assert.equal(consultas(),0);
}));
