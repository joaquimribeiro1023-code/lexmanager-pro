import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import tls from 'node:tls';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomBytes,createHash} from 'node:crypto';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import {backendDir,conexaoBanco} from '../scripts/lib/ambiente.mjs';
import {aplicarMigracoes} from '../scripts/migrar.mjs';
import {separarSql,sqlParaBanco} from '../scripts/lib/sql.mjs';
import {hostContaTeste} from './helpers/mysql-fixture.mjs';
import {certificadoLocal} from './helpers/tls-fixture.mjs';

// Este servidor somente recebe mensagens em memória no loopback. Não realiza
// entrega externa, não registra comandos e permite controlar a etapa recusada.
async function smtpDescartavel(){
 const identidade=certificadoLocal(),contexto=tls.createSecureContext(identidade);
 const sockets=new Set();
 let modo='AUTH',autenticacoesRecusadas=0,remetentesRecusados=0,mensagens=0;
 const marcador='DETALHE_SMTP_PRIVADO_FIXTURE';
 const server=net.createServer(socket=>{
  sockets.add(socket);
  socket.setTimeout(5000,()=>socket.destroy());
  socket.once('close',()=>sockets.delete(socket));socket.on('error',()=>{});
  let canal=socket,buffer='',aguardandoAuth=false,autenticado=false,emDados=false;
  const responder=text=>{if(!canal.destroyed)canal.write(text+'\r\n');};
  const autenticar=()=>{
   aguardandoAuth=false;
   if(modo==='AUTH'){autenticacoesRecusadas++;responder('535 5.7.8 '+marcador);}
   else{autenticado=true;responder('235 2.7.0 Authentication accepted');}
  };
  const linha=text=>{
   if(emDados){if(text==='.') {emDados=false;mensagens++;responder('250 2.0.0 Message accepted');}return;}
   if(aguardandoAuth){autenticar();return;}
   const [comando,mecanismo,inicial]=text.split(' ');
   switch(comando.toUpperCase()){
    case 'EHLO':case 'HELO':responder(['250-fixture.invalid',...(!canal.encrypted?['250-STARTTLS']:[]),'250-AUTH PLAIN','250 SIZE 1048576'].join('\r\n'));return;
    case 'STARTTLS':
     if(canal.encrypted){responder('502 Already encrypted');return;}
     responder('220 Ready for TLS');canal.removeListener('data',receber);buffer='';
     canal=new tls.TLSSocket(socket,{isServer:true,secureContext:contexto});
     sockets.add(canal);const seguro=canal;seguro.once('close',()=>sockets.delete(seguro));seguro.on('error',()=>{});
     seguro.on('data',receber);return;
    case 'AUTH':
     if(!canal.encrypted){responder('530 TLS required');return;}
     if(mecanismo?.toUpperCase()!=='PLAIN'){responder('504 5.5.4 Unsupported method');return;}
     if(inicial)autenticar();else{aguardandoAuth=true;responder('334 ');}return;
    case 'QUIT':responder('221 Bye');canal.end();return;
    case 'RSET':case 'NOOP':responder('250 OK');return;
   }
   if(!autenticado){responder('530 Authentication required');return;}
   if(comando.toUpperCase()==='MAIL'){
    if(modo==='MAIL'){remetentesRecusados++;responder('550 5.1.0 '+marcador);}
    else responder(/<[^>]+\.invalid>/.test(text)?'250 Sender accepted':'550 Fixture addresses only');
    return;
   }
   if(comando.toUpperCase()==='RCPT'){responder(/<[^>]+\.invalid>/.test(text)?'250 Recipient accepted':'550 Fixture addresses only');return;}
   if(comando.toUpperCase()==='DATA'){emDados=true;responder('354 End with a dot');return;}
   responder('500 Unsupported command');
  };
  function receber(chunk){
   buffer+=chunk.toString('utf8');
   if(buffer.length>1024*1024){socket.destroy();return;}
   let fim;
   while((fim=buffer.indexOf('\r\n'))!==-1){const texto=buffer.slice(0,fim);buffer=buffer.slice(fim+2);linha(texto);}
  }
  socket.on('data',receber);
  responder('220 fixture.invalid Local SMTP');
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 return {port:server.address().port,marcador,ca:identidade.cert,
  definirModo:value=>{modo=value;},
  get autenticacoesRecusadas(){return autenticacoesRecusadas;},
  get remetentesRecusados(){return remetentesRecusados;},
  get mensagens(){return mensagens;},
  async close(){for(const socket of sockets)socket.destroy();if(server.listening)await new Promise(resolve=>server.close(resolve));}
 };
}

test('autocadastro HTTP desfaz falha SMTP, protege detalhes e permite repetir sem duplicar', {timeout:180000},async t=>{
 const hostUsuario=hostContaTeste(),sufixo=randomBytes(6).toString('hex');
 const banco=`lexmanager_teste_${sufixo}`,usuario=`lex_mail_${sufixo}`;
 assert.match(banco,/^lexmanager_teste_[a-f0-9]{12}$/);
 const privado=fs.mkdtempSync(path.join(backendDir,'.integracao-autocadastro-email-'));
 const arquivoAdmin=path.join(backendDir,'.env.migracao');
 const migracao=fs.existsSync(arquivoAdmin)?dotenv.parse(fs.readFileSync(arquivoAdmin)):{};
 const config={...conexaoBanco(),...(migracao.DB_USER?{user:migracao.DB_USER,password:migracao.DB_PASSWORD}:{}),database:banco};
 let db,smtp,child,bancoCriado=false,usuarioCriado=false,output='';
 try{
  db=await mysql.createConnection({...config,database:undefined});
  const [existente]=await db.execute('SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?',[banco]);assert.equal(existente.length,0);
  await db.query(`CREATE DATABASE \`${banco}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);bancoCriado=true;
  await aplicarMigracoes({instalar:true,config,log:()=>{}});await db.query(`USE \`${banco}\``);
  const senhaBanco=randomBytes(32).toString('hex');
  await db.query(`CREATE USER ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)} IDENTIFIED BY ${mysql.escape(senhaBanco)}`);usuarioCriado=true;
  await db.query(`GRANT SELECT,INSERT,UPDATE,DELETE ON \`${banco}\`.* TO ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)}`);
  const [office]=await db.query('INSERT INTO escritorios(nome) VALUES(?)',['Escritório SMTP fixture']);
  const [admin]=await db.query("INSERT INTO usuarios(escritorio_id,nome,email,senha_hash,papel,email_verificado_em) VALUES(?,?,?,?,'ADMIN',NOW())",[office.insertId,'Admin fixture','admin@smtp-autocadastro.invalid','fixture-inutilizada']);
  const token=randomBytes(32).toString('hex'),tokenHash=createHash('sha256').update(token).digest('hex');
  await db.query("INSERT INTO convites_cadastro(escritorio_id,criado_por,tipo,token_hash,reutilizavel,expira_em) VALUES(?,?,'CLIENTE',?,1,DATE_ADD(NOW(),INTERVAL 365 DAY))",[office.insertId,admin.insertId,tokenHash]);
  smtp=await smtpDescartavel();
  const smtpCa=path.join(privado,'smtp-fixture-ca.pem');fs.writeFileSync(smtpCa,smtp.ca);
  const probe=net.createServer();await new Promise((resolve,reject)=>{probe.once('error',reject);probe.listen(0,'127.0.0.1',resolve);});
  const porta=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  const base=`http://127.0.0.1:${porta}`,envFile=path.join(privado,'.env');fs.writeFileSync(envFile,'# fixture isolada\n');
  const smtpUser='usuario-smtp-fixture',smtpPassword='senha-smtp-fixture-descartavel';
  const env={...process.env,NODE_ENV:'development',DOTENV_CONFIG_PATH:envFile,PORT:String(porta),APP_PUBLIC_URL:base,
   DB_HOST:config.host,DB_PORT:String(config.port),DB_NAME:banco,DB_USER:usuario,DB_PASSWORD:senhaBanco,
   JWT_SECRET:randomBytes(48).toString('hex'),MFA_ENCRYPTION_KEY:randomBytes(32).toString('hex'),DEV_AUTO_VERIFY_EMAIL:'false',
   STORAGE_DIR:path.join(privado,'documentos'),NOTIFICACOES_ATIVAS:'false',COBRANCA_CONCILIACAO_ATIVA:'false',
   EMAIL_FROM:'Fixture <origem@smtp-autocadastro.invalid>',RESEND_API_KEY:'',SMTP_HOST:'127.0.0.1',SMTP_PORT:String(smtp.port),SMTP_USER:smtpUser,SMTP_PASSWORD:smtpPassword,NODE_EXTRA_CA_CERTS:smtpCa,
   MP_ACCESS_TOKEN:'',MP_WEBHOOK_SECRET:'',DATAJUD_API_KEY:'',CLAMSCAN_PATH:'',TRUST_PROXY:'0'};
  for(const chave of Object.keys(env))if(chave.endsWith('_FILE'))delete env[chave];
  child=spawn(process.execPath,['dist/server.js'],{cwd:backendDir,env,shell:false,stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',chunk=>{output=(output+chunk.toString()).slice(-12000);});
  child.stderr.on('data',chunk=>{output=(output+chunk.toString()).slice(-12000);});child.once('error',()=>{});
  let pronto=false;
  for(let i=0;i<100;i++){
   if(child.exitCode!==null)throw Error('Servidor SMTP de teste encerrou.');
   try{if((await fetch(base+'/api/v1/ready')).ok){pronto=true;break;}}catch{}
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.ok(pronto,'Aplicação de teste deve ficar pronta.');
  const post=async(rota,body)=>{
   const resposta=await fetch(base+'/api/v1'+rota,{method:'POST',headers:{'X-Lex-Request':'1','Content-Type':'application/json'},body:JSON.stringify(body)});
   return {status:resposta.status,data:await resposta.json(),cookie:resposta.headers.getSetCookie()[0]};
  };
  const dados={token,nome:'Cliente SMTP',email:'cliente@smtp-autocadastro.invalid',senha:'Senha-Fixture-SMTP-2026!',tipo:'PF',documento:'52998224725',aceiteTermos:true};
  const conferirSemCadastro=async()=>{
   const [[u]]=await db.query('SELECT COUNT(*) total FROM usuarios WHERE email=?',[dados.email]);assert.equal(u.total,0);
   for(const tabela of ['solicitacoes_acesso','verificacoes_email','clientes']){
    const [[r]]=await db.query(`SELECT COUNT(*) total FROM ${tabela}`);assert.equal(r.total,0,'Falha de entrega deve desfazer '+tabela);
   }
   const [[link]]=await db.query('SELECT usado_em,reutilizavel FROM convites_cadastro WHERE token_hash=?',[tokenHash]);
   assert.equal(link.usado_em,null);assert.equal(link.reutilizavel,1);
   const valido=await post('/auth/cadastro-cliente/verificar',{token});assert.equal(valido.status,200);
  };
  for(const etapa of ['AUTH','MAIL'])await t.test('recusa SMTP em '+etapa+' retorna 502 sem deixar cadastro parcial',async()=>{
   smtp.definirModo(etapa);
   const resultado=await post('/auth/cadastro-cliente',dados);
   assert.equal(resultado.status,502);assert.equal(resultado.cookie,undefined);assert.match(resultado.data.erro,/cadastro não foi concluído/i);
   const publico=JSON.stringify(resultado.data);
   for(const segredo of [smtp.marcador,smtpUser,smtpPassword,senhaBanco,token])assert.ok(!publico.includes(segredo),'Resposta pública não pode expor dados privados da fixture.');
   assert.deepEqual(Object.keys(resultado.data),['erro']);
   await conferirSemCadastro();assert.equal(smtp.mensagens,0);
  });
  assert.equal(smtp.autenticacoesRecusadas,1);assert.equal(smtp.remetentesRecusados,1);
  await t.test('repetir após corrigir SMTP cria uma conta pendente e envia uma única confirmação',async()=>{
   smtp.definirModo('ACEITAR');
   const resultado=await post('/auth/cadastro-cliente',dados);assert.equal(resultado.status,201);assert.equal(resultado.cookie,undefined);assert.deepEqual(Object.keys(resultado.data),['mensagem']);
   assert.equal(smtp.mensagens,1,'Confirmação deve chegar somente ao servidor local.');
   const [[conta]]=await db.query('SELECT id,ativo,email_verificado_em,cliente_id,papel FROM usuarios WHERE email=?',[dados.email]);
   assert.ok(conta);assert.equal(conta.ativo,0);assert.equal(conta.email_verificado_em,null);assert.equal(conta.cliente_id,null);assert.equal(conta.papel,'CLIENTE');
   const [[pedido]]=await db.query('SELECT COUNT(*) total FROM solicitacoes_acesso WHERE usuario_id=?',[conta.id]);assert.equal(pedido.total,1);
   const [[verificacao]]=await db.query('SELECT COUNT(*) total FROM verificacoes_email WHERE usuario_id=?',[conta.id]);assert.equal(verificacao.total,1);
   const duplicado=await post('/auth/cadastro-cliente',dados);assert.equal(duplicado.status,201);assert.deepEqual(duplicado.data,resultado.data);assert.equal(smtp.mensagens,1);
   const [[total]]=await db.query('SELECT COUNT(*) total FROM usuarios WHERE email=?',[dados.email]);assert.equal(total.total,1);
  });
  await t.test('migração de autocadastro é reexecutável sem alterar conta ou link existentes',async()=>{
   const sql=fs.readFileSync(path.join(backendDir,'../database/lexmanager_completo_revisado_2026_11_07.sql'),'utf8');
   for(const statement of separarSql(sql))await db.query(sqlParaBanco(statement,banco));
   const [[total]]=await db.query('SELECT COUNT(*) total FROM usuarios WHERE email=?',[dados.email]);assert.equal(total.total,1);
   const [[link]]=await db.query('SELECT usado_em,reutilizavel FROM convites_cadastro WHERE token_hash=?',[tokenHash]);assert.equal(link.usado_em,null);assert.equal(link.reutilizavel,1);
   assert.equal((await post('/auth/cadastro-cliente/verificar',{token})).status,200);
  });
  assert.ok(!output.includes(smtpPassword),'Logs não podem conter a senha SMTP.');
  assert.ok(!output.includes(smtp.marcador),'Logs devem usar diagnóstico sem a resposta SMTP bruta.');
 }finally{
  if(child&&child.exitCode===null){const fechado=once(child,'close');child.kill('SIGTERM');await fechado;}
  if(smtp)await smtp.close();
  if(usuarioCriado)await db.query(`DROP USER ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)}`);
  if(bancoCriado&&/^lexmanager_teste_[a-f0-9]{12}$/.test(banco))await db.query(`DROP DATABASE \`${banco}\``);
  if(db)await db.end();
  const relativo=path.relative(backendDir,privado);
  if(!relativo.startsWith('..')&&!path.isAbsolute(relativo)&&path.basename(privado).startsWith('.integracao-autocadastro-email-'))fs.rmSync(privado,{recursive:true,force:true});
 }
});
