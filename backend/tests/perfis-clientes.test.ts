import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {once} from 'node:events';
import {backendDir} from '../src/config/ambiente.js';

process.env.JWT_SECRET='perfis-test-secret-'.repeat(3);
process.env.NODE_ENV='test';
process.env.MFA_ENCRYPTION_KEY='c'.repeat(64);
const {pool}=await import('../src/config/database.js');
const {sign}=await import('../src/middleware/security.js');
const {default:crud}=await import('../src/routes/crud.js');
const {default:auth}=await import('../src/routes/auth.js');

const PAPEIS=['ADMIN','ADVOGADO','SECRETARIA','ESTAGIARIO','FINANCEIRO'] as const;
type Papel=typeof PAPEIS[number];
interface Opcoes{documentoEmUso?:{nome:string;ativo:number;tipo:string};escritorioFalha?:boolean}
async function ambiente(executar:(ctx:{chamar:(metodo:string,rota:string,papel:Papel,body?:unknown)=>Promise<Response>;consultas:{sql:string;params:any[]}[]})=>Promise<void>,opcoes:Opcoes={}){
 const consultas:{sql:string;params:any[]}[]=[];
 const executarSql=async(sql:string,params:any[]=[])=>{
  consultas.push({sql,params});
  if(sql.startsWith('SELECT id,escritorio_id,nome,email,papel,sessao_versao')){
   const papel=PAPEIS[Number(params[0])-1];
   return [papel?[{id:Number(params[0]),escritorio_id:10,nome:papel+' Silva',email:`${papel.toLowerCase()}@example.invalid`,papel,sessao_versao:0,email_verificado_em:'2026-10-30'}]:[],[]];
  }
  if(sql.startsWith('SELECT status,data_fim FROM assinaturas'))return [[{status:'ATIVA',data_fim:null}],[]];
  if(sql.startsWith('SELECT nome FROM escritorios')){if(opcoes.escritorioFalha)throw new Error('falha simulada');return [[{nome:'Escritório Joaquim'}],[]];}
  if(sql.startsWith('SELECT nome,ativo,tipo FROM clientes'))return [opcoes.documentoEmUso&&!sql.includes('id<>?')?[opcoes.documentoEmUso]:[],[]];
  if(sql.startsWith('SELECT id FROM escritorios'))return [[{id:10}],[]];
  if(sql.startsWith('UPDATE clientes t SET')||sql.startsWith('INSERT INTO clientes')||sql.startsWith('INSERT INTO auditoria'))return [{affectedRows:1,insertId:99},[]];
  throw new Error('SQL não previsto no teste: '+sql);
 };
 const poolExecute=mock.method(pool,'execute',executarSql as any);
 const poolConnection=mock.method(pool,'getConnection',(async()=>({beginTransaction:async()=>{},execute:executarSql,commit:async()=>{},rollback:async()=>{},release:()=>{}})) as any);
 const app=express();app.use(express.json());app.use('/auth',auth);app.use('/',crud);
 app.use((erro:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>res.status(erro.name==='ZodError'?400:500).json({erro:erro.message}));
 const servidor=app.listen(0,'127.0.0.1');await once(servidor,'listening');
 const endereco=servidor.address();if(!endereco||typeof endereco==='string')throw new Error('Porta de teste inválida');
 const chamar=(metodo:string,rota:string,papel:Papel,body?:unknown)=>{
  const id=PAPEIS.indexOf(papel)+1;
  return fetch(`http://127.0.0.1:${endereco.port}${rota}`,{method:metodo,headers:{'Content-Type':'application/json',Cookie:`lex_sessao=${sign({id,escritorioId:10,nome:papel,email:'x@example.invalid',papel},0)}`},body:body===undefined?undefined:JSON.stringify(body)});
 };
 try{await executar({chamar,consultas});}
 finally{await new Promise<void>((resolve,reject)=>servidor.close(err=>err?reject(err):resolve()));poolExecute.mock.restore();poolConnection.mock.restore();}
}

// Mapa ESCRITA usado pela tela (frontend/js/modulos.js), lido do próprio arquivo.
function escritaDaTela():Record<string,string[]>{
 // O teste compilado roda numa pasta temporária: o caminho parte da raiz do backend.
 const fonte=readFileSync(join(backendDir,'..','frontend','js','modulos.js'),'utf8');
 const inicio=fonte.indexOf('const ESCRITA='),fim=fonte.indexOf('};',inicio)+1;
 return vm.runInNewContext('('+fonte.slice(inicio+'const ESCRITA='.length,fim)+')');
}

test('a tela oferece criar exatamente o que o servidor aceita, em todos os módulos e perfis',async()=>ambiente(async({chamar})=>{
 const escrita=escritaDaTela();
 for(const modulo of ['clientes','processos','agenda','prazos','tarefas','financeiro']){
  for(const papel of PAPEIS){
   // Corpo vazio: quem pode gravar recebe erro de validação (400); quem não pode é barrado antes (403).
   const r=await chamar('POST','/'+modulo,papel,{});
   const telaPermite=escrita[modulo].includes(papel);
   assert.equal(r.status===403,!telaPermite,`${papel} em ${modulo}: servidor ${r.status}, tela ${telaPermite?'oferece':'esconde'}`);
  }
 }
}));

const cliente={tipo:'PF',nome:'Ana Cliente',documento:'529.982.247-25',email:null,telefone:null,observacoes:null};
test('CPF já cadastrado recebe mensagem clara em vez de "registro duplicado"',async()=>{
 await ambiente(async({chamar})=>{
  const r=await chamar('POST','/clientes','SECRETARIA',cliente);
  assert.equal(r.status,409);assert.equal((await r.json()).erro,'Já existe um cliente com este CPF: Ana Antiga.');
 },{documentoEmUso:{nome:'Ana Antiga',ativo:1,tipo:'PF'}});
 await ambiente(async({chamar})=>{
  const r=await chamar('POST','/clientes','ADMIN',{...cliente,tipo:'PJ',documento:'11.222.333/0001-81'});
  assert.equal(r.status,409);assert.match((await r.json()).erro,/CNPJ pertence a um cliente desativado \(Beta Ltda\)/);
 },{documentoEmUso:{nome:'Beta Ltda',ativo:0,tipo:'PJ'}});
 await ambiente(async({chamar,consultas})=>{
  // Na edição, o próprio cliente não conta como duplicado.
  const r=await chamar('PUT','/clientes/7','ADVOGADO',cliente);
  assert.equal(r.status,200);
  const busca=consultas.find(c=>c.sql.startsWith('SELECT nome,ativo,tipo FROM clientes'))!;
  assert.match(busca.sql,/AND id<>\?/);assert.deepEqual(busca.params,[10,'52998224725',7]);
 },{documentoEmUso:{nome:'Ana Cliente',ativo:1,tipo:'PF'}});
});

test('/auth/me informa o escritório da conta e não falha se o nome não puder ser lido',async()=>{
 await ambiente(async({chamar})=>{
  const r=await chamar('GET','/auth/me','FINANCEIRO');
  assert.equal(r.status,200);const s=await r.json();
  assert.equal(s.papel,'FINANCEIRO');assert.equal(s.escritorioNome,'Escritório Joaquim');
 });
 await ambiente(async({chamar})=>{
  const r=await chamar('GET','/auth/me','ADMIN');
  assert.equal(r.status,200);assert.equal((await r.json()).escritorioNome,undefined);
 },{escritorioFalha:true});
});
