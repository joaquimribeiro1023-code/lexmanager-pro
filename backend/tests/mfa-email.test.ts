import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import bcrypt from 'bcryptjs';
import {once} from 'node:events';
import {cifrar,segredoNovo,totp} from '../src/services/mfa.js';

process.env.JWT_SECRET='mfa-email-test-secret-'.repeat(3);
process.env.MFA_ENCRYPTION_KEY='b'.repeat(64);
// Só para emailConfigurado(): o remetente é substituído e nada sai pela rede.
process.env.EMAIL_FROM='LexManager <teste@example.invalid>';process.env.SMTP_HOST='smtp.example.invalid';
process.env.SMTP_USER='teste@example.invalid';process.env.SMTP_PASSWORD='nao-usada';
const {pool}=await import('../src/config/database.js');
const {sign}=await import('../src/middleware/security.js');
const {default:auth}=await import('../src/routes/auth.js');
const {default:usuarios}=await import('../src/routes/usuarios.js');
const servico=await import('../src/services/codigoEmailMfa.js');
const senha='senha-de-teste-forte';
const senhaHash=await bcrypt.hash(senha,4);

// ---------- regras do código (sem banco) ----------
test('código por e-mail: uso único, 5 erros descartam, validade e intervalo de reenvio',async()=>{
 servico.descartarCodigoEmail();
 const caixa:string[]=[];const remetente=async(_d:string,_a:string,texto:string)=>{caixa.push(texto);};
 const t0=1_000_000;
 assert.equal(await servico.enviarCodigoEmail(7,'a@example.invalid','Escritório',remetente,t0),'enviado');
 const codigo=/\b(\d{6})\b/.exec(caixa[0])![1];
 assert.equal(await servico.enviarCodigoEmail(7,'a@example.invalid','Escritório',remetente,t0+30_000),'aguarde');
 assert.equal(caixa.length,1,'reenvio antes de 60 s não manda outro e-mail');
 assert.equal(servico.esperaNovoCodigoEmail(7,t0+30_000),30);
 assert.equal(servico.conferirCodigoEmail(7,codigo,t0+1000),true);
 assert.equal(servico.conferirCodigoEmail(7,codigo,t0+1000),false,'o mesmo código não vale duas vezes');
 // Cinco erros descartam o código certo.
 await servico.enviarCodigoEmail(8,'b@example.invalid','E',remetente,t0);
 const certo=/\b(\d{6})\b/.exec(caixa[1])![1],errado=certo==='000000'?'111111':'000000';
 for(let i=0;i<5;i++)assert.equal(servico.conferirCodigoEmail(8,errado,t0),false);
 assert.equal(servico.conferirCodigoEmail(8,certo,t0),false);
 // Vencido após 10 minutos.
 await servico.enviarCodigoEmail(9,'c@example.invalid','E',remetente,t0);
 assert.equal(servico.conferirCodigoEmail(9,/\b(\d{6})\b/.exec(caixa[2])![1],t0+10*60_000+1),false);
 // Falha no envio não deixa código válido nem bloqueia nova tentativa.
 assert.equal(await servico.enviarCodigoEmail(10,'d@example.invalid','E',async()=>{throw Error('smtp');},t0),'falhou');
 assert.equal(await servico.enviarCodigoEmail(10,'d@example.invalid','E',remetente,t0+1),'enviado');
 assert.equal(servico.mascararEmail('joaquim@gmail.com'),'j******@gmail.com');
 assert.ok(!caixa.join('').includes('undefined'));
});

// ---------- login e configuração com banco simulado ----------
async function ambiente(executar:(ctx:any)=>Promise<void>,opcoes:{totp?:boolean;email?:boolean;colunaEmail?:boolean}={}){
 servico.descartarCodigoEmail();servico.redefinirDeteccaoMfaEmail(opcoes.colunaEmail!==false);
 const segredo=segredoNovo();
 const usuario:any={id:1,escritorio_id:10,nome:'Conta de teste',email:'pessoa@example.invalid',papel:'ADMIN',senha_hash:senhaHash,ativo:1,email_verificado_em:'2026-11-01',
  sessao_versao:4,mfa_segredo:opcoes.totp?cifrar(segredo):null,mfa_pendente:null,mfa_ultimo_contador:null,mfa_email:opcoes.email?1:0,falhas_login:0,bloqueada:0};
 const auditoria:unknown[][]=[],caixa:{destino:string;texto:string}[]=[];
 servico.definirRemetenteCodigoEmail(async(destino,_assunto,texto)=>{caixa.push({destino,texto});});
 const executarSql=async(sql:string,params:any[]=[])=>{
  if(sql.startsWith('SELECT COUNT(*) AS total FROM auditoria')){
   const total=sql.includes("acao='FALHA_LOGIN_MFA'")?auditoria.filter(a=>a[2]==='FALHA_LOGIN_MFA').length:0;
   return [[{total}],[]];
  }
  if(sql.startsWith('SELECT')&&sql.includes('FROM assinaturas'))return [[{status:'ATIVA',data_fim:null}],[]];
  if(sql.startsWith('SELECT nome FROM escritorios'))return [[{nome:'Escritório Teste'}],[]];
  if(sql.startsWith('SELECT')&&sql.includes('FROM usuarios')){
   if(sql.includes('WHERE email=')&&params[0]!==usuario.email)return [[],[]];
   if(sql.includes('codigosRestantes'))return [[{ativo:usuario.mfa_segredo?1:0,codigosRestantes:0}],[]];
   return [[{...usuario,...(sql.includes('0 AS mfa_email')?{mfa_email:0}:{})}],[]];
  }
  if(sql.startsWith('INSERT INTO auditoria')){auditoria.push(params);return [{affectedRows:1},[]];}
  if(sql.startsWith('UPDATE mfa_codigos_recuperacao'))return [{affectedRows:0},[]];
  if(sql.startsWith('UPDATE usuarios SET mfa_ultimo_contador=')){
   if(usuario.mfa_ultimo_contador!==null&&usuario.mfa_ultimo_contador>=params[0])return [{affectedRows:0},[]];
   usuario.mfa_ultimo_contador=params[0];return [{affectedRows:1},[]];
  }
  if(sql.startsWith('UPDATE usuarios SET mfa_email=?,sessao_versao=?')){usuario.mfa_email=params[0];usuario.sessao_versao=params[1];return [{affectedRows:1},[]];}
  if(sql.startsWith('UPDATE usuarios SET falhas_login=0')){usuario.falhas_login=0;usuario.bloqueada=0;usuario.sessao_versao=params[0];return [{affectedRows:1},[]];}
  if(sql.startsWith('UPDATE usuarios SET falhas_login=LEAST')){usuario.falhas_login++;return [{affectedRows:1},[]];}
  if(sql.startsWith('UPDATE usuarios SET bloqueado_ate=')){usuario.bloqueada=1;return [{affectedRows:1},[]];}
  throw new Error('SQL não previsto no teste: '+sql);
 };
 const poolExecute=mock.method(pool,'execute',executarSql as any);
 const poolConnection=mock.method(pool,'getConnection',(async()=>({beginTransaction:async()=>{},execute:executarSql,commit:async()=>{},rollback:async()=>{},release:()=>{}})) as any);
 const app=express();app.use(express.json());app.use('/auth',auth);app.use('/usuarios',usuarios);
 app.use((erro:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>res.status(erro.name==='ZodError'?400:500).json({erro:erro.message}));
 const servidor=app.listen(0,'127.0.0.1');await once(servidor,'listening');
 const endereco=servidor.address();if(!endereco||typeof endereco==='string')throw new Error('Porta de teste inválida');
 const cookie=()=>`lex_sessao=${sign({id:usuario.id,escritorioId:usuario.escritorio_id,nome:usuario.nome,email:usuario.email,papel:usuario.papel},usuario.sessao_versao)}`;
 const requisitar=async(rota:string,body?:unknown,sessaoCookie?:string)=>fetch(`http://127.0.0.1:${endereco.port}`+rota,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(sessaoCookie?{Cookie:sessaoCookie}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 const ultimoCodigo=()=>/\b(\d{6})\b/.exec(caixa.at(-1)!.texto)![1];
 try{await executar({usuario,segredo,auditoria,caixa,cookie,requisitar,ultimoCodigo});}
 finally{
  await new Promise<void>((resolve,reject)=>servidor.close(err=>err?reject(err):resolve()));
  poolExecute.mock.restore();poolConnection.mock.restore();servico.definirRemetenteCodigoEmail();servico.descartarCodigoEmail();
 }
}

test('login com código por e-mail: senha envia o código, código errado falha, certo entra e não serve de novo',async()=>ambiente(async({usuario,auditoria,caixa,requisitar,ultimoCodigo}:any)=>{
 const pedido=await requisitar('/auth/login',{email:usuario.email,senha});
 assert.equal(pedido.status,401);const dados=await pedido.json();
 assert.equal(dados.codigo,'CODIGO_NECESSARIO');assert.equal(dados.porEmail,true);
 assert.match(dados.erro,/p\*+@example\.invalid/);assert.ok(!dados.erro.includes(usuario.email),'o endereço aparece mascarado');
 assert.equal(caixa.length,1);assert.equal(caixa[0].destino,usuario.email);
 const codigo=ultimoCodigo(),errado=codigo==='000000'?'111111':'000000';
 const falha=await requisitar('/auth/login',{email:usuario.email,senha,codigoMfa:errado});
 assert.equal(falha.status,401);assert.equal((await falha.json()).codigo,'CODIGO_INVALIDO');
 assert.ok(auditoria.some((a:unknown[])=>a[2]==='FALHA_LOGIN_MFA'));
 const ok=await requisitar('/auth/login',{email:usuario.email,senha,codigoMfa:codigo});
 assert.equal(ok.status,200);assert.ok(ok.headers.get('set-cookie')?.startsWith('lex_sessao='));
 assert.equal((await requisitar('/auth/login',{email:usuario.email,senha,codigoMfa:codigo})).status,401,'código já usado');
 assert.ok(!JSON.stringify(auditoria).includes(codigo),'o código não vai para a auditoria');
},{email:true}));

test('senha errada nunca dispara e-mail de código',async()=>ambiente(async({usuario,caixa,requisitar}:any)=>{
 assert.equal((await requisitar('/auth/login',{email:usuario.email,senha:'senha-errada'})).status,401);
 assert.equal(caixa.length,0);
},{email:true}));

test('com autenticador e e-mail ativos, qualquer um dos dois códigos libera a entrada',async()=>ambiente(async({usuario,segredo,caixa,requisitar,ultimoCodigo}:any)=>{
 assert.equal((await requisitar('/auth/login',{email:usuario.email,senha,codigoMfa:totp(segredo)})).status,200);
 assert.equal(caixa.length,0,'quem digitou o código do aplicativo não recebe e-mail');
 const pedido=await requisitar('/auth/login',{email:usuario.email,senha});
 assert.equal(pedido.status,401);assert.match((await pedido.json()).erro,/aplicativo autenticador/);
 assert.equal((await requisitar('/auth/login',{email:usuario.email,senha,codigoMfa:ultimoCodigo()})).status,200);
},{totp:true,email:true}));

test('dez códigos errados em 15 minutos suspendem a verificação da conta sem mandar novos e-mails',async()=>ambiente(async({usuario,auditoria,caixa,requisitar}:any)=>{
 for(let i=0;i<9;i++)auditoria.push([10,1,'FALHA_LOGIN_MFA']);
 assert.equal((await requisitar('/auth/login',{email:usuario.email,senha,codigoMfa:'123456'})).status,401);
 assert.equal(usuario.bloqueada,1);
 const bloqueado=await requisitar('/auth/login',{email:usuario.email,senha});
 assert.equal(bloqueado.status,401);assert.equal((await bloqueado.json()).erro,'E-mail ou senha inválidos');
 assert.equal(caixa.length,0,'conta suspensa não recebe código');
},{email:true}));

test('ativar exige senha e um código recebido; encerra outras sessões e mantém a atual',async()=>ambiente(async({usuario,auditoria,caixa,cookie,requisitar,ultimoCodigo}:any)=>{
 const antigo=cookie();
 const status=await (await requisitar('/auth/mfa/status',undefined,antigo)).json();
 assert.deepEqual(status.email,{ativo:false,suportado:true,disponivel:true,destino:'p*****@example.invalid'});assert.equal(status.protegido,false);
 assert.equal((await requisitar('/auth/mfa/email/enviar',{senha:'errada'},antigo)).status,403);assert.equal(caixa.length,0);
 assert.equal((await requisitar('/auth/mfa/email/enviar',{senha},antigo)).status,200);assert.equal(caixa.length,1);
 const codigo=ultimoCodigo();
 assert.equal((await requisitar('/auth/mfa/email/ativar',{senha,codigo:codigo==='000000'?'111111':'000000'},antigo)).status,400);
 assert.equal(usuario.mfa_email,0);
 const ativado=await requisitar('/auth/mfa/email/ativar',{senha,codigo},antigo);
 assert.equal(ativado.status,200);assert.equal(usuario.mfa_email,1);assert.equal(usuario.sessao_versao,5);
 assert.ok(auditoria.some((a:unknown[])=>a[2]==='ATIVAR_MFA_EMAIL'));
 assert.equal((await requisitar('/auth/me',undefined,antigo)).status,401,'sessões anteriores encerradas');
 const atual=ativado.headers.get('set-cookie')!.split(';')[0];
 assert.equal((await requisitar('/auth/me',undefined,atual)).status,200,'a sessão de quem ativou continua');
 assert.equal((await (await requisitar('/auth/mfa/status',undefined,atual)).json()).protegido,true);
}));

test('desativar aceita o código do autenticador ou um código do e-mail, sempre com a senha',async()=>ambiente(async({usuario,segredo,cookie,requisitar,ultimoCodigo}:any)=>{
 assert.equal((await requisitar('/auth/mfa/email/desativar',{senha:'errada',codigo:totp(segredo)},cookie())).status,403);
 const r=await requisitar('/auth/mfa/email/desativar',{senha,codigo:totp(segredo)},cookie());
 assert.equal(r.status,200);assert.equal(usuario.mfa_email,0);
 usuario.mfa_email=1;usuario.mfa_segredo=null;
 assert.equal((await requisitar('/auth/mfa/email/enviar',{senha},cookie())).status,200);
 assert.equal((await requisitar('/auth/mfa/email/desativar',{senha,codigo:ultimoCodigo()},cookie())).status,200);
 assert.equal(usuario.mfa_email,0);
},{totp:true,email:true}));

test('sem a migração aplicada, o login segue normal e a ativação avisa o que falta',async()=>ambiente(async({usuario,caixa,cookie,requisitar}:any)=>{
 assert.equal((await requisitar('/auth/login',{email:usuario.email,senha})).status,200);
 assert.equal(caixa.length,0);
 const r=await requisitar('/auth/mfa/email/enviar',{senha},cookie());
 assert.equal(r.status,409);assert.match((await r.json()).erro,/migracao_mfa_email_2026_11_17\.sql/);
},{email:true,colunaEmail:false}));
