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
import {iniciarNavegador,navegadoresDisponiveis} from './helpers/browser-cdp.mjs';

const navegadores=navegadoresDisponiveis();

// O browser usa perfis separados para ADMIN e CLIENTE. Banco, usuários e sessões
// pertencem à fixture; nenhum e-mail, provedor externo ou conta real é utilizado.
test('navegador real: autocadastro, confirmação, aprovação e portal em desktop e celular',
 {timeout:300000,skip:navegadores.length?false:'Chrome/Edge não instalado; E2E_CHROME_PATH/E2E_EDGE_PATH permite informar outro executável.'},async t=>{
 const hostUsuario=hostContaTeste(),sufixo=randomBytes(6).toString('hex');
 const banco=`lexmanager_teste_${sufixo}`,usuario=`lex_web_${sufixo}`;
 assert.match(banco,/^lexmanager_teste_[a-f0-9]{12}$/);
 const privado=fs.mkdtempSync(path.join(backendDir,'.integracao-browser-'));
 const arquivoAdmin=path.join(backendDir,'.env.migracao');
 const migracao=fs.existsSync(arquivoAdmin)?dotenv.parse(fs.readFileSync(arquivoAdmin)):{};
 const config={...conexaoBanco(),...(migracao.DB_USER?{user:migracao.DB_USER,password:migracao.DB_PASSWORD}:{}),database:banco};
 let db,bancoCriado=false,usuarioCriado=false,child,output='';
 try{
  db=await mysql.createConnection({...config,database:undefined});
  const [existente]=await db.execute('SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?',[banco]);assert.equal(existente.length,0);
  await db.query(`CREATE DATABASE \`${banco}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);bancoCriado=true;
  await aplicarMigracoes({instalar:true,config,log:()=>{}});
  await db.query(`USE \`${banco}\``);await db.query('UPDATE planos SET max_usuarios=100');
  const senhaBanco=randomBytes(32).toString('hex');
  await db.query(`CREATE USER ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)} IDENTIFIED BY ${mysql.escape(senhaBanco)}`);usuarioCriado=true;
  await db.query(`GRANT SELECT,INSERT,UPDATE,DELETE ON \`${banco}\`.* TO ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)}`);
  const probe=net.createServer();await new Promise((resolve,reject)=>{probe.once('error',reject);probe.listen(0,'127.0.0.1',resolve);});
  const porta=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  const base=`http://127.0.0.1:${porta}`,envFile=path.join(privado,'.env');fs.writeFileSync(envFile,'# fixture isolada\n');
  const env={...process.env,NODE_ENV:'development',DOTENV_CONFIG_PATH:envFile,PORT:String(porta),APP_PUBLIC_URL:base,
   DB_HOST:config.host,DB_PORT:String(config.port),DB_NAME:banco,DB_USER:usuario,DB_PASSWORD:senhaBanco,
   JWT_SECRET:randomBytes(48).toString('hex'),MFA_ENCRYPTION_KEY:randomBytes(32).toString('hex'),DEV_AUTO_VERIFY_EMAIL:'false',
   STORAGE_DIR:path.join(privado,'documentos'),NOTIFICACOES_ATIVAS:'false',COBRANCA_CONCILIACAO_ATIVA:'false',LIMITE_FUNCIONARIOS_ATIVO:'true',
   EMAIL_FROM:'',RESEND_API_KEY:'',SMTP_HOST:'',SMTP_USER:'',SMTP_PASSWORD:'',MP_ACCESS_TOKEN:'',MP_WEBHOOK_SECRET:'',DATAJUD_API_KEY:'',CLAMSCAN_PATH:'',TRUST_PROXY:'0'};
  for(const chave of Object.keys(env))if(chave.endsWith('_FILE'))delete env[chave];
  child=spawn(process.execPath,['dist/server.js'],{cwd:backendDir,env,windowsHide:true,shell:false,stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',chunk=>{output=(output+chunk.toString()).slice(-12000);});
  child.stderr.on('data',chunk=>{output=(output+chunk.toString()).slice(-12000);});child.once('error',()=>{});
  let pronto=false;
  for(let i=0;i<100;i++){
   if(child.exitCode!==null)throw Error('Aplicação de teste encerrou: '+output);
   try{if((await fetch(base+'/api/v1/ready')).ok){pronto=true;break;}}catch{}
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.ok(pronto,'Aplicação deve iniciar: '+output);
  const post=async(route,body,status=200)=>{
   const response=await fetch(base+'/api/v1'+route,{method:'POST',headers:{'X-Lex-Request':'1','Content-Type':'application/json'},body:JSON.stringify(body)});
   const data=await response.json();assert.equal(response.status,status,`${route}: ${data.erro||''}`);return data;
  };
  const tokenLink=link=>new URLSearchParams(new URL(link).hash.slice(1)).get('token');
  const senha='Senha-Browser-Fixture-2026!';
  const evidencias=path.resolve(backendDir,'../docs/evidencias');
  const capturar=async(pagina,navegador,nome)=>{
   if(process.env.E2E_BROWSER_EVIDENCIAS==='1'&&navegador==='chrome')await pagina.captura(path.join(evidencias,`autocadastro-cliente-${nome}.png`));
  };
  const conferirLayout=async(pagina,mensagem)=>{
   const dimensoes=await pagina.layout();
   assert.ok(dimensoes.pagina<=dimensoes.largura+1&&dimensoes.corpo<=dimensoes.largura+1,`${mensagem}: ${JSON.stringify(dimensoes)}`);
  };

  for(const [nome,executavel] of navegadores)await t.test(nome+': duas sessões isoladas completam cadastro e aprovação por cliques',async()=>{
   const emailAdmin=`admin-${nome}@browser.invalid`,emailCliente=`cliente-${nome}@browser.invalid`;
   const nomeEscritorio='Escritório de demonstração '+nome;
   const cadastro=await post('/auth/cadastro',{nome:'Ana Administradora',nomeEscritorio,email:emailAdmin,senha,aceiteTermos:true},201);
   await post('/auth/confirmar-codigo',{email:emailAdmin,codigo:cadastro.codigoDev});
   let navegador,admin,cliente;
   try{
    navegador=await iniciarNavegador(executavel,path.join(privado,'perfil-'+nome));
    admin=await navegador.pagina();cliente=await navegador.pagina();

    await admin.navegar(base+'/login.html');
    await admin.aguardar("document.querySelector('#form-login')&&!document.querySelector('#form-login button[type=submit]').disabled",'Login administrativo indisponível');
    await admin.preencher('#form-login',{email:emailAdmin,senha});
    await admin.clicar('#form-login button[type=submit]');
    await admin.aguardar("location.pathname==='/dashboard.html'",'Administrador não entrou');
    await admin.navegar(base+'/aprovacoes.html');
    await admin.aguardar("document.querySelector('#link-cliente')&&!document.querySelector('#link-cliente').disabled&&document.querySelector('#pedidos-count')?.textContent.includes('pendente')",'Painel de solicitações indisponível');
    await admin.clicar('#link-cliente');
    await admin.aguardar("document.querySelector('#link-clientes-gerado input')?.value.includes('#escritorio=')",'Link público não apareceu');
    const link=await admin.avaliar("document.querySelector('#link-clientes-gerado input').value");
    assert.equal(new URL(link).pathname,'/cadastro-cliente.html');

    await cliente.navegar(link);
    await cliente.aguardar("document.querySelector('#form-cadastro-cliente')&&!document.querySelector('#form-cadastro-cliente').hidden&&!document.querySelector('#form-cadastro-cliente button[type=submit]').disabled",'Formulário de cliente não abriu');
    assert.match(await cliente.avaliar("document.querySelector('#cadastro-escritorio').textContent"),new RegExp(nomeEscritorio));
    await conferirLayout(cliente,'Cadastro desktop apresenta rolagem horizontal');
    await capturar(cliente,nome,'cadastro-desktop');
    await cliente.viewport(true);await conferirLayout(cliente,'Cadastro celular apresenta rolagem horizontal');
    const mobile=await cliente.avaliar("({cabecalho:document.querySelector('.login-brand').getBoundingClientRect().height,primeiroCampo:document.querySelector('#nome').getBoundingClientRect().bottom,altura:innerHeight})");
    assert.ok(mobile.cabecalho<=300,'O cabeçalho não deve esconder o cadastro no celular: '+JSON.stringify(mobile));
    assert.ok(mobile.primeiroCampo<mobile.altura,'O primeiro campo precisa aparecer sem rolar no celular: '+JSON.stringify(mobile));
    t.diagnostic(`${nome}: cabeçalho mobile ${mobile.cabecalho}px; primeiro campo até ${mobile.primeiroCampo}px de ${mobile.altura}px.`);
    await capturar(cliente,nome,'cadastro-mobile');
    await cliente.viewport();
    await cliente.preencher('#form-cadastro-cliente',{nome:'Marina Cliente',tipo:'PF',documento:'529.982.247-25',email:emailCliente,telefone:'(11) 99999-0000',senha,confirmarSenha:senha,aceiteTermos:true});
    assert.equal(await cliente.avaliar("document.querySelector('#form-cadastro-cliente').checkValidity()"),true);
    await cliente.clicar('#form-cadastro-cliente button[type=submit]');
    await cliente.aguardar("!document.querySelector('#cadastro-cliente-concluido').hidden&&document.querySelector('#cadastro-cliente-link-local a')",'Cadastro não concluiu');
    assert.match(await cliente.avaliar("document.querySelector('#cadastro-cliente-mensagem').textContent"),/confirm|e-mail/i);
    const [[pendente]]=await db.query(`SELECT u.id,u.ativo,u.cliente_id,u.email_verificado_em,s.id pedido_id,s.status FROM usuarios u
     JOIN solicitacoes_acesso s ON s.usuario_id=u.id WHERE u.email=?`,[emailCliente]);
    assert.equal(pendente.ativo,0);assert.equal(pendente.cliente_id,null);assert.equal(pendente.email_verificado_em,null);assert.equal(pendente.status,'PENDENTE');
    assert.equal(await cliente.avaliar("sessionStorage.getItem(STORAGE_USER)"),null);

    await cliente.clicar('#cadastro-cliente-link-local a');
    await cliente.aguardar("location.pathname==='/verificar-email.html'&&document.querySelector('#confirmacao')?.textContent.includes('aguardando aprovação')",'Confirmação não informou aprovação pendente');
    assert.equal(await cliente.avaliar("document.querySelector('#confirmacao-reenvio').hidden"),true);
    assert.match(await cliente.avaliar("document.querySelector('#confirmacao-login').textContent"),/após aprovação/);
    assert.equal(await cliente.avaliar('location.hash'),'');
    await conferirLayout(cliente,'Confirmação desktop apresenta rolagem horizontal');
    await capturar(cliente,nome,'confirmacao-pendente');

    await admin.navegar(base+'/aprovacoes.html');
    await admin.aguardar(`document.querySelector('button[data-aprovar="${pendente.pedido_id}"]')`,'Solicitação não apareceu para o administrador');
    assert.match(await admin.avaliar("document.querySelector('#pedidos-root').textContent"),/Aguardando sua aprovação/);
    await admin.clicar(`button[data-aprovar="${pendente.pedido_id}"]`);
    await admin.aguardar("document.querySelector('#dialog-form')&&document.querySelector('#modo-cliente')?.value==='NOVO'",'Análise não ofereceu criar ficha');
    const analise=await admin.avaliar("document.querySelector('#dialog-form').textContent");
    assert.match(analise,/Marina Cliente/);assert.ok(analise.includes(emailCliente));assert.match(analise,/529/);
    await conferirLayout(admin,'Análise desktop apresenta rolagem horizontal');
    await capturar(admin,nome,'aprovacao-desktop');
    await admin.viewport(true);await conferirLayout(admin,'Análise celular apresenta rolagem horizontal');
    await capturar(admin,nome,'aprovacao-mobile');
    await admin.clicar('#dialog-form button[type=submit]');
    await admin.aguardar("!document.querySelector('#dialog-root')&&document.querySelector('#pedidos-root').textContent.includes('Acesso ativo')",'Aprovação não liberou acesso');
    const [[aprovado]]=await db.query('SELECT escritorio_id,id,papel,ativo,cliente_id,email_verificado_em FROM usuarios WHERE email=?',[emailCliente]);
    assert.equal(aprovado.papel,'CLIENTE');assert.equal(aprovado.ativo,1);assert.ok(aprovado.cliente_id);assert.ok(aprovado.email_verificado_em);
    const [[administrador]]=await db.query('SELECT id FROM usuarios WHERE email=?',[emailAdmin]);
    await db.query("INSERT INTO processos(escritorio_id,cliente_id,responsavel_id,numero,titulo,situacao) VALUES(?,?,?,?,?,'ATIVO')",[aprovado.escritorio_id,aprovado.cliente_id,administrador.id,'1000001-'+nome,'Acompanhamento do meu atendimento']);
    const [outro]=await db.query("INSERT INTO clientes(escritorio_id,tipo,nome,documento) VALUES(?,'PF','Outro cliente','11144477735')",[aprovado.escritorio_id]);
    await db.query("INSERT INTO processos(escritorio_id,cliente_id,responsavel_id,numero,titulo,situacao) VALUES(?,?,?,?,?,'ATIVO')",[aprovado.escritorio_id,outro.insertId,administrador.id,'1000002-'+nome,'Processo privado de outro cliente']);

    await cliente.clicar('#confirmacao-login');
    await cliente.aguardar("location.pathname==='/login.html'&&document.readyState==='complete'&&document.querySelector('#form-login button[type=submit]')&&!document.querySelector('#form-login button[type=submit]').disabled",'Login do cliente indisponível');
    await cliente.preencher('#form-login',{email:emailCliente,senha});
    await cliente.clicar('#form-login button[type=submit]');
    await cliente.aguardar("location.pathname==='/portal.html'&&document.querySelector('#portal-processos')?.textContent.includes('Acompanhamento do meu atendimento')",'Cliente não abriu seu portal');
    assert.equal(await cliente.avaliar("document.querySelector('#portal-processos').textContent.includes('Processo privado de outro cliente')"),false);
    assert.match(await cliente.avaliar("document.querySelector('#portal-user').textContent"),/Marina/);
    await conferirLayout(cliente,'Portal desktop apresenta rolagem horizontal');
    await capturar(cliente,nome,'portal-desktop');
    await cliente.viewport(true);await conferirLayout(cliente,'Portal celular apresenta rolagem horizontal');
    await capturar(cliente,nome,'portal-mobile');
    assert.deepEqual(admin.erros,[],'Erros JavaScript na sessão administrativa');
    assert.deepEqual(cliente.erros,[],'Erros JavaScript na sessão do cliente');
    assert.deepEqual(admin.falhasHttp,[],'Falhas HTTP inesperadas na sessão administrativa');
    assert.deepEqual(cliente.falhasHttp,[],'Falhas HTTP inesperadas na sessão do cliente');
    t.diagnostic(`${nome}: cadastro, confirmação, aprovação e portal; larguras 1440 e 390; nenhuma exceção JavaScript ou falha HTTP inesperada.`);
   }finally{admin?.fechar();cliente?.fechar();if(navegador)await navegador.fechar();}
  });
 }finally{
  if(child&&child.exitCode===null){const fechado=once(child,'close');child.kill('SIGTERM');await fechado;}
  if(db){
   if(usuarioCriado)await db.query(`DROP USER ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)}`);
   if(bancoCriado&&/^lexmanager_teste_[a-f0-9]{12}$/.test(banco))await db.query(`DROP DATABASE \`${banco}\``);
   await db.end();
  }
  const relativo=path.relative(backendDir,privado);
  if(!relativo.startsWith('..')&&!path.isAbsolute(relativo)&&path.basename(privado).startsWith('.integracao-browser-')){try{fs.rmSync(privado,{recursive:true,force:true,maxRetries:40,retryDelay:250});}catch(err){/* Windows às vezes segura o perfil do Edge; a pasta é ignorada pelo git e sai na próxima limpeza. */console.warn('Perfil temporário não removido:',err.code);}}
 }
});
