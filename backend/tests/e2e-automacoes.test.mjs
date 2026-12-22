import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import {backendDir,conexaoBanco} from '../scripts/lib/ambiente.mjs';
import {aplicarMigracoes} from '../scripts/migrar.mjs';
import {hostContaTeste} from './helpers/mysql-fixture.mjs';

// Automações (21/12/2026): tela/API só do administrador, validação, isolamento entre escritórios,
// e as quatro regras rodando no MySQL real e descartável com um "enviador" de e-mail falso
// (nenhum e-mail sai). O servidor de teste usa conta MySQL só com SELECT/INSERT/UPDATE/DELETE.
test('automações com MySQL dedicado',{timeout:240000},async t=>{
 const hostUsuario=hostContaTeste();
 // O .env local pode ter o interruptor de testes ligado; aqui vale o comportamento padrão.
 process.env.AUTOMACOES_IGNORAR_ASSINATURA='false';
 const token=randomBytes(6).toString('hex');
 const banco=`lexmanager_teste_${token}`,usuario=`lex_aut_${token}`;
 assert.match(banco,/^lexmanager_teste_[a-f0-9]{12}$/);
 const privado=fs.mkdtempSync(path.join(backendDir,'.integracao-aut-'));
 const migrationEnv=path.join(backendDir,'.env.migracao');
 const adminEnv=fs.existsSync(migrationEnv)?dotenv.parse(fs.readFileSync(migrationEnv)):{};
 const config={...conexaoBanco(),...(adminEnv.DB_USER?{user:adminEnv.DB_USER,password:adminEnv.DB_PASSWORD}:{}),database:banco};
 const admin=await mysql.createConnection({...config,database:undefined});
 let criouBanco=false,criouUsuario=false,child,output='';
 try{
  const [existe]=await admin.execute('SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?',[banco]);
  assert.equal(existe.length,0);
  await admin.query(`CREATE DATABASE \`${banco}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);criouBanco=true;
  await aplicarMigracoes({instalar:true,config,log:()=>{}});
  // A migração nova pode ser repetida sem efeito.
  await admin.query(`DELETE FROM \`${banco}\`.esquema_migracoes WHERE arquivo='migracao_automacoes_2026_12_21.sql'`);
  await aplicarMigracoes({arquivos:['migracao_automacoes_2026_12_21.sql'],config,log:()=>{}});
  const password=randomBytes(32).toString('hex');
  await admin.query(`CREATE USER ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)} IDENTIFIED BY ${mysql.escape(password)}`);criouUsuario=true;
  await admin.query(`GRANT SELECT,INSERT,UPDATE,DELETE ON \`${banco}\`.* TO ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)}`);
  const probe=net.createServer();await new Promise((r,j)=>{probe.once('error',j);probe.listen(0,'127.0.0.1',r);});
  const port=probe.address().port;await new Promise(r=>probe.close(r));
  const base=`http://127.0.0.1:${port}`;
  const envFile=path.join(privado,'.env');fs.writeFileSync(envFile,'# ambiente dedicado\n');
  const env={...process.env,NODE_ENV:'development',DOTENV_CONFIG_PATH:envFile,PORT:String(port),APP_PUBLIC_URL:base,
   DB_HOST:config.host,DB_PORT:String(config.port),DB_NAME:banco,DB_USER:usuario,DB_PASSWORD:password,
   JWT_SECRET:randomBytes(48).toString('hex'),MFA_ENCRYPTION_KEY:randomBytes(32).toString('hex'),DEV_AUTO_VERIFY_EMAIL:'false',CADASTRO_ESCRITORIO_SEM_EMAIL:'false',
   STORAGE_DIR:path.join(privado,'documentos'),NOTIFICACOES_ATIVAS:'false',DJEN_SINCRONIZACAO_ATIVA:'false',AUTOMACOES_ATIVAS:'false',COBRANCA_CONCILIACAO_ATIVA:'false',
   EMAIL_FROM:'',RESEND_API_KEY:'',SMTP_HOST:'',SMTP_USER:'',SMTP_PASSWORD:'',MP_ACCESS_TOKEN:'',MP_WEBHOOK_SECRET:'',DATAJUD_API_KEY:'',CLAMSCAN_PATH:'',TRUST_PROXY:'0'};
  for(const k of Object.keys(env))if(k.endsWith('_FILE'))delete env[k];
  child=spawn(process.execPath,['dist/server.js'],{cwd:backendDir,env,shell:false,stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',c=>{output=(output+c).slice(-8000);});child.stderr.on('data',c=>{output=(output+c).slice(-8000);});child.once('error',()=>{});
  let pronto=false;
  for(let i=0;i<80;i++){if(child.exitCode!==null)throw Error('Servidor encerrou: '+output);try{if((await fetch(base+'/api/v1/ready')).status===200){pronto=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}
  assert.ok(pronto,'Servidor deve ficar pronto (esquema completo): '+output);
  const req=async(rota,{method='GET',body,cookie,esperado=200}={})=>{
   const headers={'X-Lex-Request':'1',...(cookie?{Cookie:cookie}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{})};
   const r=await fetch(base+'/api/v1'+rota,{method,headers,body:body!==undefined?JSON.stringify(body):undefined});
   const texto=await r.text();let data;try{data=JSON.parse(texto);}catch{data=texto;}
   assert.equal(r.status,esperado,`${method} ${rota}: esperado ${esperado}, veio ${r.status} ${data?.erro||''}`);
   return {data,cookie:r.headers.getSetCookie()[0]?.split(';')[0]};
  };
  const q=async(sql,params=[])=>(await admin.query(sql.replaceAll('§',`\`${banco}\``),params))[0];
  const senha='Senha-Automacoes-2026!';
  const criarEscritorio=async rotulo=>{
   const email=`admin-${rotulo}@aut.invalid`;
   const c=await req('/auth/cadastro',{method:'POST',esperado:201,body:{nome:'Admin '+rotulo,nomeEscritorio:'Escritório '+rotulo,email,senha,aceiteTermos:true}});
   await req('/auth/confirmar-codigo',{method:'POST',body:{email,codigo:c.data.codigoDev}});
   const l=await req('/auth/login',{method:'POST',body:{email,senha}});return {cookie:l.cookie,email,...l.data.usuario};
  };
  const a=await criarEscritorio('a'),b=await criarEscritorio('b');
  await q("UPDATE §.planos SET max_usuarios=10,max_processos_ativos=100");
  const hash=await bcrypt.hash(senha,4);
  await q('INSERT INTO §.usuarios(escritorio_id,nome,email,senha_hash,papel,ativo,email_verificado_em) VALUES(?,?,?,?,?,1,NOW())',[a.escritorioId,'Advogada Teste','adv@aut.invalid',hash,'ADVOGADO']);
  const adv={cookie:(await req('/auth/login',{method:'POST',body:{email:'adv@aut.invalid',senha}})).cookie,id:(await q("SELECT id FROM §.usuarios WHERE email='adv@aut.invalid'"))[0].id};

  await t.test('tela e API: só administrador, padrões, validação e isolamento',async()=>{
   await req('/automacoes',{cookie:adv.cookie,esperado:403});
   await req('/automacoes/CLIENTE_NOVO_TAREFAS',{method:'PUT',cookie:adv.cookie,esperado:403,body:{ativo:true,config:{}}});
   const r=(await req('/automacoes',{cookie:a.cookie})).data;
   assert.equal(r.itens.length,18);assert.ok(r.itens.every(i=>!i.ativo));assert.equal(r.emailConfigurado,false);
   assert.equal(r.itens.find(i=>i.tipo==='PROCESSO_PARADO_TAREFA').config.dias,60);
   assert.deepEqual(r.equipe.map(u=>u.nome).sort(),['Admin a','Advogada Teste']);
   await req('/automacoes/NAO_EXISTE',{method:'PUT',cookie:a.cookie,esperado:400,body:{ativo:true,config:{}}});
   await req('/automacoes/PROCESSO_PARADO_TAREFA',{method:'PUT',cookie:a.cookie,esperado:400,body:{ativo:true,config:{dias:5}}});
   await req('/automacoes/PROCESSO_PARADO_TAREFA',{method:'PUT',cookie:a.cookie,esperado:400,body:{ativo:true,config:{dias:30,sql:'x'}}});
   await req('/automacoes/PROCESSO_PARADO_TAREFA',{method:'PUT',cookie:a.cookie,esperado:400,body:{ativo:'sim',config:{}}});
   await req('/automacoes/PROCESSO_PARADO_TAREFA',{method:'PUT',cookie:a.cookie,esperado:400,body:{ativo:true,config:{responsavel_id:b.id}}});
   const ligou=(await req('/automacoes/CLIENTE_NOVO_TAREFAS',{method:'PUT',cookie:a.cookie,body:{ativo:true,config:{tarefas:['Coletar RG','Assinar procuração'],prazo_dias:3,responsavel_id:adv.id}}})).data;
   assert.match(ligou.mensagem,/ligada/);
   const [g1]=await q("SELECT ativado_em,config FROM §.automacoes WHERE escritorio_id=? AND tipo='CLIENTE_NOVO_TAREFAS'",[a.escritorioId]);
   assert.ok(g1.ativado_em);assert.deepEqual(JSON.parse(g1.config).tarefas,['Coletar RG','Assinar procuração']);
   // Salvar de novo (já ligada) não muda o início; desligar e ligar recomeça a contar.
   await q("UPDATE §.automacoes SET ativado_em=DATE_SUB(NOW(),INTERVAL 1 DAY) WHERE escritorio_id=?",[a.escritorioId]);
   await req('/automacoes/CLIENTE_NOVO_TAREFAS',{method:'PUT',cookie:a.cookie,body:{ativo:true,config:{tarefas:['Coletar RG','Assinar procuração'],prazo_dias:3,responsavel_id:adv.id}}});
   const [g2]=await q("SELECT ativado_em<DATE_SUB(NOW(),INTERVAL 1 HOUR) antigo FROM §.automacoes WHERE escritorio_id=? AND tipo='CLIENTE_NOVO_TAREFAS'",[a.escritorioId]);
   assert.equal(Number(g2.antigo),1);
   await req('/automacoes/CLIENTE_NOVO_TAREFAS',{method:'PUT',cookie:a.cookie,body:{ativo:false,config:{tarefas:['Coletar RG','Assinar procuração'],prazo_dias:3,responsavel_id:adv.id}}});
   await req('/automacoes/CLIENTE_NOVO_TAREFAS',{method:'PUT',cookie:a.cookie,body:{ativo:true,config:{tarefas:['Coletar RG','Assinar procuração'],prazo_dias:3,responsavel_id:adv.id}}});
   const [g3]=await q("SELECT ativado_em>=DATE_SUB(NOW(),INTERVAL 1 MINUTE) novo FROM §.automacoes WHERE escritorio_id=? AND tipo='CLIENTE_NOVO_TAREFAS'",[a.escritorioId]);
   assert.equal(Number(g3.novo),1);
   assert.ok((await req('/automacoes',{cookie:b.cookie})).data.itens.every(i=>!i.ativo),'outro escritório não vê as regras de A');
   const aud=await q("SELECT acao,detalhes FROM §.auditoria WHERE escritorio_id=? AND entidade='automacoes'",[a.escritorioId]);
   assert.equal(aud.length,4);assert.ok(aud.every(x=>x.acao==='ATUALIZAR_AUTOMACAO'));
  });

  await t.test('cliente novo: "Executar agora" cria as tarefas uma única vez',async()=>{
   await q("UPDATE §.automacoes SET ativado_em=DATE_SUB(NOW(),INTERVAL 5 SECOND) WHERE escritorio_id=?",[a.escritorioId]);
   await req('/clientes',{method:'POST',cookie:a.cookie,esperado:201,body:{tipo:'PF',nome:'Cliente Novo',documento:'52998224725'}});
   const r=(await req('/automacoes/executar',{method:'POST',cookie:a.cookie})).data;
   assert.match(r.mensagem,/1 cliente\(s\) com tarefas criadas/);
   const tarefas=await q('SELECT titulo,responsavel_id,data_entrega FROM §.tarefas WHERE escritorio_id=? ORDER BY id',[a.escritorioId]);
   assert.deepEqual(tarefas.map(x=>x.titulo),['Coletar RG — Cliente Novo','Assinar procuração — Cliente Novo']);
   assert.ok(tarefas.every(x=>x.responsavel_id===adv.id));
   await req('/automacoes/executar',{method:'POST',cookie:a.cookie,esperado:429});
   const h=(await req('/automacoes/historico',{cookie:a.cookie})).data.itens;
   assert.equal(h.length,1);assert.equal(h[0].tipo,'CLIENTE_NOVO_TAREFAS');assert.equal(h[0].situacao,'OK');
   assert.equal((await req('/automacoes/historico',{cookie:b.cookie})).data.itens.length,0);
   const lista=(await req('/automacoes',{cookie:a.cookie})).data.itens.find(i=>i.tipo==='CLIENTE_NOVO_TAREFAS');
   assert.equal(lista.total_execucoes,1);assert.match(lista.ultimo_resultado,/1 cliente/);
  });

  // As demais regras rodam no próprio processo do teste, com data e e-mail controlados.
  process.env.DB_HOST=config.host;process.env.DB_PORT=String(config.port);process.env.DB_NAME=banco;process.env.DB_USER=usuario;process.env.DB_PASSWORD=password;
  process.env.DB_SSL=config.ssl?'true':'false';
  const {executarComTrava}=await import('../dist/services/automacoes.js');
  const {pool}=await import('../dist/config/database.js');
  const enviados=[];let falharPara=null;
  const deps=(extra={})=>({enviar:async(destino,assunto,texto)=>{if(destino===falharPara)throw Error('caixa cheia');enviados.push({destino,assunto,texto});},agora:new Date(),baseUrl:base,emailOk:true,ignorarHorario:true,...extra});
  const ligar=async(tipo,cfg)=>req('/automacoes/'+tipo,{method:'PUT',cookie:a.cookie,body:{ativo:true,config:cfg}});
  try{
   await t.test('processo parado: tarefa para o responsável, sem repetir no mesmo período',async()=>{
    const cliente=(await q('SELECT id FROM §.clientes WHERE escritorio_id=? LIMIT 1',[a.escritorioId]))[0].id;
    // Processos antigos entram direto no banco (a auditoria não aceita datas retroativas, por desenho).
    const criar=async(numero,situacao,dias)=>(await q('INSERT INTO §.processos(escritorio_id,numero,titulo,cliente_id,responsavel_id,situacao,criado_em) VALUES(?,?,?,?,?,?,DATE_SUB(NOW(),INTERVAL ? DAY))',[a.escritorioId,numero,'Ação '+numero,cliente,adv.id,situacao,dias])).insertId;
    await criar('2000001-11.2026.8.26.0100','ATIVO',40);await criar('2000002-22.2026.8.26.0100','ATIVO',0);await criar('2000003-33.2026.8.26.0100','ENCERRADO',40);
    // Compromisso recente conta como movimentação: este processo antigo não entra agora.
    const mexido=await criar('2000004-44.2026.8.26.0100','ATIVO',40);
    await q("INSERT INTO §.agenda(escritorio_id,titulo,tipo,inicio,processo_id) VALUES(?,'Audiência','AUDIENCIA',NOW(),?)",[a.escritorioId,mexido]);
    await ligar('PROCESSO_PARADO_TAREFA',{dias:30,prazo_dias:2});
    const r1=await executarComTrava(a.escritorioId,deps());
    assert.equal(r1.find(x=>x.tipo==='PROCESSO_PARADO_TAREFA').resultado.feitas,1);
    const revisoes=async()=>q("SELECT titulo,descricao,responsavel_id FROM §.tarefas WHERE titulo LIKE 'Revisar processo parado%' ORDER BY id");
    const [tarefa]=await revisoes();
    assert.equal(tarefa.titulo,'Revisar processo parado: 2000001-11.2026.8.26.0100','só o parado; o encerrado e o com compromisso recente ficam de fora');
    assert.equal(tarefa.responsavel_id,adv.id);assert.match(tarefa.descricao,/40 dias/);
    assert.equal((await executarComTrava(a.escritorioId,deps())).find(x=>x.tipo==='PROCESSO_PARADO_TAREFA').resultado.feitas,0,'mesmo período: não repete');
    // 30 dias depois: o parado ganha nova tarefa (70 dias) e os que pararam desde hoje entram (30 dias).
    const daqui30=new Date(Date.now()+30*86400000);
    assert.equal((await executarComTrava(a.escritorioId,deps({agora:daqui30}))).find(x=>x.tipo==='PROCESSO_PARADO_TAREFA').resultado.feitas,3);
    const titulos=(await revisoes()).map(x=>x.titulo);
    assert.equal(titulos.filter(x=>x.includes('2000001')).length,2);
    assert.ok(titulos.some(x=>x.includes('2000004'))&&titulos.some(x=>x.includes('2000002')));
    assert.ok(!titulos.some(x=>x.includes('2000003')),'processo encerrado nunca entra');
   });

   await t.test('publicação nova: aviso no sistema e e-mail ao responsável e aos administradores, sem texto nem cliente',async()=>{
    await ligar('PUBLICACAO_AVISAR_RESPONSAVEL',{avisar_admin_sem_processo:true});
    const processo=(await q("SELECT id FROM §.processos WHERE numero='2000001-11.2026.8.26.0100'"))[0].id;
    const pub=(djen,proc,antiga=false)=>q(`INSERT INTO §.publicacoes(escritorio_id,djen_id,data_disponibilizacao,sigla_tribunal,tipo_comunicacao,numero_processo,numero_processo_mascara,processo_id,partes,texto,criado_em)
     VALUES(?,?,CURDATE(),'TJSP','Intimação',?,?,?,'CLIENTE SECRETO (ativo)','Texto sigiloso da intimação',${antiga?'DATE_SUB(NOW(),INTERVAL 2 DAY)':'NOW()'})`,[a.escritorioId,djen,'9'.repeat(20),'9999999-99.2026.8.26.0100',proc]);
    await pub(1,processo);await pub(2,null);await pub(3,processo,true);
    await executarComTrava(a.escritorioId,deps());
    assert.deepEqual(enviados.map(e=>e.destino).sort(),['adv@aut.invalid',a.email].sort(),'responsável pela ligada; admin pela sem processo; a antiga (antes de ligar) fica de fora');
    for(const e of enviados){assert.ok(!e.texto.includes('sigiloso')&&!e.texto.includes('SECRETO'),'sem texto nem partes');assert.match(e.texto,/publicacoes\.html/);}
    assert.match(enviados.find(e=>e.destino==='adv@aut.invalid').assunto,/2000001-11\.2026\.8\.26\.0100/);
    enviados.length=0;await executarComTrava(a.escritorioId,deps());assert.equal(enviados.length,0,'não repete');
    // O mesmo aviso aparece no botão Avisos de cada um.
    const avisos=await q('SELECT usuario_id,titulo,texto,link FROM §.avisos WHERE escritorio_id=? ORDER BY id',[a.escritorioId]);
    assert.deepEqual(avisos.map(x=>x.usuario_id).sort(),[adv.id,a.id].sort());
    assert.ok(avisos.every(x=>x.link==='publicacoes.html'&&!x.texto.includes('SECRETO')));
    // Sem e-mail configurado, o aviso no sistema chega do mesmo jeito.
    await pub(4,processo);enviados.length=0;
    const sem=(await executarComTrava(a.escritorioId,deps({emailOk:false}))).find(x=>x.tipo==='PUBLICACAO_AVISAR_RESPONSAVEL').resultado;
    assert.equal(sem.feitas,1);assert.equal(enviados.length,0);
    assert.equal((await q('SELECT COUNT(*) n FROM §.avisos WHERE usuario_id=?',[adv.id]))[0].n,2);
   });

   await t.test('parcela atrasada: lembrete ao cliente só do que é compartilhado e venceu depois de ligar',async()=>{
    await ligar('PARCELA_ATRASADA_LEMBRETE',{dias_atraso:3});
    await q("UPDATE §.automacoes SET ativado_em=DATE_SUB(NOW(),INTERVAL 10 DAY) WHERE escritorio_id=? AND tipo='PARCELA_ATRASADA_LEMBRETE'",[a.escritorioId]);
    const cli=async(nome,doc,email)=>(await q('INSERT INTO §.clientes(escritorio_id,tipo,nome,documento,email) VALUES(?,?,?,?,?)',[a.escritorioId,'PF',nome,doc,email])).insertId;
    const c1=await cli('Pagador Atrasado','11111111111','pagador@aut.invalid'),c2=await cli('Sem Email','22222222222',null),c3=await cli('Caixa Cheia','33333333333','cheia@aut.invalid');
    const lanc=(desc,cliente,dias,{status='PENDENTE',compartilhar=1,tipo='RECEITA'}={})=>q('INSERT INTO §.lancamentos(escritorio_id,descricao,tipo,valor,vencimento,status,cliente_id,compartilhar_cliente) VALUES(?,?,?,?,DATE_SUB(CURDATE(),INTERVAL ? DAY),?,?,?)',[a.escritorioId,desc,tipo,'1500.50',dias,status,cliente,compartilhar]);
    await lanc('Parcela 2/10',c1,5);
    await lanc('Parcela não compartilhada',c1,5,{compartilhar:0});
    await lanc('Parcela paga',c1,5,{status:'PAGO'});
    await lanc('Despesa',c1,5,{tipo:'DESPESA'});
    await lanc('Vence ontem',c1,1);
    await lanc('Muito antiga',c1,30);
    await lanc('Sem e-mail',c2,5);
    await lanc('Vai falhar',c3,5);
    enviados.length=0;falharPara='cheia@aut.invalid';
    const r=(await executarComTrava(a.escritorioId,deps())).find(x=>x.tipo==='PARCELA_ATRASADA_LEMBRETE').resultado;
    assert.deepEqual({feitas:r.feitas,falhas:r.falhas},{feitas:1,falhas:1});
    assert.equal(enviados.length,1);assert.equal(enviados[0].destino,'pagador@aut.invalid');
    assert.match(enviados[0].texto,/Parcela 2\/10 — R\$\s?1\.500,50/);assert.match(enviados[0].assunto,/Escritório a/);
    const [falha]=await q("SELECT situacao,descricao FROM §.automacoes_execucoes WHERE chave LIKE 'lancamento:%' AND descricao LIKE '%Caixa Cheia%'");
    assert.equal(falha.situacao,'FALHA');assert.match(falha.descricao,/caixa cheia/);
    falharPara=null;enviados.length=0;await executarComTrava(a.escritorioId,deps());
    assert.equal(enviados.length,0,'nem o enviado nem o que falhou são repetidos');
   });

   await t.test('assinatura vencida pausa as regras; trava impede duas rodadas ao mesmo tempo',async()=>{
    const trava=await mysql.createConnection({...config});
    try{
     await trava.query("SELECT GET_LOCK(CONCAT('lexmanager_automacoes:',DATABASE()),5)");
     assert.equal(await executarComTrava(a.escritorioId,deps()),null);
    }finally{await trava.query("SELECT RELEASE_LOCK(CONCAT('lexmanager_automacoes:',DATABASE()))");await trava.end();}
    await q('UPDATE §.assinaturas SET data_fim=DATE_SUB(NOW(),INTERVAL 1 DAY) WHERE escritorio_id=?',[a.escritorioId]);
    assert.deepEqual(await executarComTrava(a.escritorioId,deps()),[]);
   });
  }finally{await pool.end();}
 }finally{
  if(child&&child.exitCode===null){child.kill('SIGTERM');await new Promise(r=>setTimeout(r,300));}
  if(criouUsuario)await admin.query(`DROP USER ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)}`);
  if(criouBanco&&/^lexmanager_teste_[a-f0-9]{12}$/.test(banco))await admin.query(`DROP DATABASE \`${banco}\``);
  await admin.end();
  const relativo=path.relative(backendDir,privado);
  if(!relativo.startsWith('..')&&path.basename(privado).startsWith('.integracao-aut-'))fs.rmSync(privado,{recursive:true,force:true});
 }
});
