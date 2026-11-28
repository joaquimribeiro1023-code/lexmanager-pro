import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

process.env.NODE_ENV='test';
process.env.JWT_SECRET='auditoria-fixture-sem-segredos-'.repeat(3);
process.env.DOTENV_CONFIG_PATH ||= join(tmpdir(),'lexmanager-auditoria-fixture-inexistente.env');
const {pool}=await import('../src/config/database.js');
const {sign}=await import('../src/middleware/security.js');
const {default:administracao}=await import('../src/routes/administracao.js');
type Papel='ADMIN'|'ADVOGADO'|'SECRETARIA'|'ESTAGIARIO'|'FINANCEIRO'|'CLIENTE';

async function ambiente(executar:(ctx:{get:(query?:string,papel?:Papel,escritorio?:number,anonimo?:boolean)=>Promise<Response>;consultas:Array<{sql:string;params:any[]}>})=>Promise<void>){
 const consultas:Array<{sql:string;params:any[]}>=[];
 const registros=Array.from({length:82},(_,i)=>({id:200-i,escritorio_id:10,acao:i%2?'ATUALIZAR':'CRIAR',entidade:i%2?'processos':'clientes',entidade_id:i+1,criado_em:`2026-11-${String(i%3+1).padStart(2,'0')} 23:59:59`,autor:'Pessoa do escritório',detalhes:'TOKEN_PRIVADO_FIXTURE'}));
 registros.push({id:500,escritorio_id:20,acao:'CRIAR',entidade:'clientes',entidade_id:99,criado_em:'2026-11-02 10:00:00',autor:'Outro escritório',detalhes:'OUTRO_TOKEN_PRIVADO'});
 let proximoPapel:Papel='ADMIN',proximoEscritorio=10;
 const banco=mock.method(pool,'execute',(async(sql:string,params:any[]=[])=>{
  if(sql.startsWith('SELECT id,escritorio_id,nome,email,papel,sessao_versao'))return [[{id:1,escritorio_id:proximoEscritorio,nome:'Administrador',email:'fixture@example.invalid',papel:proximoPapel,sessao_versao:0,email_verificado_em:'2026-11-01'}],[]];
  consultas.push({sql,params});assert.match(sql,/FROM auditoria a/);
  assert.match(sql,/WHERE a\.escritorio_id=\?/);assert.match(sql,/u\.escritorio_id=a\.escritorio_id/);
  assert.ok(!/detalhes|token|senha|email|a\.\*/i.test(sql));
  let indice=0;const escritorio=params[indice++];let lista=registros.filter(r=>r.escritorio_id===escritorio);
  if(sql.includes('a.id<?')){const antes=params[indice++];lista=lista.filter(r=>r.id<antes);}
  if(sql.includes('a.acao=?')){const acao=params[indice++];lista=lista.filter(r=>r.acao===acao);}
  if(sql.includes('a.entidade=?')){const entidade=params[indice++];lista=lista.filter(r=>r.entidade===entidade);}
  if(sql.includes('a.criado_em>=?')){const inicio=params[indice++];lista=lista.filter(r=>r.criado_em.slice(0,10)>=inicio);}
  if(sql.includes('a.criado_em<DATE_ADD')){const fim=params[indice++];lista=lista.filter(r=>r.criado_em.slice(0,10)<=fim);}
  assert.equal(indice,params.length);return [lista.sort((a,b)=>b.id-a.id).slice(0,51),[]];
 }) as any);
 const app=express();app.use('/administracao',administracao);
 app.use((erro:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>res.status(erro.name==='ZodError'?400:500).json({erro:'Falha da fixture'}));
 const servidor=app.listen(0,'127.0.0.1');await once(servidor,'listening');const endereco=servidor.address();
 if(!endereco||typeof endereco==='string')throw Error('Porta inválida');
 const get=(query='',papel:Papel='ADMIN',escritorio=10,anonimo=false)=>{
  proximoPapel=papel;proximoEscritorio=escritorio;
  const cookie=sign({id:1,escritorioId:escritorio,nome:'Fixture',email:'fixture@example.invalid',papel},0);
  return fetch(`http://127.0.0.1:${endereco.port}/administracao/auditoria${query}`,{headers:anonimo?{}:{Cookie:`lex_sessao=${cookie}`}});
 };
 try{await executar({get,consultas});}
 finally{await new Promise<void>((resolve,reject)=>servidor.close(erro=>erro?reject(erro):resolve()));banco.mock.restore();}
}

test('auditoria exige sessão e ADMIN, sem executar consulta para os demais perfis',async()=>ambiente(async({get,consultas})=>{
 assert.equal((await get('','ADMIN',10,true)).status,401);
 for(const papel of ['ADVOGADO','SECRETARIA','ESTAGIARIO','FINANCEIRO','CLIENTE'] as const)assert.equal((await get('',papel)).status,403);
 assert.equal(consultas.length,0);
}));

test('auditoria isola escritório, autor e projeção mesmo com campos privados na fixture',async()=>ambiente(async({get,consultas})=>{
 const resposta=await get();assert.equal(resposta.status,200);assert.equal(resposta.headers.get('cache-control'),'no-store');
 const corpo=await resposta.json();assert.equal(corpo.itens.length,50);
 assert.deepEqual(Object.keys(corpo.itens[0]),['id','acao','entidade','entidade_id','criado_em','autor']);
 assert.ok(!JSON.stringify(corpo).includes('TOKEN_PRIVADO'));assert.ok(!JSON.stringify(corpo).includes('Outro escritório'));
 assert.deepEqual(consultas[0].params,[10]);
 const outro=await (await get('','ADMIN',20)).json();assert.deepEqual(outro.itens.map((r:any)=>r.id),[500]);assert.equal(outro.proximoCursor,null);
 assert.deepEqual(consultas[1].params,[20]);
}));

test('auditoria pagina por ID sem duplicar ou omitir o registro usado para detectar próxima página',async()=>ambiente(async({get,consultas})=>{
 const primeira=await (await get()).json();assert.equal(primeira.proximoCursor,151);
 const segunda=await (await get('?antes='+primeira.proximoCursor)).json();assert.equal(segunda.itens.length,32);assert.equal(segunda.itens[0].id,150);assert.equal(segunda.proximoCursor,null);
 const ids=[...primeira.itens,...segunda.itens].map((r:any)=>r.id);assert.equal(new Set(ids).size,82);assert.equal(ids.at(-1),119);
 assert.match(consultas[1].sql,/a\.id<\?.*ORDER BY a\.id DESC LIMIT 51/s);assert.deepEqual(consultas[1].params,[10,151]);
}));

test('filtros da auditoria são combinados com parâmetros e incluem o último horário da data final',async()=>ambiente(async({get,consultas})=>{
 const resposta=await get('?antes=190&acao=CRIAR&entidade=clientes&dataInicio=2026-11-02&dataFim=2026-11-02');assert.equal(resposta.status,200);
 const corpo=await resposta.json();assert.ok(corpo.itens.length>0);for(const item of corpo.itens){assert.ok(item.id<190);assert.equal(item.acao,'CRIAR');assert.equal(item.entidade,'clientes');assert.equal(item.criado_em,'2026-11-02 23:59:59');}
 assert.deepEqual(consultas[0].params,[10,190,'CRIAR','clientes','2026-11-02','2026-11-02']);
 assert.match(consultas[0].sql,/a\.criado_em>=\? AND a\.criado_em<DATE_ADD\(\?,INTERVAL 1 DAY\)/);
 const vazio=await (await get('?entidade=usuarios')).json();assert.deepEqual(vazio,{itens:[],proximoCursor:null});
}));

test('auditoria rejeita injeção, filtros compostos, datas inexistentes e tentativa de escolher tenant',async()=>ambiente(async({get,consultas})=>{
 for(const query of ['?antes=-1','?antes=1.5','?antes=9007199254740992','?antes[]=100','?acao=CRIAR%27%20OR%201=1','?entidade=clientes%20--','?entidade[]=clientes','?acao=CRIAR&acao=ATUALIZAR','?dataInicio=2026-02-30','?dataFim=2026-13-01','?dataInicio=2026-11-03&dataFim=2026-11-02','?escritorio_id=20'])assert.equal((await get(query)).status,400,query);
 assert.equal(consultas.length,0);
}));
