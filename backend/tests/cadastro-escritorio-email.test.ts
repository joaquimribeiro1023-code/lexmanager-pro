import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import nodemailer from 'nodemailer';
import {once} from 'node:events';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

process.env.NODE_ENV='test';
process.env.JWT_SECRET='cadastro-escritorio-fixture-'.repeat(3);
process.env.DOTENV_CONFIG_PATH ||= join(tmpdir(),'lexmanager-email-fixture-inexistente.env');
for(const nome of ['SMTP_HOST','SMTP_USER','SMTP_PASSWORD','SMTP_PASSWORD_FILE','EMAIL_FROM','RESEND_API_KEY','RESEND_API_KEY_FILE'])delete process.env[nome];
const {pool}=await import('../src/config/database.js');
const {default:auth}=await import('../src/routes/auth.js');

interface Usuario{[campo:string]:any;id:number;escritorio_id:number;email:string;senha_hash:string}
interface Token{ id:number;usuario_id:number;token_hash:string;usado:boolean;criado_em:number;tabela:string;horas:number }
interface Opcoes{existente?:'pendente'|'confirmado'|'convite'|'cliente';semEmail?:boolean;autoDev?:boolean;remoto?:boolean;falhaEmail?:boolean;quotaCheia?:boolean;semConfirmacao?:boolean}
let proximaOrigem=1;

async function ambiente(executar:(ctx:any)=>Promise<void>,opcoes:Opcoes={}){
 const valores={NODE_ENV:'development',DEV_AUTO_VERIFY_EMAIL:opcoes.autoDev===false?'false':'true',APP_PUBLIC_URL:'https://lexmanager.example.invalid',
  EMAIL_FROM:opcoes.semEmail?'':'Fixture <origem@example.invalid>',SMTP_HOST:opcoes.semEmail?'':'smtp.fixture.invalid',SMTP_PORT:'465',
  SMTP_USER:opcoes.semEmail?'':'origem@example.invalid',SMTP_PASSWORD:opcoes.semEmail?'':'fixture-smtp-sem-rede',RESEND_API_KEY:'',CADASTRO_ESCRITORIO_SEM_EMAIL:opcoes.semConfirmacao?'true':'false'};
 const anteriores=Object.fromEntries(Object.keys(valores).map(chave=>[chave,process.env[chave]]));Object.assign(process.env,valores);
 const entrada={nome:'Nome enviado novamente',nomeEscritorio:'Escritório solicitado',email:'destinatario@example.invalid',senha:'senha-nova-escolhida-2026',aceiteTermos:true};
 const usuarios:Usuario[]=opcoes.existente?[{id:1,escritorio_id:7,nome:'Nome original',email:entrada.email,senha_hash:'hash-original-preservado',
  papel:opcoes.existente==='cliente'?'CLIENTE':opcoes.existente==='convite'?'ADVOGADO':'ADMIN',ativo:opcoes.existente==='cliente'?0:1,
  email_verificado_em:opcoes.existente==='confirmado'?'2026-11-01':null}]:[];
 const tokens:Token[]=opcoes.existente?[{id:1,usuario_id:1,token_hash:'hash-fixture-anterior',usado:false,criado_em:Date.now()-10*60_000,
  tabela:opcoes.existente==='convite'?'recuperacoes_senha':'verificacoes_email',horas:opcoes.existente==='convite'?48:24}]:[];
 if(opcoes.quotaCheia)for(let i=1;i<5;i++)tokens.push({...tokens[0],id:i+1,usado:true});
 const escritorios=opcoes.existente?[7]:[],assinaturas:number[]=[],auditoria:unknown[][]=[];
 const mensagens:any[]=[],configuracoes:any[]=[],logs:any[][]=[];
 let consultas=0,conexoes=0,fila=Promise.resolve();
 const sql=async(texto:string,params:any[]=[])=>{
  consultas++;
  if(texto.startsWith('SELECT id FROM usuarios WHERE email='))return [usuarios.filter(u=>u.email===params[0]).map(u=>({id:u.id})),[]];
  if(texto.startsWith('SELECT id,nome,escritorio_id,email_verificado_em,ativo,'))return [usuarios.filter(u=>u.email===params[0]).map(u=>({...u,
   convite_equipe:opcoes.existente==='convite'?1:0,pendente_cliente:opcoes.existente==='cliente'?1:0})),[]];
  if(texto.startsWith('SELECT id FROM planos'))return [[{id:3}],[]];
  if(texto.startsWith('SELECT nome FROM escritorios'))return [[{nome:'Escritório original'}],[]];
  if(texto.startsWith('INSERT INTO escritorios')){escritorios.push(7);return [{insertId:7,affectedRows:1},[]];}
  if(texto.startsWith('INSERT INTO assinaturas')){assinaturas.push(params[0]);return [{affectedRows:1},[]];}
  if(texto.startsWith('INSERT INTO usuarios')){
   usuarios.push({id:1,escritorio_id:params[0],nome:params[1],email:params[2],senha_hash:params[3],papel:'ADMIN',ativo:1,email_verificado_em:params[4]?'2026-11-07':null});
   return [{insertId:1,affectedRows:1},[]];
  }
  if(texto.startsWith('SELECT id,(criado_em>DATE_SUB')){
   const tabela=texto.includes('FROM recuperacoes_senha')?'recuperacoes_senha':'verificacoes_email';
   return [tokens.filter(t=>t.usuario_id===params[0]&&t.tabela===tabela&&t.criado_em>Date.now()-60*60_000).slice(-5)
    .map(t=>({id:t.id,recente:t.criado_em>Date.now()-2*60_000?1:0})),[]];
  }
  if(texto.startsWith('INSERT INTO verificacoes_email')||texto.startsWith('INSERT INTO recuperacoes_senha')){
   tokens.push({id:tokens.length+1,usuario_id:params[0],token_hash:params[1],usado:false,criado_em:Date.now(),
    tabela:texto.includes('INTO recuperacoes_senha')?'recuperacoes_senha':'verificacoes_email',horas:Number(texto.match(/INTERVAL (\d+) HOUR/)?.[1])});
   return [{affectedRows:1},[]];
  }
  if(texto.startsWith('UPDATE verificacoes_email SET usado_em=')||texto.startsWith('UPDATE recuperacoes_senha SET usado_em=')){
   const outros=texto.includes('token_hash<>?');
   for(const token of tokens)if(token.usuario_id===params[0]&&(outros?token.token_hash!==params[1]&&!token.usado:token.token_hash===params[1]))token.usado=true;
   return [{affectedRows:1},[]];
  }
  if(texto.startsWith('INSERT INTO auditoria')){auditoria.push(params);return [{affectedRows:1},[]];}
  throw Error('Consulta inesperada na fixture: '+texto);
 };
 const banco=mock.method(pool,'execute',sql as any);
 const conectar=mock.method(pool,'getConnection',(async()=>{
  conexoes++;let liberar:(()=>void)|undefined,snapshot:any;
  const terminar=()=>{liberar?.();liberar=undefined;};
  return {
   beginTransaction:async()=>{const anterior=fila;fila=new Promise<void>(resolve=>{liberar=resolve;});await anterior;
    snapshot={usuarios:usuarios.map(u=>({...u})),tokens:tokens.map(t=>({...t})),escritorios:[...escritorios],assinaturas:[...assinaturas],auditoria:auditoria.length};},
   execute:sql,commit:async()=>terminar(),rollback:async()=>{if(liberar){usuarios.splice(0,usuarios.length,...snapshot.usuarios);tokens.splice(0,tokens.length,...snapshot.tokens);
    escritorios.splice(0,escritorios.length,...snapshot.escritorios);assinaturas.splice(0,assinaturas.length,...snapshot.assinaturas);auditoria.length=snapshot.auditoria;terminar();}},
   release:()=>{terminar();conexoes--;}
  };
 }) as any);
 const transporte=mock.method(nodemailer,'createTransport',((config:any)=>{
  configuracoes.push(config);return {close(){},async sendMail(mensagem:any){
   mensagens.push({...mensagem,conexoes});
   if(opcoes.falhaEmail)throw Object.assign(Error('SEGREDO_SMTP_FIXTURE #token=privado'),{code:'EAUTH',responseCode:535,command:'AUTH PLAIN SEGREDO_SMTP_FIXTURE'});
   return {accepted:[mensagem.to]};
  }};
 }) as any);
 const registrar=mock.method(console,'error',(...args:any[])=>{logs.push(args);});
 const origem=proximaOrigem++;
 const app=express();app.set('trust proxy','loopback');app.use(express.json());
 if(opcoes.remoto)app.use((req,_res,next)=>{Object.defineProperty(req.socket,'remoteAddress',{configurable:true,value:'198.51.100.'+origem});next();});
 app.use('/auth',auth);
 app.use((erro:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>res.status(erro.name==='ZodError'?400:500).json({erro:'Falha interna da fixture'}));
 const servidor=app.listen(0,'127.0.0.1');await once(servidor,'listening');const endereco=servidor.address();
 if(!endereco||typeof endereco==='string')throw Error('Porta inválida');
 const post=(rota:string,body:unknown)=>fetch(`http://127.0.0.1:${endereco.port}/auth`+rota,{method:'POST',headers:{'Content-Type':'application/json','X-Forwarded-For':'192.0.2.'+origem},body:JSON.stringify(body)});
 try{await executar({entrada,usuarios,tokens,escritorios,assinaturas,auditoria,mensagens,configuracoes,logs,post,consultas:()=>consultas});}
 finally{
  await new Promise<void>((resolve,reject)=>servidor.close(erro=>erro?reject(erro):resolve()));
  banco.mock.restore();conectar.mock.restore();transporte.mock.restore();registrar.mock.restore();
  for(const [chave,valor]of Object.entries(anteriores)){if(valor===undefined)delete process.env[chave];else process.env[chave]=valor;}
 }
}

test('cadastro novo envia confirmação mesmo com ativação automática de teste habilitada',async()=>ambiente(async({post,entrada,mensagens,usuarios,tokens,configuracoes}:any)=>{
 const r=await post('/cadastro',entrada);assert.equal(r.status,201);const corpo=await r.json();
 assert.deepEqual(Object.keys(corpo),['mensagem','confirmarPorCodigo']);assert.equal(mensagens.length,1);assert.equal(mensagens[0].to,entrada.email);
 assert.match(mensagens[0].text,/\n\n\d{6}\n\n/);assert.ok(!/https?:\/\//.test(mensagens[0].text),'o e-mail do dono traz código, não link');assert.equal(usuarios[0].email_verificado_em,null);
 assert.equal(tokens.length,1);assert.equal(tokens[0].token_hash.length,64);assert.ok(!mensagens[0].text.includes(tokens[0].token_hash));
 assert.equal(configuracoes[0].secure,true);
}));

test('falha SMTP no cadastro retorna 502 sem deixar conta parcial nem expor resposta do provedor',async()=>ambiente(async({post,entrada,usuarios,tokens,escritorios,assinaturas,auditoria,logs}:any)=>{
 const r=await post('/cadastro',entrada);assert.equal(r.status,502);const corpo=await r.json();assert.equal(corpo.codigo,'EMAIL_AUTH');
 assert.match(corpo.erro,/cadastro não foi concluído/i);assert.equal(r.headers.get('set-cookie'),null);
 assert.equal(usuarios.length,0);assert.equal(tokens.length,0);assert.equal(escritorios.length,0);assert.equal(assinaturas.length,0);assert.equal(auditoria.length,0);
 assert.ok(!JSON.stringify([corpo,logs]).includes('SEGREDO_SMTP_FIXTURE'));assert.ok(!JSON.stringify([corpo,logs]).includes('#token=privado'));
 assert.deepEqual(logs[0][1],{codigo:'EAUTH',resposta:535,etapa:'AUTH'});
},{falhaEmail:true}));

test('cadastro repetido pendente reenvia automaticamente sem alterar conta e compartilha cooldown com reenvio',async()=>ambiente(async({post,entrada,usuarios,tokens,mensagens,auditoria}:any)=>{
 const original={...usuarios[0]};const r=await post('/cadastro',entrada);assert.equal(r.status,201);const resposta=await r.json();
 assert.deepEqual(Object.keys(resposta),['mensagem','confirmarPorCodigo']);assert.equal(mensagens.length,1);assert.equal(mensagens[0].conexoes,0);
 assert.match(mensagens[0].text,/\n\n\d{6}\n\n/);
 assert.equal(tokens.length,2);assert.equal(tokens[0].usado,true,'o código novo entregue substitui o anterior');assert.equal(tokens[1].usado,false);assert.deepEqual(usuarios[0],original);assert.equal(auditoria.length,0);
 assert.deepEqual(await (await post('/cadastro',entrada)).json(),resposta);assert.equal(mensagens.length,1);assert.equal(tokens.length,2);
 assert.equal((await post('/reenviar-confirmacao',{email:entrada.email})).status,200);assert.equal(mensagens.length,1);
},{existente:'pendente'}));

test('cadastro repetido de conta confirmada preserva resposta genérica sem enviar mensagem',async()=>ambiente(async({post,entrada,usuarios,tokens,mensagens}:any)=>{
 const original={...usuarios[0]};const r=await post('/cadastro',entrada);assert.equal(r.status,201);assert.deepEqual(Object.keys(await r.json()),['mensagem','confirmarPorCodigo']);
 assert.equal(mensagens.length,0);assert.equal(tokens.length,1);assert.deepEqual(usuarios[0],original);
},{existente:'confirmado'}));

test('cadastro repetido respeita quota por conta contando reservas usadas',async()=>ambiente(async({post,entrada,tokens,mensagens}:any)=>{
 assert.equal((await post('/cadastro',entrada)).status,201);assert.equal(tokens.length,5);assert.equal(mensagens.length,0);assert.equal(tokens[0].usado,false);
},{existente:'pendente',quotaCheia:true}));

test('cadastro e reenvio remotos sem provedor retornam 503 antes de acessar o banco',async()=>ambiente(async({post,entrada,consultas,mensagens}:any)=>{
 assert.equal((await post('/cadastro',entrada)).status,503);assert.equal((await post('/reenviar-confirmacao',{email:entrada.email})).status,503);
 assert.equal(consultas(),0);assert.equal(mensagens.length,0);
},{semEmail:true,remoto:true}));

test('fixture local sem provedor oferece código de desenvolvimento sem prometer envio de e-mail',async()=>ambiente(async({post,entrada,usuarios,mensagens}:any)=>{
 const r=await post('/cadastro',entrada);assert.equal(r.status,201);const corpo=await r.json();
 assert.match(corpo.mensagem,/envio de e-mail não está configurado/i);assert.match(corpo.codigoDev,/^\d{6}$/);assert.equal(corpo.linkDev,undefined);
 assert.equal(usuarios[0].email_verificado_em,null);assert.equal(mensagens.length,0);
},{semEmail:true,autoDev:false}));

test('ativação automática permanece restrita à fixture local sem provedor',async()=>ambiente(async({post,entrada,usuarios,tokens,mensagens}:any)=>{
 const r=await post('/cadastro',entrada);assert.equal(r.status,201);assert.equal((await r.json()).emailVerificadoEmTeste,true);
 assert.ok(usuarios[0].email_verificado_em);assert.equal(tokens.length,0);assert.equal(mensagens.length,0);
},{semEmail:true}));

for(const existente of ['convite','cliente'] as const)test(`reenvio acionado pelo cadastro preserva fluxo de ${existente}`,async()=>ambiente(async({post,entrada,usuarios,tokens,mensagens}:any)=>{
 const original={...usuarios[0]};assert.equal((await post('/cadastro',entrada)).status,201);assert.equal(mensagens.length,1);assert.deepEqual(usuarios[0],original);
 assert.equal(tokens[1].tabela,existente==='convite'?'recuperacoes_senha':'verificacoes_email');assert.equal(tokens[1].horas,existente==='convite'?48:24);
 assert.match(mensagens[0].text,existente==='convite'?/convite=1/:/aguardando|analisar e aprovar/i);assert.equal(tokens[0].usado,false);
},{existente}));

test('CADASTRO_ESCRITORIO_SEM_EMAIL cria o escritório confirmado sem e-mail, mesmo pela rede e com SMTP quebrado',async()=>ambiente(async({post,entrada,usuarios,tokens,mensagens}:any)=>{
 const r=await post('/cadastro',entrada);assert.equal(r.status,201);const corpo=await r.json();
 assert.equal(corpo.emailVerificadoEmTeste,true);assert.match(corpo.mensagem,/Escritório criado e liberado/);assert.equal(corpo.linkDev,undefined);
 assert.ok(usuarios[0].email_verificado_em);assert.equal(tokens.length,0);assert.equal(mensagens.length,0);
},{semConfirmacao:true,remoto:true,falhaEmail:true,autoDev:false}));

test('CADASTRO_ESCRITORIO_SEM_EMAIL não altera nem revela conta existente',async()=>ambiente(async({post,entrada,usuarios,mensagens}:any)=>{
 const original={...usuarios[0]};const r=await post('/cadastro',entrada);assert.equal(r.status,201);
 assert.deepEqual(usuarios[0],original);assert.equal(mensagens.length,0);
},{semConfirmacao:true,remoto:true,existente:'pendente',autoDev:false}));
