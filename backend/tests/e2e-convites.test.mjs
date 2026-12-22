import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomBytes,createHash} from 'node:crypto';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import {backendDir,conexaoBanco} from '../scripts/lib/ambiente.mjs';
import {aplicarMigracoes} from '../scripts/migrar.mjs';
import {hostContaTeste} from './helpers/mysql-fixture.mjs';

// Integração real com banco novo e descartável. E-mail externo fica desativado;
// a única conexão SMTP é uma fixture em localhost que recusa o envio.
test('convites de equipe e portal: ciclo de vida, isolamento e concorrência', {timeout:180000},async t=>{
 const hostUsuario=hostContaTeste();
 const sufixo=randomBytes(6).toString('hex'),banco=`lexmanager_teste_${sufixo}`,usuario=`lex_inv_${sufixo}`;
 assert.match(banco,/^lexmanager_teste_[a-f0-9]{12}$/);
 const privado=fs.mkdtempSync(path.join(backendDir,'.integracao-convites-'));
 const arquivoAdmin=path.join(backendDir,'.env.migracao');
 const migracao=fs.existsSync(arquivoAdmin)?dotenv.parse(fs.readFileSync(arquivoAdmin)):{};
 const config={...conexaoBanco(),...(migracao.DB_USER?{user:migracao.DB_USER,password:migracao.DB_PASSWORD}:{}),database:banco};
 const db=await mysql.createConnection({...config,database:undefined});
 let bancoCriado=false,usuarioCriado=false,child,output='';
 try{
  const [existente]=await db.execute('SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?',[banco]);
  assert.equal(existente.length,0);
  await db.query(`CREATE DATABASE \`${banco}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);bancoCriado=true;
  await aplicarMigracoes({instalar:true,config,log:()=>{}});
  await db.query(`UPDATE \`${banco}\`.planos SET max_usuarios=100`);
  const senhaBanco=randomBytes(32).toString('hex');
  await db.query(`CREATE USER ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)} IDENTIFIED BY ${mysql.escape(senhaBanco)}`);usuarioCriado=true;
  await db.query(`GRANT SELECT,INSERT,UPDATE,DELETE ON \`${banco}\`.* TO ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)}`);
  const probe=net.createServer();await new Promise((resolve,reject)=>{probe.once('error',reject);probe.listen(0,'127.0.0.1',resolve);});
  const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  const base=`http://127.0.0.1:${port}`,envFile=path.join(privado,'.env');fs.writeFileSync(envFile,'# fixture isolada\n');
  const env={...process.env,NODE_ENV:'development',DOTENV_CONFIG_PATH:envFile,PORT:String(port),APP_PUBLIC_URL:base,
   DB_HOST:config.host,DB_PORT:String(config.port),DB_NAME:banco,DB_USER:usuario,DB_PASSWORD:senhaBanco,
   JWT_SECRET:randomBytes(48).toString('hex'),MFA_ENCRYPTION_KEY:randomBytes(32).toString('hex'),DEV_AUTO_VERIFY_EMAIL:'false',
   STORAGE_DIR:path.join(privado,'documentos'),NOTIFICACOES_ATIVAS:'false',COBRANCA_CONCILIACAO_ATIVA:'false',LIMITE_FUNCIONARIOS_ATIVO:'true',
   EMAIL_FROM:'',RESEND_API_KEY:'',SMTP_HOST:'',SMTP_USER:'',SMTP_PASSWORD:'',MP_ACCESS_TOKEN:'',MP_WEBHOOK_SECRET:'',DATAJUD_API_KEY:'',CLAMSCAN_PATH:'',TRUST_PROXY:'0'};
  for(const chave of Object.keys(env))if(chave.endsWith('_FILE'))delete env[chave];
  child=spawn(process.execPath,['dist/server.js'],{cwd:backendDir,env,shell:false,stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',chunk=>{output=(output+chunk.toString()).slice(-12000);});
  child.stderr.on('data',chunk=>{output=(output+chunk.toString()).slice(-12000);});child.once('error',()=>{});
  let pronto=false;
  for(let i=0;i<300;i++){
   if(child.exitCode!==null)throw Error('Aplicação de teste encerrou: '+output);
   try{if((await fetch(base+'/api/v1/ready')).ok){pronto=true;break;}}catch{}
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.ok(pronto,'Aplicação deve iniciar: '+output);
  const request=async(route,{method='GET',body,cookie,expected=200}={})=>{
   const headers={'X-Lex-Request':'1',...(cookie?{Cookie:cookie}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})};
   const response=await fetch(base+'/api/v1'+route,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
   const data=await response.json();assert.equal(response.status,expected,`${method} ${route}: ${data.erro||''}`);
   return {data,cookie:response.headers.getSetCookie()[0]?.split(';')[0]};
  };
  const senha='Senha-Convites-Integracao-2026!';
  const tokenLink=link=>{const url=new URL(link);return new URLSearchParams(url.hash.slice(1)).get('token')||url.searchParams.get('token');};
  const criarAdmin=async(label)=>{
   const email=`admin-${label}@convite.invalid`;
   const cadastro=await request('/auth/cadastro',{method:'POST',expected:201,body:{nome:'Administrador '+label,nomeEscritorio:'Escritório '+label,email,senha,aceiteTermos:true}});
   await request('/auth/confirmar-codigo',{method:'POST',body:{email,codigo:cadastro.data.codigoDev}});
   const login=await request('/auth/login',{method:'POST',body:{email,senha}});return {cookie:login.cookie,...login.data.usuario};
  };
  const a=await criarAdmin('a'),b=await criarAdmin('b');
  const post=(route,body,cookie=a.cookie,expected=200)=>request(route,{method:'POST',body,cookie,expected});
   const liberarCooldown=async id=>{
    for(const tabela of ['recuperacoes_senha','verificacoes_email'])await db.query(`UPDATE \`${banco}\`.${tabela} SET criado_em=DATE_SUB(NOW(),INTERVAL 3 MINUTE) WHERE usuario_id=?`,[id]);
   };
  const equipe=async()=>((await request('/usuarios',{cookie:a.cookie})).data);
  let funcionarioId,funcionarioCookie;
  await t.test('reenvio público de convite pede criação da senha e rejeita confirmação parcial legada',async()=>{
   const email='convite-publico@convite.invalid';
   const convite=await post('/usuarios',{nome:'Convite público',email,papel:'ADVOGADO'},a.cookie,201);
   const id=convite.data.id,tokenAnterior=tokenLink(convite.data.linkDev),confirmacaoAntiga=randomBytes(32).toString('hex');
   await db.query(`INSERT INTO \`${banco}\`.verificacoes_email(usuario_id,token_hash,expira_em) VALUES(?,?,DATE_ADD(NOW(),INTERVAL 24 HOUR))`,[id,createHash('sha256').update(confirmacaoAntiga).digest('hex')]);
   const bloqueada=await post('/auth/verificar-email',{token:confirmacaoAntiga},null,410);
   assert.match(bloqueada.data.erro,/criar sua senha/);
   const [[antes]]=await db.query(`SELECT email_verificado_em FROM \`${banco}\`.usuarios WHERE id=?`,[id]);assert.equal(antes.email_verificado_em,null);
    const imediato=await post('/auth/reenviar-confirmacao',{email},null);assert.deepEqual(Object.keys(imediato.data),['mensagem']);
    await liberarCooldown(id);
   const reenviado=await post('/auth/reenviar-confirmacao',{email},null);
   const inexistente=await post('/auth/reenviar-confirmacao',{email:'nao-existe@convite.invalid'},null);
   assert.equal(reenviado.data.mensagem,inexistente.data.mensagem);
   assert.deepEqual(Object.keys(inexistente.data),['mensagem']);
   const url=new URL(reenviado.data.linkDev);assert.equal(url.pathname,'/redefinir-senha.html');assert.equal(new URLSearchParams(url.hash.slice(1)).get('convite'),'1');
   const token=tokenLink(reenviado.data.linkDev);
   await post('/auth/convite/verificar',{token},null);
    await post('/auth/convite/verificar',{token:tokenAnterior},null);
   const [[estado]]=await db.query(`SELECT email_verificado_em FROM \`${banco}\`.usuarios WHERE id=?`,[id]);assert.equal(estado.email_verificado_em,null);
   const [[prazo]]=await db.query(`SELECT TIMESTAMPDIFF(SECOND,NOW(),expira_em) segundos FROM \`${banco}\`.recuperacoes_senha WHERE usuario_id=? AND usado_em IS NULL`,[id]);assert.ok(prazo.segundos>47*3600&&prazo.segundos<=48*3600);
    const [[comuns]]=await db.query(`SELECT COUNT(*) total FROM \`${banco}\`.verificacoes_email WHERE usuario_id=? AND usado_em IS NULL`,[id]);assert.equal(comuns.total,1);
   await post('/auth/redefinir-senha',{token,novaSenha:senha},null);
    await post('/auth/redefinir-senha',{token:tokenAnterior,novaSenha:senha},null,410);
    await post('/auth/verificar-email',{token:confirmacaoAntiga},null,410);
   const [[aceito]]=await db.query(`SELECT email_verificado_em FROM \`${banco}\`.usuarios WHERE id=?`,[id]);assert.ok(aceito.email_verificado_em);
  });
  await t.test('funcionário cria senha, perfil é definido no convite e ativação dispensa aprovação adicional',async()=>{
   const convite=await post('/usuarios',{nome:'Advogada convidada',email:'advogada@convite.invalid',papel:'ADVOGADO'},a.cookie,201);
   funcionarioId=convite.data.id;const token=tokenLink(convite.data.linkDev);
   const pendente=(await equipe()).find(u=>u.id===funcionarioId);
   assert.equal(pendente.convite_status,'PENDENTE');assert.equal(Number(pendente.convite_pendente),1);assert.ok(pendente.convite_expira_em);
   await post('/auth/redefinir-senha',{token,novaSenha:senha},null);
   await post('/auth/redefinir-senha',{token,novaSenha:senha+'x'},null,410);
   const login=await post('/auth/login',{email:'advogada@convite.invalid',senha},null);
   funcionarioCookie=login.cookie;assert.equal(login.data.usuario.papel,'ADVOGADO');
   assert.equal((await equipe()).find(u=>u.id===funcionarioId).convite_status,'ACEITO');
   await request('/administracao/resumo',{cookie:funcionarioCookie,expected:403});
   await request('/portal/resumo',{cookie:funcionarioCookie,expected:403});
   await post(`/usuarios/${funcionarioId}/reenviar-convite`,{},a.cookie,404);
  });
  await t.test('expiração, reenvio, cancelamento e isolamento dos convites de funcionários',async()=>{
   const convite=await post('/usuarios',{nome:'Secretaria convidada',email:'secretaria@convite.invalid',papel:'SECRETARIA'},a.cookie,201);
   const id=convite.data.id,primeiro=tokenLink(convite.data.linkDev);
   await db.query(`UPDATE \`${banco}\`.recuperacoes_senha SET expira_em=DATE_SUB(NOW(),INTERVAL 1 MINUTE) WHERE usuario_id=?`,[id]);
   assert.equal((await equipe()).find(u=>u.id===id).convite_status,'EXPIRADO');
   await post('/auth/redefinir-senha',{token:primeiro,novaSenha:senha},null,410);
   await post(`/usuarios/${id}/reenviar-convite`,{},b.cookie,404);
   await request(`/usuarios/${id}/convite`,{method:'DELETE',cookie:b.cookie,expected:404});
   await post(`/usuarios/${id}/reenviar-convite`,{},funcionarioCookie,403);
   const novo=await post(`/usuarios/${id}/reenviar-convite`,{});
   const segundo=tokenLink(novo.data.linkDev);assert.notEqual(segundo,primeiro);
   assert.equal((await equipe()).find(u=>u.id===id).convite_status,'PENDENTE');
   await post('/auth/redefinir-senha',{token:primeiro,novaSenha:senha},null,410);
   await request(`/usuarios/${id}/convite`,{method:'DELETE',cookie:a.cookie});
   await post('/auth/redefinir-senha',{token:segundo,novaSenha:senha},null,410);
   assert.equal((await equipe()).find(u=>u.id===id).convite_status,'INATIVO');
   await post(`/usuarios/${id}/reenviar-convite`,{},a.cookie,404);
  });
  await t.test('aceitar e cancelar convite de funcionário em paralelo preserva uma única decisão',async()=>{
   const convite=await post('/usuarios',{nome:'Funcionário concorrente',email:'equipe-concorrente@convite.invalid',papel:'FINANCEIRO'},a.cookie,201);
   const token=tokenLink(convite.data.linkDev);
   const [aceitacao,cancelamento]=await Promise.all([
    fetch(base+'/api/v1/auth/redefinir-senha',{method:'POST',headers:{'X-Lex-Request':'1','Content-Type':'application/json'},body:JSON.stringify({token,novaSenha:senha})}),
    fetch(base+`/api/v1/usuarios/${convite.data.id}/convite`,{method:'DELETE',headers:{'X-Lex-Request':'1',Cookie:a.cookie}})
   ]);
   assert.ok([[200,404],[410,200]].some(p=>p[0]===aceitacao.status&&p[1]===cancelamento.status),`aceitar=${aceitacao.status}, cancelar=${cancelamento.status}`);
   await post('/auth/redefinir-senha',{token,novaSenha:senha},null,410);
   const [[conta]]=await db.query(`SELECT ativo,email_verificado_em FROM \`${banco}\`.usuarios WHERE id=?`,[convite.data.id]);
   assert.equal(conta.ativo,aceitacao.status===200?1:0);
   assert.equal(Boolean(conta.email_verificado_em),aceitacao.status===200);
  });
  await t.test('cadastro do dono e solicitação aprovada continuam usando confirmação comum',async()=>{
   const emailDono='dono-pendente@convite.invalid';
   await post('/auth/cadastro',{nome:'Dono pendente',nomeEscritorio:'Escritório pendente',email:emailDono,senha,aceiteTermos:true},null,201);
    const [[donoPendente]]=await db.query(`SELECT id FROM \`${banco}\`.usuarios WHERE email=?`,[emailDono]);await liberarCooldown(donoPendente.id);
   const dono=await post('/auth/reenviar-confirmacao',{email:emailDono},null);
   // Dono do escritório confirma com código de 6 dígitos; 5 erros cancelam o código atual.
   assert.match(dono.data.codigoDev,/^\d{6}$/);assert.equal(dono.data.linkDev,undefined);
   const errado=dono.data.codigoDev==='000000'?'111111':'000000';
   for(let i=0;i<5;i++)await post('/auth/confirmar-codigo',{email:emailDono,codigo:errado},null,400);
   await post('/auth/confirmar-codigo',{email:emailDono,codigo:dono.data.codigoDev},null,400);
   await liberarCooldown(donoPendente.id);
   // Repetir o cadastro reenvia o código (sem alterar a conta) e não gasta a cota de /reenviar-confirmacao.
   const novo=await post('/auth/cadastro',{nome:'Dono pendente',nomeEscritorio:'Escritório pendente',email:emailDono,senha,aceiteTermos:true},null,201);
   assert.match(novo.data.codigoDev,/^\d{6}$/);
   await post('/auth/confirmar-codigo',{email:emailDono,codigo:novo.data.codigoDev},null);
   const [[confirmado]]=await db.query(`SELECT email_verificado_em FROM \`${banco}\`.usuarios WHERE id=?`,[donoPendente.id]);
   assert.ok(confirmado.email_verificado_em);
   const link=await post('/aprovacoes/links',{tipo:'FUNCIONARIO'},a.cookie,201);
   await post('/auth/solicitar-acesso',{token:tokenLink(new URL(link.data.url,base).href),nome:'Pedido aprovado',email:'pedido-aprovado@convite.invalid',senha},null,201);
   const [[pedido]]=await db.query(`SELECT s.id,s.usuario_id FROM \`${banco}\`.solicitacoes_acesso s JOIN \`${banco}\`.usuarios u ON u.id=s.usuario_id WHERE u.email='pedido-aprovado@convite.invalid'`);
   await post(`/aprovacoes/${pedido.id}/decidir`,{decisao:'APROVAR',papel:'SECRETARIA'});
    await liberarCooldown(pedido.usuario_id);
   const aprovado=await post('/auth/reenviar-confirmacao',{email:'pedido-aprovado@convite.invalid'},null);
   assert.equal(new URL(aprovado.data.linkDev).pathname,'/verificar-email.html');
   await post('/auth/verificar-email',{token:tokenLink(aprovado.data.linkDev)},null);
   const login=await post('/auth/login',{email:'pedido-aprovado@convite.invalid',senha},null);assert.equal(login.data.usuario.papel,'SECRETARIA');
  });
  await t.test('falha SMTP no reenvio público mantém o convite e a confirmação anteriores',async()=>{
   const email='falha-publica@convite.invalid';
   const convite=await post('/usuarios',{nome:'Convite com falha',email,papel:'ADVOGADO'},a.cookie,201);
   const token=tokenLink(convite.data.linkDev),id=convite.data.id,confirmacaoLegada=randomBytes(32).toString('hex');
   await db.query(`INSERT INTO \`${banco}\`.verificacoes_email(usuario_id,token_hash,expira_em) VALUES(?,?,DATE_ADD(NOW(),INTERVAL 24 HOUR))`,[id,createHash('sha256').update(confirmacaoLegada).digest('hex')]);
    await liberarCooldown(id);
   const [anteriores]=await db.query(`SELECT id,token_hash,usado_em,expira_em FROM \`${banco}\`.recuperacoes_senha WHERE usuario_id=? ORDER BY id`,[id]);
   // Servidor SMTP exclusivamente local: recusa antes de autenticar ou receber
   // destinatário/conteúdo. Nenhuma conexão externa ou e-mail é enviado.
   const smtp=net.createServer(socket=>{socket.end('421 fixture SMTP unavailable\r\n');});
   await new Promise((resolve,reject)=>{smtp.once('error',reject);smtp.listen(0,'127.0.0.1',resolve);});
   let secundario,log='';
   try{
    const probe=net.createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));const porta=probe.address().port;await new Promise(resolve=>probe.close(resolve));
    const origem=`http://127.0.0.1:${porta}`;
    secundario=spawn(process.execPath,['dist/server.js'],{cwd:backendDir,env:{...env,PORT:String(porta),APP_PUBLIC_URL:origem,EMAIL_FROM:'origem@convite.invalid',SMTP_HOST:'127.0.0.1',SMTP_PORT:String(smtp.address().port),SMTP_USER:'fixture',SMTP_PASSWORD:'fixture'},shell:false,stdio:['ignore','pipe','pipe']});
    secundario.stdout.on('data',chunk=>{log=(log+chunk.toString()).slice(-6000);});secundario.stderr.on('data',chunk=>{log=(log+chunk.toString()).slice(-6000);});secundario.once('error',()=>{});
    let pronto=false;
    for(let i=0;i<100;i++){
     if(secundario.exitCode!==null)throw Error('Servidor de falha SMTP encerrou: '+log);
     try{if((await fetch(origem+'/api/v1/ready')).ok){pronto=true;break;}}catch{}
     await new Promise(resolve=>setTimeout(resolve,100));
    }
    assert.ok(pronto,'Servidor de falha SMTP deve iniciar: '+log);
    const resposta=await fetch(origem+'/api/v1/auth/reenviar-confirmacao',{method:'POST',headers:{'Content-Type':'application/json','X-Lex-Request':'1'},body:JSON.stringify({email})});
    assert.equal(resposta.status,200);assert.deepEqual(Object.keys(await resposta.json()),['mensagem']);
     const [depois]=await db.query(`SELECT id,token_hash,usado_em,expira_em FROM \`${banco}\`.recuperacoes_senha WHERE usuario_id=? ORDER BY id`,[id]);
     assert.deepEqual(depois.slice(0,anteriores.length),anteriores);
     assert.equal(depois.length,anteriores.length+1);assert.ok(depois.at(-1).usado_em,'somente a nova tentativa de entrega é invalidada');
    const [[verificacao]]=await db.query(`SELECT COUNT(*) total FROM \`${banco}\`.verificacoes_email WHERE usuario_id=? AND usado_em IS NULL`,[id]);assert.equal(verificacao.total,1);
    const [[conta]]=await db.query(`SELECT email_verificado_em FROM \`${banco}\`.usuarios WHERE id=?`,[id]);assert.equal(conta.email_verificado_em,null);
    await post('/auth/convite/verificar',{token},null);
   }finally{
    if(secundario&&secundario.exitCode===null){const fechado=once(secundario,'close');secundario.kill('SIGTERM');await fechado;}
    await new Promise(resolve=>smtp.close(resolve));
   }
  });
  const documentos=['52998224725','11144477735','39053344705'];
  const criarCliente=async nome=>(await post('/clientes',{tipo:'PF',nome,documento:documentos.shift()},a.cookie,201)).data.id;
  const listaConvites=async()=>((await request('/portal/admin/convites',{cookie:a.cookie})).data);
  await t.test('cliente recebe convite já vinculado, aceita uma vez e acessa somente o portal',async()=>{
   const clienteId=await criarCliente('Cliente do convite');
   const convite=await post('/portal/admin/convites',{clienteId,email:'cliente@convite.invalid'},a.cookie,201);
   const id=convite.data.id,token=tokenLink(convite.data.url);
   assert.equal((await listaConvites()).find(c=>c.id===id).status,'PENDENTE');
   const validacao=await post('/portal/convite/verificar',{token},null);assert.deepEqual(Object.keys(validacao.data),['expiraEm']);
   const ativado=await post('/portal/ativar',{token,nome:'Cliente',senha},null,201);
   assert.equal(ativado.data.usuario.papel,'CLIENTE');assert.ok(ativado.cookie);
   await request('/portal/resumo',{cookie:ativado.cookie});
   await request('/clientes',{cookie:ativado.cookie,expected:403});
   await post('/portal/convite/verificar',{token},null,410);
   await post('/portal/ativar',{token,nome:'Cliente',senha},null,410);
   assert.equal((await listaConvites()).find(c=>c.id===id).status,'ACEITO');
   await post(`/portal/admin/convites/${id}/reenviar`,{},a.cookie,409);
   await request(`/portal/admin/convites/${id}`,{method:'DELETE',cookie:a.cookie,expected:409});
   const login=await post('/auth/login',{email:'cliente@convite.invalid',senha},null);assert.equal(login.data.usuario.papel,'CLIENTE');
  });
  await t.test('convite de cliente expirado pode ser reenviado; links anteriores e cancelados não ativam',async()=>{
   const clienteId=await criarCliente('Cliente pendente');
   const original=await post('/portal/admin/convites',{clienteId,email:'cliente-pendente@convite.invalid'},a.cookie,201);
   const id=original.data.id,primeiro=tokenLink(original.data.url);
   await db.query(`UPDATE \`${banco}\`.convites_clientes SET expira_em=DATE_SUB(NOW(),INTERVAL 1 MINUTE) WHERE id=?`,[id]);
   assert.equal((await listaConvites()).find(c=>c.id===id).status,'EXPIRADO');
   await post('/portal/convite/verificar',{token:primeiro},null,410);
   await post(`/portal/admin/convites/${id}/reenviar`,{},b.cookie,404);
   await request(`/portal/admin/convites/${id}`,{method:'DELETE',cookie:b.cookie,expected:404});
   await post(`/portal/admin/convites/${id}/reenviar`,{},funcionarioCookie,403);
   const novo=await post(`/portal/admin/convites/${id}/reenviar`,{}),segundo=tokenLink(novo.data.url);
   assert.notEqual(primeiro,segundo);
   const list=await listaConvites();assert.equal(list.find(c=>c.id===id).status,'REVOGADO');assert.equal(list.find(c=>c.id===novo.data.id).status,'PENDENTE');
   await post('/portal/ativar',{token:primeiro,nome:'Cliente',senha},null,410);
   await request(`/portal/admin/convites/${novo.data.id}`,{method:'DELETE',cookie:a.cookie});
   await post('/portal/convite/verificar',{token:segundo},null,410);
   await post('/portal/ativar',{token:segundo,nome:'Cliente',senha},null,410);
   await post(`/portal/admin/convites/${novo.data.id}/reenviar`,{},a.cookie,409);
  });
  await t.test('ativação e cancelamento concorrentes não deixam convite reutilizável',async()=>{
   const clienteId=await criarCliente('Cliente concorrente');
   const convite=await post('/portal/admin/convites',{clienteId,email:'concorrente@convite.invalid'},a.cookie,201);
   const corpo={token:tokenLink(convite.data.url),nome:'Cliente concorrente',senha};
   const [ativacao,cancelamento]=await Promise.all([
    fetch(base+'/api/v1/portal/ativar',{method:'POST',headers:{'X-Lex-Request':'1','Content-Type':'application/json'},body:JSON.stringify(corpo)}),
    fetch(base+`/api/v1/portal/admin/convites/${convite.data.id}`,{method:'DELETE',headers:{'X-Lex-Request':'1',Cookie:a.cookie}})
   ]);
   assert.ok([[201,409],[410,200]].some(p=>p[0]===ativacao.status&&p[1]===cancelamento.status));
   await post('/portal/ativar',corpo,null,410);
   const [[contagem]]=await db.query(`SELECT COUNT(*) total FROM \`${banco}\`.usuarios WHERE escritorio_id=? AND cliente_id=?`,[a.escritorioId,clienteId]);
   assert.equal(contagem.total,ativacao.status===201?1:0);
  });
 }finally{
  if(child&&child.exitCode===null){const closed=once(child,'close');child.kill('SIGTERM');await closed;}
  if(usuarioCriado)await db.query(`DROP USER ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)}`);
  if(bancoCriado&&/^lexmanager_teste_[a-f0-9]{12}$/.test(banco))await db.query(`DROP DATABASE \`${banco}\``);
  await db.end();
  const relativo=path.relative(backendDir,privado);
  if(!relativo.startsWith('..')&&!path.isAbsolute(relativo)&&path.basename(privado).startsWith('.integracao-convites-'))fs.rmSync(privado,{recursive:true,force:true});
 }
});
