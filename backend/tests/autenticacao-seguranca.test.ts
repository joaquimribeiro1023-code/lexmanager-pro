import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {once} from 'node:events';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

process.env.NODE_ENV='test';
process.env.JWT_SECRET='autenticacao-fixture-segredo-'.repeat(3);
process.env.MFA_ENCRYPTION_KEY='a'.repeat(64);
process.env.DOTENV_CONFIG_PATH ||= join(tmpdir(),'lexmanager-auth-fixture-inexistente.env');
for(const nome of ['SMTP_HOST','SMTP_USER','SMTP_PASSWORD','EMAIL_FROM','RESEND_API_KEY'])delete process.env[nome];
const {pool}=await import('../src/config/database.js');
const {sign}=await import('../src/middleware/security.js');
const {hashToken}=await import('../src/services/email.js');
const {cifrar,totp}=await import('../src/services/mfa.js');
const {default:auth}=await import('../src/routes/auth.js');
const senha='senha-ficticia-de-teste';
const senhaHash=await bcrypt.hash(senha,4);

async function ambiente(executar:(ctx:any)=>Promise<void>,opcoes:{pendente?:boolean;falhaBanco?:boolean;comMfa?:boolean}={}){
 const segredoMfa='JBSWY3DPEHPK3PXP';
 const conta={id:9,escritorio_id:8,nome:'Pessoa Fictícia',email:'pessoa@example.invalid',papel:'ADMIN',ativo:1,
  email_verificado_em:opcoes.pendente?null:'2026-11-01',sessao_versao:2,senha_hash:senhaHash,mfa_segredo:opcoes.comMfa?cifrar(segredoMfa):null,mfa_ultimo_contador:null,falhas_login:0,bloqueada:0};
 const antigo='a'.repeat(64);
 const tokens=[{id:1,usuario_id:conta.id,token_hash:hashToken(antigo),usado:false,criado_em:Date.now()-10*60_000,tabela:opcoes.pendente?'verificacoes_email':'recuperacoes_senha'}];
 const auditoria:any[][]=[];let conexoes=0,fila=Promise.resolve(),consultas=0;
 const sql=async(texto:string,params:any[]=[])=>{
  consultas++;if(opcoes.falhaBanco)throw Error('Banco indisponível na fixture');
  if(texto.startsWith('SELECT')&&texto.includes('FROM usuarios')){
   if(texto.includes('WHERE email=')&&params[0]!==conta.email)return [[],[]];
   return [[{...conta,convite_equipe:0,pendente_cliente:0}],[]];
  }
  if(texto.startsWith('SELECT id,(criado_em>DATE_SUB')){
   const familia=texto.includes('FROM recuperacoes_senha')?'recuperacoes_senha':'verificacoes_email';
   const registros=tokens.filter(t=>t.usuario_id===params[0]&&t.tabela===familia&&t.criado_em>Date.now()-60*60_000);
   return [registros.slice(-5).map(t=>({id:t.id,recente:t.criado_em>Date.now()-2*60_000?1:0})),[]];
  }
  if(texto.startsWith('SELECT COUNT(*) AS total FROM auditoria')){
   const registros=auditoria.filter(a=>a[0]===params[0]&&a[1]===params[1]&&String(a[2]).startsWith('FALHA_LOGIN_'));
   const total=texto.includes("acao='FALHA_LOGIN_MFA'")?registros.filter(a=>a[2]==='FALHA_LOGIN_MFA').length
    :registros.filter(a=>JSON.parse(String(a[5])).origem===params[2]).length;
   return [[{total}],[]];
  }
  if(texto.startsWith('INSERT INTO recuperacoes_senha')||texto.startsWith('INSERT INTO verificacoes_email')){
   tokens.push({id:tokens.length+1,usuario_id:params[0],token_hash:params[1],usado:false,criado_em:Date.now(),tabela:texto.includes('recuperacoes_senha')?'recuperacoes_senha':'verificacoes_email'});
   return [{affectedRows:1},[]];
  }
  if(texto.startsWith('UPDATE recuperacoes_senha SET usado_em=')||texto.startsWith('UPDATE verificacoes_email SET usado_em=')){
   for(const t of tokens)if(t.usuario_id===params[0]&&(!texto.includes('token_hash=?')||t.token_hash===params[1]))t.usado=true;
   return [{affectedRows:1},[]];
  }
  if(texto.startsWith('UPDATE usuarios SET sessao_versao=sessao_versao+1')){
   if(params[0]!==conta.id||params[1]!==conta.sessao_versao)return [{affectedRows:0},[]];
   conta.sessao_versao++;return [{affectedRows:1},[]];
  }
  if(texto.startsWith('UPDATE usuarios SET falhas_login=LEAST')){conta.falhas_login++;return [{affectedRows:1},[]];}
  if(texto.startsWith('UPDATE usuarios SET bloqueado_ate=')){conta.bloqueada=1;return [{affectedRows:1},[]];}
  if(texto.startsWith('UPDATE usuarios SET falhas_login=0')){conta.falhas_login=0;conta.bloqueada=0;conta.sessao_versao=params[0];return [{affectedRows:1},[]];}
  if(texto.startsWith('INSERT INTO auditoria')){auditoria.push(params);return [{affectedRows:1},[]];}
  if(texto.startsWith('SELECT status,data_fim FROM assinaturas'))return [[{status:'ATIVA',data_fim:null}],[]];
  if(texto.startsWith('SELECT nome FROM escritorios'))return [[{nome:'Escritório Fictício'}],[]];
  throw Error('SQL inesperado na fixture: '+texto);
 };
 const executarPool=mock.method(pool,'execute',sql as any);
 const conectar=mock.method(pool,'getConnection',(async()=>{
  conexoes++;let liberar:(()=>void)|null=null,snapshot:any;
  const terminar=()=>{liberar?.();liberar=null;};
  return {
   beginTransaction:async()=>{const anterior=fila;fila=new Promise<void>(resolve=>{liberar=resolve;});await anterior;snapshot={conta:{...conta},tokens:tokens.map(t=>({...t})),auditoria:auditoria.length};},
   execute:sql,commit:async()=>terminar(),
   rollback:async()=>{if(liberar){Object.assign(conta,snapshot.conta);tokens.splice(0,tokens.length,...snapshot.tokens);auditoria.length=snapshot.auditoria;terminar();}},
   release:()=>{terminar();conexoes--;}
  };
 }) as any);
 const app=express();app.set('trust proxy','loopback');app.use(express.json());app.use('/api/v1/auth',auth);
 app.use((erro:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>res.status(erro.name==='ZodError'?400:500).json({erro:'Falha da fixture'}));
 const servidor=app.listen(0,'127.0.0.1');await once(servidor,'listening');const endereco=servidor.address();
 if(!endereco||typeof endereco==='string')throw Error('Porta inválida');
 const cookie=()=>`lex_sessao=${sign({id:conta.id,escritorioId:conta.escritorio_id,nome:conta.nome,email:conta.email,papel:'ADMIN'},conta.sessao_versao)}`;
 const requisitar=(rota:string,body?:unknown,sessaoCookie?:string,origem='192.0.2.100')=>fetch(`http://127.0.0.1:${endereco.port}/api/v1/auth`+rota,
  {method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-Forwarded-For':origem,...(sessaoCookie?{Cookie:sessaoCookie}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 try{await executar({conta,tokens,auditoria,antigo,cookie,requisitar,segredoMfa,conexoes:()=>conexoes,consultas:()=>consultas});}
 finally{await new Promise<void>((resolve,reject)=>servidor.close(erro=>erro?reject(erro):resolve()));executarPool.mock.restore();conectar.mock.restore();}
}

test('logout revoga JWT copiado e cookie revogado não encerra login posterior',async()=>ambiente(async({cookie,requisitar,conta}:any)=>{
 const copiado=cookie();
 const resposta=await requisitar('/logout',{},copiado);assert.equal(resposta.status,200);
 assert.match(resposta.headers.get('set-cookie')||'',/lex_sessao=;/);
 assert.equal((await requisitar('/me',undefined,copiado)).status,401);
 const novo=cookie(),versao=conta.sessao_versao;
 assert.equal((await requisitar('/logout',{},copiado)).status,200);assert.equal(conta.sessao_versao,versao);
 assert.equal((await requisitar('/me',undefined,novo)).status,200);
}));

test('logout ausente ou expirado é idempotente e não acessa o banco',async()=>ambiente(async({requisitar,consultas}:any)=>{
 assert.equal((await requisitar('/logout',{})).status,200);
 const expirado=jwt.sign({sub:'9',v:2},process.env.JWT_SECRET!,{expiresIn:-1,issuer:'lexmanager',audience:'lexmanager-web'});
 assert.equal((await requisitar('/logout',{},'lex_sessao='+expirado)).status,200);
 assert.equal(consultas(),0);
}));

test('logout não anuncia revogação nem apaga cookie quando banco falha',async()=>ambiente(async({requisitar,cookie}:any)=>{
 const r=await requisitar('/logout',{},cookie());assert.equal(r.status,500);assert.equal(r.headers.get('set-cookie'),null);
},{falhaBanco:true}));

test('recuperação concorrente de origens diferentes limita envio sem invalidar link anterior',async()=>ambiente(async({tokens,requisitar}:any)=>{
 const respostas=await Promise.all(['192.0.2.10','192.0.2.11'].map(ip=>requisitar('/esqueci-senha',{email:'pessoa@example.invalid'},undefined,ip)));
 assert.ok(respostas.every(r=>r.status===200));assert.equal(tokens.length,2);assert.equal(tokens[0].usado,false);
 assert.deepEqual(await respostas[0].json(),await respostas[1].json());
}));

test('limite por conta considera tokens usados e pedidos de instâncias/origens diferentes',async()=>ambiente(async({tokens,requisitar}:any)=>{
 for(let i=1;i<5;i++)tokens.push({...tokens[0],id:i+1,usado:true,criado_em:Date.now()-5*60_000});
 assert.equal((await requisitar('/esqueci-senha',{email:'pessoa@example.invalid'})).status,200);
 assert.equal(tokens.length,5);assert.equal(tokens[0].usado,false);
}));

for(const pendente of [false,true])test(`falha de entrega ${pendente?'da confirmação':'da recuperação'} preserva link anterior e ocorre sem lock`,async()=>ambiente(async({requisitar,tokens,conexoes}:any)=>{
 process.env.RESEND_API_KEY='fixture-sem-rede';process.env.EMAIL_FROM='fixture@example.invalid';
 const fetchReal=globalThis.fetch;let entregas=0;
 const transporte=mock.method(globalThis,'fetch',async(input:any,init:any)=>{
  if(String(input)==='https://api.resend.com/emails'){entregas++;assert.equal(conexoes(),0);return new Response('',{status:503});}
  return fetchReal(input,init);
 });
 try{
  const r=await requisitar(pendente?'/reenviar-confirmacao':'/esqueci-senha',{email:'pessoa@example.invalid'});
  assert.equal(r.status,200);assert.equal(entregas,1);assert.equal(tokens[0].usado,false);assert.equal(tokens[1].usado,true);
 }finally{transporte.mock.restore();delete process.env.RESEND_API_KEY;delete process.env.EMAIL_FROM;}
},{pendente}));

test('dez senhas erradas de terceiros não bloqueiam o titular em outra origem',async()=>ambiente(async({requisitar,conta,auditoria}:any)=>{
 for(let i=1;i<=10;i++)assert.equal((await requisitar('/login',{email:conta.email,senha:'senha-errada'},undefined,`192.0.2.${i}`)).status,401);
 assert.equal(conta.bloqueada,0);
 assert.equal((await requisitar('/login',{email:conta.email,senha},undefined,'192.0.2.200')).status,200);
 const registros=auditoria.filter((a:any[])=>a[2]==='FALHA_LOGIN_SENHA');assert.equal(registros.length,10);
 assert.ok(registros.every((a:any[])=>/^[a-f0-9]{64}$/.test(JSON.parse(a[5]).origem)));
 assert.ok(!JSON.stringify(registros).includes('192.0.2.'));assert.ok(!JSON.stringify(registros).includes(conta.email));
}));

test('origem com cinco falhas não segue tentando a mesma conta, mas outra origem pode entrar',async()=>ambiente(async({requisitar,conta,auditoria}:any)=>{
 for(let i=0;i<5;i++)assert.equal((await requisitar('/login',{email:conta.email,senha:'senha-errada'},undefined,'198.51.100.10')).status,401);
 assert.equal((await requisitar('/login',{email:conta.email,senha},undefined,'198.51.100.10')).status,401);
 assert.equal(auditoria.filter((a:any[])=>a[2]==='FALHA_LOGIN_SENHA').length,5);
 assert.equal((await requisitar('/login',{email:conta.email,senha},undefined,'198.51.100.11')).status,200);
}));

test('senha comprovada com dez códigos MFA errados preserva bloqueio global do segundo fator',async()=>ambiente(async({requisitar,conta,segredoMfa}:any)=>{
 const valido=totp(segredoMfa),errado=String((Number(valido)+12345)%1_000_000).padStart(6,'0');
 for(let i=1;i<=10;i++)assert.equal((await requisitar('/login',{email:conta.email,senha,codigoMfa:errado},undefined,`203.0.113.${i}`)).status,401);
 assert.equal(conta.bloqueada,1);
 assert.equal((await requisitar('/login',{email:conta.email,senha,codigoMfa:valido},undefined,'203.0.113.200')).status,401);
},{comMfa:true}));
