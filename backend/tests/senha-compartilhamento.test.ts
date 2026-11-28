import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import bcrypt from 'bcryptjs';
import {once} from 'node:events';

process.env.JWT_SECRET='senha-compartilhamento-test-secret-'.repeat(2);
const {pool}=await import('../src/config/database.js');
const {sign}=await import('../src/middleware/security.js');
const {hashToken}=await import('../src/services/email.js');
const {default:auth}=await import('../src/routes/auth.js');
const {default:documentos}=await import('../src/routes/documentos.js');

const senha='senha-atual-sintetica';
const senhaHash=await bcrypt.hash(senha,4);
const tokenAntigo='b'.repeat(64);
interface Opcoes{falhaAuditoria?:boolean;processoId?:number|null;outroEscritorio?:boolean;inativo?:boolean}

async function ambiente(executar:(ctx:any)=>Promise<void>,opcoes:Opcoes={}){
 const usuario={id:1,escritorio_id:10,nome:'Administrador',email:'admin@example.invalid',papel:'ADMIN' as const,
  ativo:opcoes.inativo?0:1,email_verificado_em:'2026-11-01',sessao_versao:0,senha_hash:senhaHash};
 const documento={id:7,escritorio_id:opcoes.outroEscritorio?20:10,processo_id:opcoes.processoId===undefined?3:opcoes.processoId,compartilhar_cliente:0};
 const tokens=[{id:1,usuario_id:1,token_hash:hashToken(tokenAntigo),usado:false,criado_em:new Date(Date.now()-10*60_000)}];
 const auditoria:unknown[][]=[];
 const consultas:{sql:string;transacao:boolean}[]=[];
 let fila=Promise.resolve();
 const executarSql=async(sql:string,params:any[]=[],transacao=false):Promise<any>=>{
  consultas.push({sql,transacao});
  if(sql.startsWith('SELECT id,escritorio_id,nome,email,papel,sessao_versao'))return [[{...usuario}],[]];
  if(sql.startsWith('SELECT status,data_fim FROM assinaturas'))return [[{status:'ATIVA',data_fim:null}],[]];
  if(sql.startsWith('SELECT senha_hash FROM usuarios'))return [usuario.ativo? [{senha_hash:usuario.senha_hash}]:[],[]];
  if(sql.startsWith('SELECT id FROM usuarios WHERE email='))return [usuario.ativo&&params[0]===usuario.email?[{id:1}]:[],[]];
  if(sql.startsWith('SELECT id,usuario_id FROM recuperacoes_senha'))return [tokens.filter(t=>t.token_hash===params[0]&&!t.usado).map(t=>({id:t.id,usuario_id:t.usuario_id})),[]];
  if(sql.startsWith('SELECT escritorio_id,email_verificado_em FROM usuarios'))return [[{escritorio_id:10,email_verificado_em:usuario.email_verificado_em}],[]];
  if(sql.startsWith('UPDATE usuarios SET senha_hash=')){usuario.senha_hash=params[0];usuario.sessao_versao++;return [{affectedRows:1},[]];}
  if(sql.startsWith('SELECT id,(criado_em>DATE_SUB')){
   const recentes=sql.includes('FROM recuperacoes_senha')?tokens.filter(t=>t.usuario_id===params[0]&&t.criado_em.getTime()>Date.now()-60*60_000):[];
   return [recentes.slice(-5).map(t=>({id:t.id,recente:t.criado_em.getTime()>Date.now()-2*60_000?1:0})),[]];
  }
  if(sql.startsWith('UPDATE recuperacoes_senha SET usado_em=')){for(const t of tokens)if(t.usuario_id===params[0]&&(!sql.includes('token_hash=?')||t.token_hash===params[1]))t.usado=true;return [{affectedRows:1},[]];}
  if(sql.startsWith('INSERT INTO recuperacoes_senha')){tokens.push({id:tokens.length+1,usuario_id:params[0],token_hash:params[1],usado:false,criado_em:new Date()});return [{affectedRows:1},[]];}
  if(sql.startsWith('SELECT d.processo_id FROM documentos'))return [documento.id===params[0]&&documento.escritorio_id===params[1]?[{processo_id:documento.processo_id}]:[],[]];
  if(sql.startsWith('UPDATE documentos SET compartilhar_cliente=')){documento.compartilhar_cliente=params[0];return [{affectedRows:1},[]];}
  if(sql.startsWith('INSERT INTO auditoria')){
   if(opcoes.falhaAuditoria)throw Error('Auditoria indisponível');
   auditoria.push(params);return [{affectedRows:1},[]];
  }
  throw Error('SQL não previsto no teste: '+sql);
 };
 const poolExecute=mock.method(pool,'execute',((sql:string,params:any[]=[])=>executarSql(sql,params)) as any);
 const poolConnection=mock.method(pool,'getConnection',(async()=>{
  let liberar:(()=>void)|null=null,snapshot:any;
  const terminar=()=>{liberar?.();liberar=null;};
  return {
   beginTransaction:async()=>{
    const anterior=fila;fila=new Promise<void>(resolve=>{liberar=resolve;});await anterior;
    snapshot={usuario:{...usuario},documento:{...documento},tokens:tokens.map(t=>({...t})),auditoria:auditoria.length};
   },
   execute:(sql:string,params:any[]=[])=>executarSql(sql,params,true),
   commit:async()=>terminar(),
   rollback:async()=>{if(liberar){Object.assign(usuario,snapshot.usuario);Object.assign(documento,snapshot.documento);tokens.splice(0,tokens.length,...snapshot.tokens);auditoria.length=snapshot.auditoria;terminar();}},
   release:terminar
  };
 }) as any);
 const app=express();app.use(express.json());app.use('/api/v1/auth',auth);app.use('/api/v1/documentos',documentos);
 app.use((erro:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>res.status(erro.name==='ZodError'?400:500).json({erro:erro.message}));
 const servidor=app.listen(0,'127.0.0.1');await once(servidor,'listening');
 const endereco=servidor.address();if(!endereco||typeof endereco==='string')throw Error('Porta inválida');
 const cookie=`lex_sessao=${sign({id:1,escritorioId:10,nome:usuario.nome,email:usuario.email,papel:usuario.papel},0)}`;
 const chamar=(metodo:string,rota:string,body?:unknown)=>fetch(`http://127.0.0.1:${endereco.port}/api/v1`+rota,{method:metodo,headers:{'Content-Type':'application/json',Cookie:cookie},body:body===undefined?undefined:JSON.stringify(body)});
 try{await executar({usuario,documento,tokens,auditoria,consultas,chamar});}
 finally{await new Promise<void>((resolve,reject)=>servidor.close(err=>err?reject(err):resolve()));poolExecute.mock.restore();poolConnection.mock.restore();}
}

test('trocar senha revoga sessões e links de recuperação anteriores',async()=>ambiente(async({usuario,tokens,auditoria,chamar}:any)=>{
 const resposta=await chamar('PATCH','/auth/senha',{senhaAtual:senha,novaSenha:'senha-nova-sintetica'});
 assert.equal(resposta.status,200);
 assert.ok(await bcrypt.compare('senha-nova-sintetica',usuario.senha_hash));
 assert.equal(usuario.sessao_versao,1);
 assert.ok(tokens.every((t:any)=>t.usado));
 assert.equal((await chamar('GET','/auth/me')).status,401);
 assert.equal((await chamar('POST','/auth/redefinir-senha',{token:tokenAntigo,novaSenha:'senha-do-link-antigo'})).status,410);
 assert.equal(auditoria[0][2],'ALTERAR_SENHA');
}));

test('duas trocas simultâneas não aceitam a senha anterior depois de outra troca',async()=>ambiente(async({chamar,usuario,auditoria}:any)=>{
 const respostas=await Promise.all(['senha-nova-primeira','senha-nova-segunda'].map(novaSenha=>chamar('PATCH','/auth/senha',{senhaAtual:senha,novaSenha})));
 assert.deepEqual(respostas.map(r=>r.status).sort(),[200,400]);
 assert.equal(usuario.sessao_versao,1);
 assert.equal(auditoria.length,1);
}));

test('falha da auditoria desfaz senha e revogação dos links',async()=>ambiente(async({usuario,tokens,chamar}:any)=>{
 const resposta=await chamar('PATCH','/auth/senha',{senhaAtual:senha,novaSenha:'senha-nova-sintetica'});
 assert.equal(resposta.status,500);
 assert.equal(usuario.senha_hash,senhaHash);
 assert.equal(usuario.sessao_versao,0);
 assert.equal(tokens[0].usado,false);
},{falhaAuditoria:true}));

test('senha atual incorreta preserva a senha e os links existentes',async()=>ambiente(async({usuario,tokens,chamar}:any)=>{
 const resposta=await chamar('PATCH','/auth/senha',{senhaAtual:'senha-incorreta',novaSenha:'senha-nova-sintetica'});
 assert.equal(resposta.status,400);assert.equal(usuario.senha_hash,senhaHash);assert.equal(tokens[0].usado,false);
}));

test('pedidos simultâneos de recuperação respeitam cooldown e preservam o link já entregue',async()=>ambiente(async({chamar,tokens,consultas}:any)=>{
 const respostas=await Promise.all([1,2].map(()=>chamar('POST','/auth/esqueci-senha',{email:'admin@example.invalid'})));
 assert.ok(respostas.every(r=>r.status===200));
 assert.equal(tokens.filter((t:any)=>!t.usado).length,2);
 assert.equal(tokens[0].usado,false,'novo pedido anônimo não invalida o link anterior');
 const usuarios=consultas.filter((q:any)=>q.sql.startsWith('SELECT id FROM usuarios WHERE email='));
 assert.ok(usuarios.length===2&&usuarios.every((q:any)=>q.transacao&&q.sql.endsWith('FOR UPDATE')));
 assert.equal((await chamar('POST','/auth/redefinir-senha',{token:tokenAntigo,novaSenha:'senha-nova-pelo-link'})).status,200);
 assert.ok(tokens.every((t:any)=>t.usado),'concluir a redefinição revoga todos os links');
}));

test('compartilhamento documental e auditoria são confirmados juntos',async()=>ambiente(async({documento,auditoria,chamar}:any)=>{
 assert.equal((await chamar('PATCH','/documentos/7/compartilhar',{compartilhar:true})).status,200);
 assert.equal(documento.compartilhar_cliente,1);assert.equal(auditoria[0][2],'COMPARTILHAR_CLIENTE');
 assert.equal((await chamar('PATCH','/documentos/7/compartilhar',{compartilhar:false})).status,200);
 assert.equal(documento.compartilhar_cliente,0);assert.equal(auditoria.length,2);
}));

test('falha de auditoria impede publicar documento no portal',async()=>ambiente(async({documento,chamar}:any)=>{
 assert.equal((await chamar('PATCH','/documentos/7/compartilhar',{compartilhar:true})).status,500);
 assert.equal(documento.compartilhar_cliente,0);
},{falhaAuditoria:true}));

test('compartilhamento rejeita documento de outro escritório e documento sem processo',async()=>{
 await ambiente(async({documento,chamar}:any)=>{
  assert.equal((await chamar('PATCH','/documentos/7/compartilhar',{compartilhar:true})).status,404);assert.equal(documento.compartilhar_cliente,0);
 },{outroEscritorio:true});
 await ambiente(async({documento,chamar}:any)=>{
  assert.equal((await chamar('PATCH','/documentos/7/compartilhar',{compartilhar:true})).status,400);assert.equal(documento.compartilhar_cliente,0);
 },{processoId:null});
});
