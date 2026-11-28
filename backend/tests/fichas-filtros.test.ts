import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

process.env.NODE_ENV='test';
process.env.JWT_SECRET='fichas-filtros-fixture-segredo-'.repeat(3);
process.env.DOTENV_CONFIG_PATH ||= join(tmpdir(),'lexmanager-fichas-fixture-inexistente.env');
const {pool}=await import('../src/config/database.js');
const {sign}=await import('../src/middleware/security.js');
const {default:crud}=await import('../src/routes/crud.js');
const {default:documentos}=await import('../src/routes/documentos.js');

interface Contexto {
 db:DatabaseSync;
 requisitar:(rota:string,id?:number)=>Promise<Response>;
 consultas:()=>number;
}
async function ambiente(executar:(contexto:Contexto)=>Promise<void>){
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE usuarios(id INTEGER,escritorio_id INTEGER,nome TEXT,email TEXT,papel TEXT,sessao_versao INTEGER,email_verificado_em TEXT,ativo INTEGER);
  CREATE TABLE clientes(id INTEGER,escritorio_id INTEGER,nome TEXT,ativo INTEGER);
  CREATE TABLE processos(id INTEGER,escritorio_id INTEGER,cliente_id INTEGER,responsavel_id INTEGER,sigilo INTEGER,numero TEXT,titulo TEXT,situacao TEXT);
  CREATE TABLE prazos(id INTEGER,escritorio_id INTEGER,processo_id INTEGER,responsavel_id INTEGER,titulo TEXT,origem TEXT,data_final TEXT,situacao TEXT);
  CREATE TABLE agenda(id INTEGER,escritorio_id INTEGER,processo_id INTEGER,titulo TEXT,local TEXT,inicio TEXT);
  CREATE TABLE documentos(id INTEGER,escritorio_id INTEGER,processo_id INTEGER,nome_original TEXT,mime TEXT,tamanho_bytes INTEGER,criado_em TEXT,compartilhar_cliente INTEGER);
  INSERT INTO usuarios VALUES
   (1,10,'Administrador','admin@example.invalid','ADMIN',0,'2026-11-01',1),
   (2,10,'Advogado','advogado@example.invalid','ADVOGADO',0,'2026-11-01',1),
   (3,10,'Estagiário','estagiario@example.invalid','ESTAGIARIO',0,'2026-11-01',1),
   (4,10,'Secretaria','secretaria@example.invalid','SECRETARIA',0,'2026-11-01',1),
   (5,10,'Financeiro','financeiro@example.invalid','FINANCEIRO',0,'2026-11-01',1),
   (6,10,'Cliente','cliente@example.invalid','CLIENTE',0,'2026-11-01',1);
  INSERT INTO clientes VALUES(20,10,'Cliente A',1),(21,10,'Cliente B',1),(30,11,'Outro escritório',1);
  INSERT INTO processos VALUES
   (11,10,20,3,0,'ESTAGIARIO-PUBLICO','Próprio estagiário','ATIVO'),
   (12,10,20,2,0,'ADVOGADO-PUBLICO','Próprio advogado','ATIVO'),
   (13,10,20,2,1,'ADVOGADO-SIGILOSO','Sigiloso advogado','ATIVO'),
   (14,10,20,9,1,'ALHEIO-SIGILOSO','Sigiloso alheio','ATIVO'),
   (15,10,21,2,0,'OUTRO-CLIENTE','Outro cliente','ATIVO'),
   (16,10,20,3,1,'ESTAGIARIO-SIGILOSO','Sigiloso estagiário','ATIVO'),
   (21,11,30,3,0,'OUTRO-ESCRITORIO','Outro escritório','ATIVO'),
   (22,11,20,2,0,'TENANT-CID-IGUAL','Cliente com id igual em outro tenant','ATIVO');
  INSERT INTO prazos VALUES
   (101,10,11,2,'Prazo do próprio processo','Manual','2026-12-01 12:00:00','ABERTO'),
   (102,10,12,3,'Prazo atribuído ao estagiário','Manual','2026-12-01 12:00:00','ABERTO'),
   (103,10,12,2,'Prazo não atribuído','Manual','2026-12-01 12:00:00','ABERTO'),
   (104,10,13,3,'Prazo sigiloso atribuído','Manual','2026-12-01 12:00:00','ABERTO'),
   (105,10,14,2,'Prazo sigiloso alheio','Manual','2026-12-01 12:00:00','ABERTO'),
   (106,10,16,2,'Prazo sigiloso próprio processo','Manual','2026-12-01 12:00:00','ABERTO'),
   (107,11,11,3,'Prazo outro tenant mesmo processo','Manual','2026-12-01 12:00:00','ABERTO');
  INSERT INTO agenda VALUES
   (201,10,11,'Agenda própria','Fórum','2026-12-01 12:00:00'),
   (202,10,12,'Agenda pública alheia','Fórum','2026-12-01 12:00:00'),
   (203,10,13,'Agenda sigilosa advogado','Fórum','2026-12-01 12:00:00'),
   (204,10,14,'Agenda sigilosa alheia','Fórum','2026-12-01 12:00:00'),
   (205,10,16,'Agenda sigilosa estagiário','Fórum','2026-12-01 12:00:00'),
   (206,10,NULL,'Agenda sem processo','Escritório','2026-12-01 12:00:00'),
   (207,11,11,'Agenda outro tenant mesmo processo','Fórum','2026-12-01 12:00:00');
  INSERT INTO documentos VALUES
   (301,10,11,'Próprio.pdf','application/pdf',100,'2026-11-01',0),
   (302,10,12,'Público.pdf','application/pdf',100,'2026-11-01',0),
   (303,10,13,'Sigiloso advogado.pdf','application/pdf',100,'2026-11-01',0),
   (304,10,14,'Sigiloso alheio.pdf','application/pdf',100,'2026-11-01',0),
   (305,10,16,'Sigiloso estagiário.pdf','application/pdf',100,'2026-11-01',0),
   (306,10,NULL,'Sem processo.pdf','application/pdf',100,'2026-11-01',0),
   (307,11,11,'Outro tenant mesmo processo.pdf','application/pdf',100,'2026-11-01',0);`);
 let consultas=0;
 const executarPool=mock.method(pool,'execute',(async(sql:string,params:any[]=[])=>{
  if(!sql.startsWith('SELECT id,escritorio_id,nome,email,papel,sessao_versao'))consultas++;
  return [db.prepare(sql).all(...params),[]];
 }) as any);
 const app=express();app.use('/api/v1/documentos',documentos);app.use('/api/v1',crud);
 app.use((erro:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>res.status(erro.name==='ZodError'?400:500).json({erro:erro.message}));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');
 const address=server.address();if(!address||typeof address==='string')throw Error('Porta inválida');
 const requisitar=(rota:string,id=1)=>{
  const user=db.prepare('SELECT * FROM usuarios WHERE id=?').get(id) as any;
  const token=sign({id,escritorioId:user.escritorio_id,nome:user.nome,email:user.email,papel:user.papel},0);
  return fetch(`http://127.0.0.1:${address.port}/api/v1${rota}`,{headers:{Cookie:`lex_sessao=${token}`}});
 };
 try{await executar({db,requisitar,consultas:()=>consultas});}
 finally{await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));executarPool.mock.restore();db.close();}
}
async function ids(response:Response){assert.equal(response.status,200,await response.clone().text());return (await response.json()).map((x:any)=>x.id);}

test('filtro de cliente preserva sigilo, responsável e escritório da carteira de processos',async()=>ambiente(async({requisitar})=>{
 assert.deepEqual(await ids(await requisitar('/processos?cliente=20',1)),[16,14,13,12,11]);
 assert.deepEqual(await ids(await requisitar('/processos?cliente=20',2)),[13,12,11]);
 assert.deepEqual(await ids(await requisitar('/processos?cliente=20',3)),[16,11]);
 assert.deepEqual(await ids(await requisitar('/processos?cliente=20',4)),[12,11]);
 assert.deepEqual(await ids(await requisitar('/processos?cliente=21',2)),[15]);
 assert.deepEqual(await ids(await requisitar('/processos?cliente=30',1)),[]);
 assert.deepEqual(await ids(await requisitar('/processos?cliente=20&antes=13',1)),[12,11]);
}));

test('filtro de prazos mantém leitura do estagiário por atribuição ou responsabilidade do processo',async()=>ambiente(async({requisitar})=>{
 assert.deepEqual(await ids(await requisitar('/prazos?processo=11',3)),[101]);
 assert.deepEqual(await ids(await requisitar('/prazos?processo=12',3)),[102]);
 assert.deepEqual(await ids(await requisitar('/prazos?processo=13',3)),[]);
 assert.deepEqual(await ids(await requisitar('/prazos?processo=16',3)),[106]);
 assert.deepEqual(await ids(await requisitar('/prazos?processo=12',2)),[103,102]);
 assert.deepEqual(await ids(await requisitar('/prazos?processo=13',2)),[104]);
 assert.deepEqual(await ids(await requisitar('/prazos?processo=14',2)),[]);
 assert.deepEqual(await ids(await requisitar('/prazos?processo=14',1)),[105]);
 assert.deepEqual(await ids(await requisitar('/prazos?processo=12&antes=103',2)),[102]);
}));

test('filtros de agenda e documentos não autorizam processos alheios ou sigilosos',async()=>ambiente(async({requisitar})=>{
 for(const [modulo,inicio] of [['agenda',200],['documentos',300]] as const){
  assert.deepEqual(await ids(await requisitar(`/${modulo}?processo=11`,3)),[inicio+1]);
  assert.deepEqual(await ids(await requisitar(`/${modulo}?processo=12`,3)),[]);
  assert.deepEqual(await ids(await requisitar(`/${modulo}?processo=16`,3)),[inicio+5]);
  assert.deepEqual(await ids(await requisitar(`/${modulo}?processo=13`,2)),[inicio+3]);
  assert.deepEqual(await ids(await requisitar(`/${modulo}?processo=14`,2)),[]);
  assert.deepEqual(await ids(await requisitar(`/${modulo}?processo=14`,1)),[inicio+4]);
  assert.deepEqual(await ids(await requisitar(`/${modulo}?processo=21`,1)),[]);
 }
}));

test('paginação de vínculos preserva filtro após cinquenta registros',async()=>ambiente(async({db,requisitar})=>{
 const prazo=db.prepare("INSERT INTO prazos VALUES(?,10,12,2,'Prazo adicional','Manual','2026-12-01 12:00:00','ABERTO')");
 const doc=db.prepare("INSERT INTO documentos VALUES(?,10,12,'Adicional.pdf','application/pdf',100,'2026-11-01',0)");
 for(let i=0;i<55;i++){prazo.run(500+i);doc.run(500+i);}
 for(const modulo of ['prazos','documentos']){
  const primeira=await ids(await requisitar(`/${modulo}?processo=12`,2));
  assert.equal(primeira.length,50);assert.equal(primeira[0],554);assert.equal(primeira.at(-1),505);
  const segunda=await ids(await requisitar(`/${modulo}?processo=12&antes=505`,2));
  assert.deepEqual(segunda,modulo==='prazos'?[504,503,502,501,500,103,102]:[504,503,502,501,500,302]);
 }
}));

test('novos filtros rejeitam identificadores adulterados ou arrays sem consultar registros',async()=>ambiente(async({requisitar,consultas})=>{
 for(const [modulo,campo] of [['processos','cliente'],['prazos','processo'],['agenda','processo'],['documentos','processo']]){
  for(const valor of ['0','-1','1.5','2abc','9007199254740992','1%20OR%201%3D1','']){
   const resposta=await requisitar(`/${modulo}?${campo}=${valor}`);assert.equal(resposta.status,400,`${modulo}: ${valor}`);
  }
  assert.equal((await requisitar(`/${modulo}?${campo}=11&${campo}=12`)).status,400);
  assert.equal((await requisitar(`/${modulo}?${campo}%5Bid%5D=11`)).status,400);
 }
 assert.equal(consultas(),0);
}));

test('filtros não liberam listagens de fichas para Financeiro ou Cliente',async()=>ambiente(async({requisitar,consultas})=>{
 for(const id of [5,6])for(const rota of ['/processos?cliente=20','/prazos?processo=11','/agenda?processo=11','/documentos?processo=11'])assert.equal((await requisitar(rota,id)).status,403);
 assert.equal(consultas(),0);
}));
