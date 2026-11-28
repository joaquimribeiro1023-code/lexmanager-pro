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

// A aplicação só recebe credenciais de um banco descartável e não tem provedor
// de e-mail. O proxy e os IPs sintéticos pertencem exclusivamente a esta fixture.
test('autocadastro de clientes: confirmação, aprovação, vínculo e isolamento HTTP/MySQL', {timeout:180000},async t=>{
 const hostUsuario=hostContaTeste();
 const sufixo=randomBytes(6).toString('hex'),banco=`lexmanager_teste_${sufixo}`,usuario=`lex_auto_${sufixo}`;
 assert.match(banco,/^lexmanager_teste_[a-f0-9]{12}$/);
 const privado=fs.mkdtempSync(path.join(backendDir,'.integracao-autocadastro-'));
 const arquivoAdmin=path.join(backendDir,'.env.migracao');
 const migracao=fs.existsSync(arquivoAdmin)?dotenv.parse(fs.readFileSync(arquivoAdmin)):{};
 const config={...conexaoBanco(),...(migracao.DB_USER?{user:migracao.DB_USER,password:migracao.DB_PASSWORD}:{}),database:banco};
 let db,bancoCriado=false,usuarioCriado=false,child,output='';
 try{
  db=await mysql.createConnection({...config,database:undefined});
  const [existente]=await db.execute('SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?',[banco]);
  assert.equal(existente.length,0);
  await db.query(`CREATE DATABASE \`${banco}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);bancoCriado=true;
  await aplicarMigracoes({instalar:true,config,log:()=>{}});
  await db.query(`USE \`${banco}\``);
  await db.query('UPDATE planos SET max_usuarios=100');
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
   EMAIL_FROM:'',RESEND_API_KEY:'',SMTP_HOST:'',SMTP_USER:'',SMTP_PASSWORD:'',MP_ACCESS_TOKEN:'',MP_WEBHOOK_SECRET:'',DATAJUD_API_KEY:'',CLAMSCAN_PATH:'',TRUST_PROXY:'1'};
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
  let requisicao=0;
  const request=async(route,{method='GET',body,cookie,expected=200}={})=>{
   const numero=++requisicao;
   const headers={'X-Lex-Request':'1','X-Forwarded-For':`198.18.${Math.floor(numero/250)}.${numero%250+1}`,
    ...(cookie?{Cookie:cookie}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})};
   const response=await fetch(base+'/api/v1'+route,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
   const data=await response.json();
   if(expected!==null)assert.equal(response.status,expected,`${method} ${route}: ${data.erro||JSON.stringify(data)}`);
   return {status:response.status,data,cookie:response.headers.getSetCookie()[0]?.split(';')[0]};
  };
  const post=(route,body,cookie,expected=200)=>request(route,{method:'POST',body,cookie,expected});
  const tokenLink=(link,chave='token')=>{const url=new URL(link,base);return new URLSearchParams(url.hash.slice(1)).get(chave)||url.searchParams.get(chave);};
  const sha=token=>createHash('sha256').update(token).digest('hex');
  const json=value=>typeof value==='string'?JSON.parse(value):value;
  const senha='Senha-Autocadastro-Fixture-2026!';
  const cpf=numero=>{
   let valor=String(700000000+numero);
   for(let peso=10;peso<=11;peso++){
    const resto=[...valor].reduce((soma,digito,i)=>soma+Number(digito)*(peso-i),0)*10%11;
    valor+=String(resto===10?0:resto);
   }
   return valor;
  };
  const criarAdmin=async(label)=>{
   const email=`admin-${label}@autocadastro.invalid`;
   const cadastro=await post('/auth/cadastro',{nome:'Administrador '+label,nomeEscritorio:'Escritório '+label,email,senha,aceiteTermos:true},null,201);
   await post('/auth/confirmar-codigo',{email,codigo:cadastro.data.codigoDev});
   const login=await post('/auth/login',{email,senha});return {cookie:login.cookie,...login.data.usuario};
  };
  const a=await criarAdmin('a'),b=await criarAdmin('b');
  const [[admin]]=await db.query('SELECT senha_hash FROM usuarios WHERE id=?',[a.id]);
  await db.query("INSERT INTO usuarios(escritorio_id,nome,email,senha_hash,papel,ativo,email_verificado_em) VALUES(?,?,?,?,'ADVOGADO',1,NOW())",[a.escritorioId,'Advogada fixture','advogada@autocadastro.invalid',admin.senha_hash]);
  const advogada=(await post('/auth/login',{email:'advogada@autocadastro.invalid',senha})).cookie;
  const linkA=await post('/aprovacoes/links',{tipo:'CLIENTE'},a.cookie,201);
  const tokenA=tokenLink(linkA.data.url,'escritorio');
  const linkB=await post('/aprovacoes/links',{tipo:'CLIENTE'},b.cookie,201);
  const tokenB=tokenLink(linkB.data.url,'escritorio');
  const pedido=async email=>{
   const [[item]]=await db.query(`SELECT s.*,u.nome,u.email,u.ativo,u.papel,u.cliente_id,u.email_verificado_em
    FROM solicitacoes_acesso s JOIN usuarios u ON u.id=s.usuario_id AND u.escritorio_id=s.escritorio_id WHERE u.email=?`,[email]);
   assert.ok(item,'Cadastro deve criar uma solicitação: '+email);return item;
  };
  let sequencia=0;
  const inscrever=async(label,extras={})=>{
   const numero=++sequencia;
   const body={token:tokenA,nome:'Cliente '+label,email:`${label}@autocadastro.invalid`,senha,tipo:'PF',documento:cpf(numero),aceiteTermos:true,...extras};
   const resultado=await post('/auth/cadastro-cliente',body,null,201);
   assert.equal(resultado.cookie,undefined,'Cadastrar não pode abrir uma sessão.');
   return {...resultado,body,pedido:await pedido(body.email.trim().toLowerCase())};
  };
  const confirmar=async inscricao=>{
   const resultado=await post('/auth/verificar-email',{token:tokenLink(inscricao.data.linkDev)});
   assert.equal(resultado.data.aguardandoAprovacao,true);
   assert.equal(resultado.cookie,undefined,'Confirmar o e-mail não pode abrir uma sessão.');
   return resultado;
  };
  const decidir=(inscricao,body,expected=200,cookie=a.cookie)=>post(`/aprovacoes/${inscricao.pedido.id}/decidir`,{decisao:'APROVAR',...body},cookie,expected);
  const criarFicha=async(office,documento,nome='Ficha existente',tipo='PF')=>{
   const [cliente]=await db.query('INSERT INTO clientes(escritorio_id,tipo,nome,documento) VALUES(?,?,?,?)',[office,tipo,nome,documento]);return cliente.insertId;
  };
  let principal,clientePrincipal,cookiePrincipal;

  await t.test('somente ADMIN gera link público do próprio escritório, reutilizável por 365 dias',async()=>{
   const url=new URL(linkA.data.url,base);
   assert.equal(url.pathname,'/cadastro-cliente.html');assert.equal(url.search,'');assert.match(tokenA,/^[a-f0-9]{64}$/);
   const [[link]]=await db.query('SELECT escritorio_id,tipo,reutilizavel,usado_em,TIMESTAMPDIFF(SECOND,NOW(),expira_em) segundos FROM convites_cadastro WHERE token_hash=?',[sha(tokenA)]);
   assert.equal(link.escritorio_id,a.escritorioId);assert.equal(link.tipo,'CLIENTE');assert.equal(link.reutilizavel,1);assert.equal(link.usado_em,null);
   assert.ok(link.segundos>364*86400&&link.segundos<=365*86400);
   const verificacao=await post('/auth/cadastro-cliente/verificar',{token:tokenA});
   assert.deepEqual(verificacao.data.escritorio,{nome:'Escritório a'});assert.ok(verificacao.data.expiraEm);
   assert.equal(verificacao.cookie,undefined);assert.equal(verificacao.data.escritorio.id,undefined);
   await post('/aprovacoes/links',{tipo:'CLIENTE'},null,401);
   await post('/aprovacoes/links',{tipo:'CLIENTE'},advogada,403);
   await post('/aprovacoes/links',{tipo:'CLIENTE',escritorioId:b.escritorioId},a.cookie,400);
  });

  await t.test('cadastro anterior à ficha jurídica fica inativo e não recebe acesso antes das duas etapas',async()=>{
   principal=await inscrever('principal',{nome:'  Cliente principal  ',email:'  PRINCIPAL@AUTOCADASTRO.INVALID  ',documento:'529.982.247-25',telefone:'  (11) 99999-0000  '});
   const p=principal.pedido;assert.equal(p.escritorio_id,a.escritorioId);assert.equal(p.tipo,'CLIENTE');assert.equal(p.status,'PENDENTE');
   assert.equal(p.ativo,0);assert.equal(p.papel,'CLIENTE');assert.equal(p.cliente_id,null);assert.equal(p.email_verificado_em,null);
   assert.equal(p.nome,'Cliente principal');assert.equal(p.email,'principal@autocadastro.invalid');
   assert.deepEqual(json(p.dados_cliente),{tipo:'PF',documento:'52998224725',telefone:'(11) 99999-0000'});
   const [[fichas]]=await db.query('SELECT COUNT(*) total FROM clientes WHERE escritorio_id=?',[a.escritorioId]);assert.equal(fichas.total,0);
   await post('/auth/login',{email:p.email,senha},null,403);
   await request('/portal/resumo',{expected:401});
   await decidir(principal,{criarCliente:true},409);
   const lista=(await request('/aprovacoes',{cookie:a.cookie})).data;
   const item=lista.find(s=>s.id===p.id);assert.ok(item);assert.deepEqual(json(item.dados_cliente),json(p.dados_cliente));assert.equal(item.cliente_sugerido,null);
   assert.ok(!(await request('/aprovacoes',{cookie:b.cookie})).data.some(s=>s.id===p.id));
   await decidir(principal,{criarCliente:true},404,b.cookie);
   await decidir(principal,{criarCliente:true},403,advogada);
   await confirmar(principal);
   const apos=await pedido(p.email);assert.ok(apos.email_verificado_em);assert.equal(apos.ativo,0);assert.equal(apos.status,'PENDENTE');assert.equal(apos.cliente_id,null);
   await post('/auth/login',{email:p.email,senha},null,403);
   await request('/portal/resumo',{expected:401});
  });

  await t.test('aprovação cria ficha normalizada e login libera somente os dados do cliente no escritório',async()=>{
   const aprovada=await decidir(principal,{criarCliente:true});assert.equal(aprovada.data.linkDev,undefined);
   const p=await pedido(principal.pedido.email);clientePrincipal=p.cliente_id;
   assert.equal(p.status,'APROVADO');assert.equal(p.ativo,1);assert.equal(p.papel,'CLIENTE');assert.ok(clientePrincipal);
   const [[ficha]]=await db.query('SELECT nome,documento,email,telefone,tipo,escritorio_id FROM clientes WHERE id=?',[clientePrincipal]);
   assert.deepEqual(ficha,{nome:'Cliente principal',documento:'52998224725',email:principal.pedido.email,telefone:'(11) 99999-0000',tipo:'PF',escritorio_id:a.escritorioId});
   const login=await post('/auth/login',{email:principal.pedido.email,senha});cookiePrincipal=login.cookie;assert.ok(cookiePrincipal);assert.equal(login.data.usuario.papel,'CLIENTE');
   const outroA=await criarFicha(a.escritorioId,cpf(100),'Outro cliente A');
   const outroB=await criarFicha(b.escritorioId,'52998224725','Mesmo documento em outro escritório');
   const processo=async(office,clienteId,responsavel,titulo,sigilo=0)=>{
    const [p]=await db.query("INSERT INTO processos(escritorio_id,cliente_id,responsavel_id,numero,titulo,situacao,sigilo) VALUES(?,?,?,?,?,'ATIVO',?)",[office,clienteId,responsavel,'PROCESSO-'+titulo,titulo,sigilo]);return p.insertId;
   };
   const proprio=await processo(a.escritorioId,clientePrincipal,a.id,'Próprio');
   const alheio=await processo(a.escritorioId,outroA,a.id,'Alheio');
   const estrangeiro=await processo(b.escritorioId,outroB,b.id,'Outro escritório');
   const sigiloso=await processo(a.escritorioId,clientePrincipal,a.id,'Sigiloso',1);
   const resumo=(await request('/portal/resumo',{cookie:cookiePrincipal})).data;
   assert.deepEqual(resumo.processos.map(p=>p.id),[proprio]);
   await request(`/portal/processos/${proprio}`,{cookie:cookiePrincipal});
   for(const id of [alheio,estrangeiro,sigiloso])await request(`/portal/processos/${id}`,{cookie:cookiePrincipal,expected:404});
   for(const rota of ['/clientes','/processos','/dashboard','/usuarios','/aprovacoes'])await request(rota,{cookie:cookiePrincipal,expected:403});
   await post('/aprovacoes/links',{tipo:'CLIENTE'},cookiePrincipal,403);
  });

  await t.test('link admite cadastros paralelos distintos sem consumir o token',async()=>{
   const [um,dois]=await Promise.all([inscrever('paralelo-a'),inscrever('paralelo-b',{token:tokenA})]);
   assert.notEqual(um.pedido.usuario_id,dois.pedido.usuario_id);
   assert.equal(um.pedido.ativo,0);assert.equal(dois.pedido.ativo,0);
   const [[link]]=await db.query('SELECT usado_em,reutilizavel FROM convites_cadastro WHERE token_hash=?',[sha(tokenA)]);
   assert.equal(link.usado_em,null);assert.equal(link.reutilizavel,1);
   await post('/auth/cadastro-cliente/verificar',{token:tokenA});
  });

   await t.test('reenvio pendente respeita cooldown, preserva link entregue e confirmação concorrente consome todos',async()=>{
   const existente=await criarFicha(a.escritorioId,'12ABC34501DE35','Pessoa jurídica existente','PJ');
   const inscricao=await inscrever('vincular',{tipo:'PJ',documento:'12.abc.345/01de-35'});
    const imediato=await post('/auth/reenviar-confirmacao',{email:inscricao.body.email});assert.deepEqual(Object.keys(imediato.data),['mensagem']);
    await db.query('UPDATE verificacoes_email SET criado_em=DATE_SUB(NOW(),INTERVAL 3 MINUTE) WHERE usuario_id=?',[inscricao.pedido.usuario_id]);
   const reenviado=await post('/auth/reenviar-confirmacao',{email:inscricao.body.email});
   const inexistente=await post('/auth/reenviar-confirmacao',{email:'inexistente@autocadastro.invalid'});
   assert.equal(reenviado.data.mensagem,inexistente.data.mensagem);assert.deepEqual(Object.keys(inexistente.data),['mensagem']);
   assert.ok(reenviado.data.linkDev);assert.equal(reenviado.cookie,undefined);
    const [[anterior]]=await db.query('SELECT usado_em FROM verificacoes_email WHERE token_hash=?',[sha(tokenLink(inscricao.data.linkDev))]);assert.equal(anterior.usado_em,null);
   const token=tokenLink(reenviado.data.linkDev);
   const confirmacoes=await Promise.all([post('/auth/verificar-email',{token},null,null),post('/auth/verificar-email',{token},null,null)]);
   assert.deepEqual(confirmacoes.map(r=>r.status).sort(),[200,410]);
   assert.equal(confirmacoes.find(r=>r.status===200).data.aguardandoAprovacao,true);
   assert.ok(confirmacoes.every(r=>!r.cookie));
    await post('/auth/verificar-email',{token:tokenLink(inscricao.data.linkDev)},null,410);
   const item=(await request('/aprovacoes',{cookie:a.cookie})).data.find(p=>p.id===inscricao.pedido.id);
   assert.equal(item.cliente_sugerido.id,existente);assert.equal(json(item.dados_cliente).documento,'12ABC34501DE35');
   await decidir(inscricao,{criarCliente:true},409);
   await decidir(inscricao,{clienteId:existente});
   const p=await pedido(inscricao.body.email);assert.equal(p.cliente_id,existente);assert.equal(p.papel,'CLIENTE');assert.equal(p.ativo,1);
   const login=await post('/auth/login',{email:inscricao.body.email,senha});assert.equal(login.data.usuario.papel,'CLIENTE');
   const resumo=(await request('/portal/resumo',{cookie:login.cookie})).data;assert.deepEqual(resumo.processos,[]);
  });

  await t.test('e-mail duplicado recebe resposta genérica e corrida insere uma só conta e um pedido',async()=>{
   const duplicado=await post('/auth/cadastro-cliente',{...principal.body,token:tokenB},null,201);
   assert.equal(duplicado.data.mensagem,principal.data.mensagem);assert.deepEqual(Object.keys(duplicado.data),['mensagem']);assert.equal(duplicado.cookie,undefined);
   const body={token:tokenA,nome:'Concorrência de e-mail',email:'email-concorrente@autocadastro.invalid',senha,tipo:'PF',documento:cpf(150),aceiteTermos:true};
   const respostas=await Promise.all([post('/auth/cadastro-cliente',body,null,201),post('/auth/cadastro-cliente',body,null,201)]);
   assert.equal(respostas[0].data.mensagem,respostas[1].data.mensagem);assert.equal(respostas.filter(r=>r.data.linkDev).length,1);
   const [[contas]]=await db.query('SELECT COUNT(*) total FROM usuarios WHERE email=?',[body.email]);assert.equal(contas.total,1);
   const p=await pedido(body.email);assert.equal(p.escritorio_id,a.escritorioId);assert.equal(p.ativo,0);
   const [[pedidos]]=await db.query('SELECT COUNT(*) total FROM solicitacoes_acesso WHERE usuario_id=?',[p.usuario_id]);assert.equal(pedidos.total,1);
  });

  await t.test('documento desativado e vínculo com conta ativa bloqueiam duplicação da ficha',async()=>{
   const documento=cpf(170),inativo=await criarFicha(a.escritorioId,documento,'Ficha desativada');
   await db.query('UPDATE clientes SET ativo=0 WHERE id=?',[inativo]);
   const inscricao=await inscrever('ficha-inativa',{documento});await confirmar(inscricao);
   await decidir(inscricao,{criarCliente:true},409);
   await decidir(inscricao,{clienteId:inativo},400);
   const duplicada=await inscrever('ficha-ja-vinculada',{documento:'52998224725'});await confirmar(duplicada);
   await decidir(duplicada,{clienteId:clientePrincipal},409);
   const p=await pedido(duplicada.body.email);assert.equal(p.ativo,0);assert.equal(p.cliente_id,null);assert.equal(p.status,'PENDENTE');
   const [[total]]=await db.query('SELECT COUNT(*) total FROM clientes WHERE escritorio_id=? AND documento=?',[a.escritorioId,documento]);assert.equal(total.total,1);
  });

  await t.test('recusar impede login, confirmação e reenvio, e nenhuma ficha é criada',async()=>{
   const inscricao=await inscrever('recusado');
   await decidir(inscricao,{decisao:'RECUSAR'});
   await post('/auth/verificar-email',{token:tokenLink(inscricao.data.linkDev)},null,410);
   const reenvio=await post('/auth/reenviar-confirmacao',{email:inscricao.body.email});assert.deepEqual(Object.keys(reenvio.data),['mensagem']);
   await post('/auth/login',{email:inscricao.body.email,senha},null,403);
   await decidir(inscricao,{criarCliente:true},409);
   const p=await pedido(inscricao.body.email);assert.equal(p.status,'RECUSADO');assert.equal(p.ativo,0);assert.equal(p.cliente_id,null);
   const [[fichas]]=await db.query('SELECT COUNT(*) total FROM clientes WHERE escritorio_id=? AND documento=?',[a.escritorioId,inscricao.body.documento]);assert.equal(fichas.total,0);
  });

  await t.test('campos privilegiados, documento inválido e ficha de outro escritório não concedem acesso',async()=>{
   const body={token:tokenA,nome:'Tentativa inválida',email:'invalido@autocadastro.invalid',senha,tipo:'PF',documento:cpf(200),aceiteTermos:true};
   for(const extra of [{papel:'ADMIN'},{clienteId:clientePrincipal},{escritorioId:b.escritorioId},{ativo:true},{aceiteTermos:false},{documento:'11111111111'}]){
    await post('/auth/cadastro-cliente',{...body,...extra},null,400);
   }
   const [[invalido]]=await db.query('SELECT COUNT(*) total FROM usuarios WHERE email=?',[body.email]);assert.equal(invalido.total,0);
   const estrangeiro=await criarFicha(b.escritorioId,cpf(201),'Ficha exclusiva B');
   const inscricao=await inscrever('isolamento-vinculo',{documento:cpf(201)});await confirmar(inscricao);
   const item=(await request('/aprovacoes',{cookie:a.cookie})).data.find(p=>p.id===inscricao.pedido.id);assert.equal(item.cliente_sugerido,null);
   await decidir(inscricao,{clienteId:estrangeiro},400);
   await decidir(inscricao,{clienteId:estrangeiro},404,b.cookie);
   await decidir(inscricao,{criarCliente:true,clienteId:clientePrincipal},400);
   const p=await pedido(inscricao.body.email);assert.equal(p.ativo,0);assert.equal(p.cliente_id,null);assert.equal(p.papel,'CLIENTE');
  });

  await t.test('aprovações concorrentes criam uma ficha e registram uma só decisão',async()=>{
   const inscricao=await inscrever('aprovar-concorrente');await confirmar(inscricao);
   const respostas=await Promise.all([decidir(inscricao,{criarCliente:true},null),decidir(inscricao,{criarCliente:true},null)]);
   assert.deepEqual(respostas.map(r=>r.status).sort(),[200,409]);
   const p=await pedido(inscricao.body.email);assert.equal(p.status,'APROVADO');assert.equal(p.ativo,1);assert.ok(p.cliente_id);
   const [[fichas]]=await db.query('SELECT COUNT(*) total FROM clientes WHERE escritorio_id=? AND documento=?',[a.escritorioId,inscricao.body.documento]);assert.equal(fichas.total,1);
   const [[auditorias]]=await db.query("SELECT COUNT(*) total FROM auditoria WHERE escritorio_id=? AND entidade='usuarios' AND entidade_id=? AND acao='APROVAR_ACESSO'",[a.escritorioId,p.usuario_id]);assert.equal(auditorias.total,1);
   await post('/auth/login',{email:inscricao.body.email,senha});
  });

  await t.test('links inválidos, expirados, legados e de funcionário não servem para autocadastro',async()=>{
   const legado=randomBytes(32).toString('hex'),expirado=randomBytes(32).toString('hex');
   await db.query("INSERT INTO convites_cadastro(escritorio_id,criado_por,tipo,token_hash,expira_em) VALUES(?,?,'CLIENTE',?,DATE_ADD(NOW(),INTERVAL 48 HOUR))",[a.escritorioId,a.id,sha(legado)]);
   await db.query("INSERT INTO convites_cadastro(escritorio_id,criado_por,tipo,token_hash,expira_em,reutilizavel) VALUES(?,?,'CLIENTE',?,DATE_SUB(NOW(),INTERVAL 1 SECOND),1)",[a.escritorioId,a.id,sha(expirado)]);
   const funcionario=await post('/aprovacoes/links',{tipo:'FUNCIONARIO'},a.cookie,201);
   for(const token of [randomBytes(32).toString('hex'),legado,expirado,tokenLink(funcionario.data.url)]){
    await post('/auth/cadastro-cliente/verificar',{token},null,410);
    await post('/auth/cadastro-cliente',{token,nome:'Link inválido',email:'link-invalido@autocadastro.invalid',senha,tipo:'PF',documento:cpf(230),aceiteTermos:true},null,410);
   }
   await post('/auth/cadastro-cliente/verificar',{token:'invalido'},null,400);
   await post('/auth/solicitar-acesso',{token:legado,nome:'Legado',email:'legado@autocadastro.invalid',senha},null,410);
   const [[conta]]=await db.query("SELECT COUNT(*) total FROM usuarios WHERE email IN ('link-invalido@autocadastro.invalid','legado@autocadastro.invalid')");assert.equal(conta.total,0);
   await post('/auth/cadastro-cliente/verificar',{token:tokenA});
  });
 }finally{
  if(child&&child.exitCode===null){const fechado=once(child,'close');child.kill('SIGTERM');await fechado;}
  if(db){
   if(usuarioCriado)await db.query(`DROP USER ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)}`);
   if(bancoCriado&&/^lexmanager_teste_[a-f0-9]{12}$/.test(banco))await db.query(`DROP DATABASE \`${banco}\``);
   await db.end();
  }
  const relativo=path.relative(backendDir,privado);
  if(!relativo.startsWith('..')&&!path.isAbsolute(relativo)&&path.basename(privado).startsWith('.integracao-autocadastro-'))fs.rmSync(privado,{recursive:true,force:true});
 }
});
