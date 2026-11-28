import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import {backendDir,conexaoBanco} from '../scripts/lib/ambiente.mjs';
import {aplicarMigracoes} from '../scripts/migrar.mjs';
import {hostContaTeste} from './helpers/mysql-fixture.mjs';

test('vínculo e aprovação legada disputam ativação do portal sem duplicar contas', {timeout:120000},async t=>{
 const hostUsuario=hostContaTeste();
 const sufixo=randomBytes(6).toString('hex'),banco=`lexmanager_teste_${sufixo}`,usuario=`lex_vinc_${sufixo}`;
 assert.match(banco,/^lexmanager_teste_[a-f0-9]{12}$/);
 const privado=fs.mkdtempSync(path.join(backendDir,'.integracao-vinculo-'));
 const arquivoAdmin=path.join(backendDir,'.env.migracao');
 const migracao=fs.existsSync(arquivoAdmin)?dotenv.parse(fs.readFileSync(arquivoAdmin)):{};
 const config={...conexaoBanco(),...(migracao.DB_USER?{user:migracao.DB_USER,password:migracao.DB_PASSWORD}:{}),database:banco};
 const db=await mysql.createConnection({...config,database:undefined});
 let bancoCriado=false,usuarioCriado=false,child,monitor,output='';
 try{
  const [existente]=await db.execute('SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?',[banco]);
  assert.equal(existente.length,0);
  await db.query(`CREATE DATABASE \`${banco}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);bancoCriado=true;
  await aplicarMigracoes({instalar:true,config,log:()=>{}});
  await db.query(`UPDATE \`${banco}\`.planos SET max_usuarios=100`);
  const senhaBanco=randomBytes(32).toString('hex');
  await db.query(`CREATE USER ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)} IDENTIFIED BY ${mysql.escape(senhaBanco)}`);usuarioCriado=true;
  await db.query(`GRANT SELECT,INSERT,UPDATE,DELETE ON \`${banco}\`.* TO ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)}`);
  // O monitor usa a própria conta da fixture: SHOW PROCESSLIST pode ver suas
  // conexões sem acrescentar privilégio PROCESS à conta administrativa.
  monitor=await mysql.createConnection({...config,user:usuario,password:senhaBanco});
  const probe=net.createServer();await new Promise((resolve,reject)=>{probe.once('error',reject);probe.listen(0,'127.0.0.1',resolve);});
  const porta=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  const base=`http://127.0.0.1:${porta}`,envFile=path.join(privado,'.env');fs.writeFileSync(envFile,'# fixture isolada\n');
  const env={...process.env,NODE_ENV:'development',DOTENV_CONFIG_PATH:envFile,PORT:String(porta),APP_PUBLIC_URL:base,
   DB_HOST:config.host,DB_PORT:String(config.port),DB_NAME:banco,DB_USER:usuario,DB_PASSWORD:senhaBanco,
   JWT_SECRET:randomBytes(48).toString('hex'),MFA_ENCRYPTION_KEY:randomBytes(32).toString('hex'),DEV_AUTO_VERIFY_EMAIL:'false',
   STORAGE_DIR:path.join(privado,'documentos'),NOTIFICACOES_ATIVAS:'false',COBRANCA_CONCILIACAO_ATIVA:'false',LIMITE_FUNCIONARIOS_ATIVO:'true',
   EMAIL_FROM:'',RESEND_API_KEY:'',SMTP_HOST:'',SMTP_USER:'',SMTP_PASSWORD:'',MP_ACCESS_TOKEN:'',MP_WEBHOOK_SECRET:'',DATAJUD_API_KEY:'',CLAMSCAN_PATH:'',TRUST_PROXY:'0'};
  for(const chave of Object.keys(env))if(chave.endsWith('_FILE'))delete env[chave];
  child=spawn(process.execPath,['dist/server.js'],{cwd:backendDir,env,shell:false,stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',chunk=>{output=(output+chunk.toString()).slice(-12000);});
  child.stderr.on('data',chunk=>{output=(output+chunk.toString()).slice(-12000);});child.once('error',()=>{});
  let pronto=false;
  for(let i=0;i<100;i++){
   if(child.exitCode!==null)throw Error('Aplicação de teste encerrou: '+output);
   try{if((await fetch(base+'/api/v1/ready')).ok){pronto=true;break;}}catch{}
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.ok(pronto,'Aplicação deve iniciar: '+output);
  const chamar=async(rota,{method='POST',body,cookie}={})=>{
   const response=await fetch(base+'/api/v1'+rota,{method,headers:{'X-Lex-Request':'1','Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:body===undefined?undefined:JSON.stringify(body)});
   return {status:response.status,data:await response.json(),cookie:response.headers.getSetCookie()[0]?.split(';')[0]};
  };
  const tokenLink=link=>new URLSearchParams(new URL(link).hash.slice(1)).get('token');
  const senha='Senha-Vinculo-Integracao-2026!';
  const cadastro=await chamar('/auth/cadastro',{body:{nome:'Administrador',nomeEscritorio:'Escritório de concorrência',email:'admin@vinculo.invalid',senha,aceiteTermos:true}});
  assert.equal(cadastro.status,201);
  assert.equal((await chamar('/auth/confirmar-codigo',{body:{email:'admin@vinculo.invalid',codigo:cadastro.data.codigoDev}})).status,200);
  const login=await chamar('/auth/login',{body:{email:'admin@vinculo.invalid',senha}});assert.equal(login.status,200);
  const escritorioId=login.data.usuario.escritorioId,cookie=login.cookie;
  const [[admin]]=await db.query(`SELECT senha_hash FROM \`${banco}\`.usuarios WHERE id=?`,[login.data.usuario.id]);

  for(const legado of [false,true])await t.test(legado?'aprovação legada espera o cliente antes de ativar a conta':'reativação com vínculo implícito espera o cliente antes de alterar a conta',async()=>{
   const [cl]=await db.query(`INSERT INTO \`${banco}\`.clientes(escritorio_id,tipo,nome,documento) VALUES(?,'PF',?,?)`,[escritorioId,'Cliente '+legado,legado?'11144477735':'52998224725']);
   const clienteId=cl.insertId;
   const [conta]=await db.query(`INSERT INTO \`${banco}\`.usuarios(escritorio_id,nome,email,senha_hash,papel,ativo,cliente_id,email_verificado_em) VALUES(?,?,?,?,?,0,?,NULL)`,[escritorioId,'Conta anterior',`anterior-${legado}@vinculo.invalid`,admin.senha_hash,legado?'SECRETARIA':'CLIENTE',legado?null:clienteId]);
   let pedidoId;
   if(legado){const [pedido]=await db.query(`INSERT INTO \`${banco}\`.solicitacoes_acesso(escritorio_id,usuario_id,tipo) VALUES(?,?,'CLIENTE')`,[escritorioId,conta.insertId]);pedidoId=pedido.insertId;}
   const convite=await chamar('/portal/admin/convites',{cookie,body:{clienteId,email:`novo-${legado}@vinculo.invalid`}});assert.equal(convite.status,201);
   const trava=await mysql.createConnection(config);
   let operacao,ativacao;
   try{
    await trava.beginTransaction();await trava.execute('SELECT id FROM clientes WHERE id=? FOR UPDATE',[clienteId]);
    operacao=legado
     ?chamar(`/aprovacoes/${pedidoId}/decidir`,{cookie,body:{decisao:'APROVAR',clienteId}})
     :chamar(`/usuarios/${conta.insertId}`,{method:'PATCH',cookie,body:{papel:'CLIENTE',ativo:true}});
    // A conexão externa segura o cliente. A operação deve aguardar esse lock
    // antes de bloquear/ativar o usuário, como a ativação por convite faz.
    let esperando=false;
    for(let i=0;i<100;i++){
     const [processos]=await monitor.query('SHOW FULL PROCESSLIST');
     if(processos.some(p=>p.User===usuario&&String(p.Info).startsWith('SELECT id FROM clientes WHERE id=')&&String(p.Info).includes('FOR UPDATE'))){esperando=true;break;}
     await new Promise(resolve=>setTimeout(resolve,20));
    }
    assert.ok(esperando,'A operação administrativa deve esperar o cliente antes de tocar no usuário.');
    ativacao=chamar('/portal/ativar',{body:{token:tokenLink(convite.data.url),nome:'Cliente do convite',senha}});
    await trava.commit();
    const [administrativa,portal]=await Promise.all([operacao,ativacao]);
    assert.ok([[200,409],[409,201]].some(p=>p[0]===administrativa.status&&p[1]===portal.status),`Resposta inesperada: administrativa ${administrativa.status}, portal ${portal.status}`);
    const [[contagem]]=await db.query(`SELECT COUNT(*) total FROM \`${banco}\`.usuarios WHERE escritorio_id=? AND cliente_id=? AND ativo=1`,[escritorioId,clienteId]);
    assert.equal(contagem.total,1,'Somente uma conta ativa pode assumir o cadastro jurídico.');
    const [[estado]]=await db.query(`SELECT papel,ativo,cliente_id FROM \`${banco}\`.usuarios WHERE id=?`,[conta.insertId]);
    assert.equal(estado.ativo,administrativa.status===200?1:0);
    if(estado.ativo){assert.equal(estado.papel,'CLIENTE');assert.equal(estado.cliente_id,clienteId);}
   }finally{await trava.rollback();await trava.end();await Promise.allSettled([operacao,ativacao].filter(Boolean));}
  });
 }finally{
  if(child&&child.exitCode===null){const fechado=once(child,'close');child.kill('SIGTERM');await fechado;}
  if(monitor)await monitor.end();
  if(usuarioCriado)await db.query(`DROP USER ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)}`);
  if(bancoCriado&&/^lexmanager_teste_[a-f0-9]{12}$/.test(banco))await db.query(`DROP DATABASE \`${banco}\``);
  await db.end();
  const relativo=path.relative(backendDir,privado);
  if(!relativo.startsWith('..')&&!path.isAbsolute(relativo)&&path.basename(privado).startsWith('.integracao-vinculo-'))fs.rmSync(privado,{recursive:true,force:true});
 }
});
