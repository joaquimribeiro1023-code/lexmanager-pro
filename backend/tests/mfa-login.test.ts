import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import bcrypt from 'bcryptjs';
import {once} from 'node:events';
import {cifrar,segredoNovo,totp,gerarCodigosRecuperacao,hashCodigoRecuperacao} from '../src/services/mfa.js';

process.env.JWT_SECRET='mfa-test-secret-'.repeat(4);
process.env.MFA_ENCRYPTION_KEY='a'.repeat(64);
const {pool}=await import('../src/config/database.js');
const {sign}=await import('../src/middleware/security.js');
const {default:auth}=await import('../src/routes/auth.js');
const {default:usuarios}=await import('../src/routes/usuarios.js');
const senha='senha-de-teste-forte';
const senhaHash=await bcrypt.hash(senha,4);

interface Conta{[chave:string]:any;id:number;escritorio_id:number;sessao_versao:number}
async function ambiente(executar:(ctx:any)=>Promise<void>,opcoes:{semMfa?:boolean;papel?:string;outroUsuario?:boolean}={}){
 const segredo=segredoNovo(),codigos=gerarCodigosRecuperacao();
 const usuario:Conta={id:1,escritorio_id:10,nome:'Conta de teste',email:'mfa@example.invalid',papel:opcoes.papel||'ADMIN',senha_hash:senhaHash,ativo:1,email_verificado_em:'2026-10-29',sessao_versao:4,mfa_segredo:opcoes.semMfa?null:cifrar(segredo),mfa_pendente:null,mfa_ultimo_contador:null,falhas_login:0,bloqueada:0};
 const hashes=new Map<string,boolean>(codigos.map(c=>[`${opcoes.outroUsuario?2:1}:${hashCodigoRecuperacao(opcoes.outroUsuario?2:1,c)}`,false]));
 const auditoria:unknown[][]=[];
 let fila=Promise.resolve();
 const executarSql=async(sql:string,params:any[]=[])=>{
  if(sql.startsWith('SELECT COUNT(*) AS total FROM auditoria'))return [[{total:0}],[]];
  if(sql.startsWith('SELECT')&&sql.includes('FROM assinaturas'))return [[{status:'ATIVA',data_fim:null}],[]];
  if(sql.startsWith('SELECT')&&sql.includes('FROM usuarios')){
   if(sql.includes('WHERE email=')&&params[0]!==usuario.email)return [[],[]];
   if(sql.includes('WHERE id=')&&Number(params[0])!==usuario.id)return [[],[]];
   if(sql.includes('AND escritorio_id=')&&Number(params[1])!==usuario.escritorio_id)return [[],[]];
   if(sql.includes('codigosRestantes'))return [[{ativo:usuario.mfa_segredo?1:0,codigosRestantes:[...hashes].filter(([key,usado])=>key.startsWith('1:')&&!usado).length}],[]];
   return [[{...usuario}],[]];
  }
  if(sql.startsWith('UPDATE mfa_codigos_recuperacao')){
   const chave=`${params[0]}:${params[1]}`;
   if(!hashes.has(chave)||hashes.get(chave))return [{affectedRows:0},[]];
   hashes.set(chave,true);return [{affectedRows:1},[]];
  }
  if(sql.startsWith('DELETE FROM mfa_codigos_recuperacao')){for(const chave of hashes.keys())if(chave.startsWith(`${params[0]}:`))hashes.delete(chave);return [{affectedRows:1},[]];}
  if(sql.startsWith('INSERT INTO mfa_codigos_recuperacao')){for(let i=0;i<params.length;i+=2)hashes.set(`${params[i]}:${params[i+1]}`,false);return [{affectedRows:params.length/2},[]];}
  if(sql.startsWith('INSERT INTO auditoria')){auditoria.push(params);return [{affectedRows:1},[]];}
  if(sql.startsWith('UPDATE usuarios SET mfa_ultimo_contador=')){
   if(usuario.mfa_ultimo_contador!==null&&usuario.mfa_ultimo_contador>=params[0])return [{affectedRows:0},[]];
   usuario.mfa_ultimo_contador=params[0];return [{affectedRows:1},[]];
  }
  if(sql.startsWith('UPDATE usuarios SET mfa_segredo=mfa_pendente')){usuario.mfa_segredo=usuario.mfa_pendente;usuario.mfa_pendente=null;usuario.mfa_ultimo_contador=params[0];usuario.sessao_versao++;return [{affectedRows:1},[]];}
  if(sql.startsWith('UPDATE usuarios SET mfa_segredo=NULL')){usuario.mfa_segredo=null;usuario.mfa_pendente=null;usuario.mfa_ultimo_contador=null;usuario.sessao_versao++;return [{affectedRows:1},[]];}
  if(sql.startsWith('UPDATE usuarios SET sessao_versao=sessao_versao+1')){usuario.sessao_versao++;return [{affectedRows:1},[]];}
  if(sql.startsWith('UPDATE usuarios SET falhas_login=0')){usuario.falhas_login=0;usuario.sessao_versao=params[0];return [{affectedRows:1},[]];}
  if(sql.startsWith('UPDATE usuarios SET falhas_login=LEAST')){usuario.falhas_login++;return [{affectedRows:1},[]];}
  if(sql.startsWith('UPDATE usuarios SET bloqueado_ate=')){usuario.falhas_login++;return [{affectedRows:1},[]];}
  throw new Error('SQL não previsto no teste: '+sql);
 };
 const poolExecute=mock.method(pool,'execute',executarSql as any);
 const poolConnection=mock.method(pool,'getConnection',(async()=>{
  let liberar:(()=>void)|null=null,snapshot:any;
  const terminar=()=>{liberar?.();liberar=null;};
  return {
   beginTransaction:async()=>{const anterior=fila;fila=new Promise<void>(resolve=>{liberar=resolve;});await anterior;snapshot={usuario:{...usuario},hashes:[...hashes],auditoria:auditoria.length};},
   execute:executarSql,
   commit:async()=>terminar(),
   rollback:async()=>{if(liberar){Object.assign(usuario,snapshot.usuario);hashes.clear();for(const [chave,usado]of snapshot.hashes)hashes.set(chave,usado);auditoria.length=snapshot.auditoria;terminar();}},
   release:terminar
  };
 }) as any);
 const app=express();app.use(express.json());app.use('/auth',auth);app.use('/usuarios',usuarios);
 app.use((erro:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>res.status(erro.name==='ZodError'?400:500).json({erro:erro.message}));
 const servidor=app.listen(0,'127.0.0.1');await once(servidor,'listening');
 const endereco=servidor.address();if(!endereco||typeof endereco==='string')throw new Error('Porta de teste inválida');
 const cookie=()=>`lex_sessao=${sign({id:usuario.id,escritorioId:usuario.escritorio_id,nome:usuario.nome,email:usuario.email,papel:usuario.papel},usuario.sessao_versao)}`;
 const requisitar=async(rota:string,body?:unknown,sessaoCookie?:string)=>fetch(`http://127.0.0.1:${endereco.port}`+rota,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(sessaoCookie?{Cookie:sessaoCookie}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 try{await executar({usuario,segredo,codigos,hashes,auditoria,cookie,requisitar});}
 finally{await new Promise<void>((resolve,reject)=>servidor.close(err=>err?reject(err):resolve()));poolExecute.mock.restore();poolConnection.mock.restore();}
}

test('recuperação MFA não contorna senha nem segundo fator',async()=>ambiente(async({usuario,codigos,hashes,requisitar}:any)=>{
 const errado=await requisitar('/auth/login',{email:usuario.email,senha:'senha-errada',codigoRecuperacao:codigos[0]});assert.equal(errado.status,401);
 const ausente=await requisitar('/auth/login',{email:usuario.email,senha});assert.equal(ausente.status,401);
 assert.ok([...hashes.values()].every(usado=>!usado));
}));

test('login de recuperação consome uma vez e revoga cookies anteriores',async()=>ambiente(async({usuario,codigos,cookie,requisitar,auditoria}:any)=>{
 const antigo=cookie();
 const resposta=await requisitar('/auth/login',{email:usuario.email,senha,codigoRecuperacao:codigos[0]});assert.equal(resposta.status,200);
 assert.equal((await resposta.json()).recuperacaoMfa,true);assert.equal(usuario.sessao_versao,5);
 assert.equal((await requisitar('/auth/me',undefined,antigo)).status,401);
 const novo=resposta.headers.get('set-cookie')!.split(';')[0];assert.equal((await requisitar('/auth/me',undefined,novo)).status,200);
 assert.equal((await requisitar('/auth/login',{email:usuario.email,senha,codigoRecuperacao:codigos[0]})).status,401);
 assert.ok(usuario.mfa_segredo,'o login de recuperação preserva o MFA');
 assert.ok(auditoria.some((a:unknown[])=>a[2]==='RECUPERAR_ACESSO_MFA'));
 assert.ok(!JSON.stringify(auditoria).includes(codigos[0]));
}));

test('duas requisições simultâneas com o mesmo recovery code liberam só uma sessão',async()=>ambiente(async({usuario,codigos,requisitar}:any)=>{
 const respostas=await Promise.all([1,2].map(()=>requisitar('/auth/login',{email:usuario.email,senha,codigoRecuperacao:codigos[0]})));
 assert.deepEqual(respostas.map(r=>r.status).sort(),[200,401]);assert.equal(usuario.sessao_versao,5);
}));

test('um código guardado para outra conta não autentica o usuário',async()=>ambiente(async({usuario,codigos,requisitar}:any)=>{
 assert.equal((await requisitar('/auth/login',{email:usuario.email,senha,codigoRecuperacao:codigos[0]})).status,401);
},{outroUsuario:true}));

test('ativação entrega códigos uma vez e grava apenas seus hashes',async()=>ambiente(async({usuario,segredo,cookie,requisitar,hashes}:any)=>{
 usuario.mfa_pendente=cifrar(segredo);
 const resposta=await requisitar('/auth/mfa/confirmar',{codigo:totp(segredo)},cookie());assert.equal(resposta.status,200);
 const dados=await resposta.json();assert.equal(dados.codigosRecuperacao.length,10);
 assert.equal(hashes.size,10);for(const codigo of dados.codigosRecuperacao)assert.ok(hashes.has('1:'+hashCodigoRecuperacao(1,codigo)));
 assert.ok(usuario.mfa_segredo);assert.equal(usuario.mfa_pendente,null);assert.equal(usuario.sessao_versao,5);
},{semMfa:true}));

test('rotação exige senha e TOTP e invalida lote anterior e sessões',async()=>ambiente(async({usuario,segredo,codigos,cookie,requisitar,hashes}:any)=>{
 const antigo=cookie();
 const errado=await requisitar('/auth/mfa/recuperacao',{senha:'errada',codigo:totp(segredo)},antigo);assert.equal(errado.status,403);
 const resposta=await requisitar('/auth/mfa/recuperacao',{senha,codigo:totp(segredo)},antigo);assert.equal(resposta.status,200);
 assert.equal((await resposta.json()).codigosRecuperacao.length,10);assert.ok(!hashes.has('1:'+hashCodigoRecuperacao(1,codigos[0])));
 assert.equal((await requisitar('/auth/me',undefined,antigo)).status,401);
}));

test('troca do autenticador exige senha e código e invalida todos os códigos',async()=>ambiente(async({usuario,codigos,cookie,requisitar,hashes}:any)=>{
 const antigo=cookie();
 const resposta=await requisitar('/auth/mfa/desativar',{senha,codigoRecuperacao:codigos[0]},antigo);assert.equal(resposta.status,200);
 assert.equal(usuario.mfa_segredo,null);assert.equal(hashes.size,0);assert.equal(usuario.sessao_versao,5);
 assert.equal((await requisitar('/auth/me',undefined,antigo)).status,401);
}));

test('reset administrativo rejeita auto-reset e usuário de outro escritório',async()=>ambiente(async({cookie,requisitar,hashes}:any)=>{
 const atual=cookie();
 assert.equal((await requisitar('/usuarios/1/resetar-mfa',{senha},atual)).status,400);
 assert.equal((await requisitar('/usuarios/2/resetar-mfa',{senha},atual)).status,404);
 assert.equal(hashes.size,10);
}));

test('reset administrativo exige a senha atual de quem executa',async()=>ambiente(async({cookie,requisitar,hashes,usuario}:any)=>{
 const atual=cookie(),versao=usuario.sessao_versao;
 assert.equal((await requisitar('/usuarios/2/resetar-mfa',{},atual)).status,400);
 assert.equal((await requisitar('/usuarios/2/resetar-mfa',{senha:'errada'},atual)).status,403);
 assert.equal(hashes.size,10);assert.equal(usuario.sessao_versao,versao);assert.ok(usuario.mfa_segredo);
}));

test('perfil não administrativo não pode redefinir MFA de outra pessoa',async()=>ambiente(async({cookie,requisitar}:any)=>{
 assert.equal((await requisitar('/usuarios/2/resetar-mfa',{senha},cookie())).status,403);
},{papel:'ADVOGADO'}));
