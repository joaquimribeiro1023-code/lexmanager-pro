import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';

process.env.JWT_SECRET='financeiro-test-secret-'.repeat(3);
process.env.NODE_ENV='test';
const {pool}=await import('../src/config/database.js');
const {sign}=await import('../src/middleware/security.js');
const {default:crud}=await import('../src/routes/crud.js');

const PAPEIS=['ADMIN','ADVOGADO','SECRETARIA','ESTAGIARIO','FINANCEIRO'] as const;
type Papel=typeof PAPEIS[number];
async function ambiente(executar:(ctx:{get:(rota:string,papel:Papel)=>Promise<Response>;consultas:{sql:string;params:any[]}[]})=>Promise<void>){
 const consultas:{sql:string;params:any[]}[]=[];
 const executarSql=async(sql:string,params:any[]=[])=>{
  consultas.push({sql,params});
  if(sql.startsWith('SELECT id,escritorio_id,nome,email,papel,sessao_versao')){
   const papel=PAPEIS[Number(params[0])-1];
   return [papel?[{id:Number(params[0]),escritorio_id:10,nome:papel,email:`${papel.toLowerCase()}@example.invalid`,papel,sessao_versao:0,email_verificado_em:'2026-10-30'}]:[],[]];
  }
  if(sql.startsWith('SELECT id,nome FROM clientes'))return [[{id:7,nome:'Ana Cliente'},{id:8,nome:'Beta Ltda'}],[]];
  if(sql.includes('aReceber')&&sql.includes('FROM lancamentos'))return [[{aReceber:'1500.00',vencido:'500.00',qtdReceitasVencidas:1,qtdVencidos:2,recebidoMes:'300.00',aPagar:'120.50'}],[]];
  if(sql.startsWith('SELECT t.*, c.nome AS cliente_nome FROM lancamentos t'))return [[],[]];
  if(sql.startsWith('SELECT t.*, t.nome AS rotulo FROM clientes t'))return [[{id:7,nome:'Ana Cliente',documento:'52998224725',email:'ana@example.invalid'}],[]];
  throw new Error('SQL não previsto no teste: '+sql);
 };
 const poolExecute=mock.method(pool,'execute',executarSql as any);
 const app=express();app.use(express.json());app.use('/',crud);
 app.use((erro:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>res.status(erro.name==='ZodError'?400:500).json({erro:erro.message}));
 const servidor=app.listen(0,'127.0.0.1');await once(servidor,'listening');
 const endereco=servidor.address();if(!endereco||typeof endereco==='string')throw new Error('Porta de teste inválida');
 const get=(rota:string,papel:Papel)=>{
  const id=PAPEIS.indexOf(papel)+1;
  return fetch(`http://127.0.0.1:${endereco.port}${rota}`,{headers:{Cookie:`lex_sessao=${sign({id,escritorioId:10,nome:papel,email:'x@example.invalid',papel},0)}`}});
 };
 try{await executar({get,consultas});}
 finally{await new Promise<void>((resolve,reject)=>servidor.close(err=>err?reject(err):resolve()));poolExecute.mock.restore();}
}

test('Financeiro vincula cliente ao lançamento recebendo só id e nome, sem abrir a carteira de clientes',async()=>ambiente(async({get,consultas})=>{
 const r=await get('/financeiro/clientes','FINANCEIRO');
 assert.equal(r.status,200);
 const lista=await r.json();
 assert.deepEqual(lista,[{id:7,nome:'Ana Cliente'},{id:8,nome:'Beta Ltda'}]);
 const sql=consultas.find(c=>c.sql.startsWith('SELECT id,nome FROM clientes'))!;
 assert.match(sql.sql,/escritorio_id=\? AND ativo=1/);
 assert.deepEqual(sql.params,[10],'somente o escritório da sessão');
 assert.ok(!/documento|email|telefone|observacoes|t\.\*/.test(sql.sql),'nenhum dado pessoal além do nome');
 // A carteira completa (CPF, contatos) continua fechada para o Financeiro.
 assert.equal((await get('/clientes','FINANCEIRO')).status,403);
 assert.equal((await get('/financeiro/clientes','ADMIN')).status,200);
 for(const papel of ['ADVOGADO','SECRETARIA','ESTAGIARIO'] as const)assert.equal((await get('/financeiro/clientes',papel)).status,403,papel);
}));

test('resumo do Financeiro devolve números e é restrito a Admin e Financeiro',async()=>ambiente(async({get})=>{
 const r=await get('/financeiro/resumo','FINANCEIRO');
 assert.equal(r.status,200);
 assert.deepEqual(await r.json(),{aReceber:1500,vencido:500,qtdReceitasVencidas:1,qtdVencidos:2,recebidoMes:300,aPagar:120.5});
 assert.equal((await get('/financeiro/resumo','ADMIN')).status,200);
 for(const papel of ['ADVOGADO','SECRETARIA','ESTAGIARIO'] as const)assert.equal((await get('/financeiro/resumo',papel)).status,403,papel);
}));

test('abas do Financeiro filtram por status, e "vencido" é pendente com vencimento passado',async()=>ambiente(async({get,consultas})=>{
 const ultimaLista=()=>consultas.filter(c=>c.sql.startsWith('SELECT t.*, c.nome AS cliente_nome FROM lancamentos t')).at(-1)!;
 assert.equal((await get('/financeiro?situacao=VENCIDO','FINANCEIRO')).status,200);
 assert.match(ultimaLista().sql,/t\.status='PENDENTE' AND t\.vencimento<CURDATE\(\)/);
 for(const status of ['PENDENTE','PAGO']){
  assert.equal((await get('/financeiro?situacao='+status,'FINANCEIRO')).status,200);
  const {sql,params}=ultimaLista();
  assert.match(sql,/AND t\.status=\?/);assert.ok(params.includes(status));
  assert.ok(!/t\.situacao/.test(sql),'lancamentos não tem coluna situacao');
 }
 assert.equal((await get('/financeiro?situacao=QUALQUER','FINANCEIRO')).status,200);
 assert.ok(!/t\.status|t\.situacao|CURDATE/.test(ultimaLista().sql),'valor desconhecido é ignorado');
 assert.equal((await get('/financeiro','ADVOGADO')).status,403);
}));
