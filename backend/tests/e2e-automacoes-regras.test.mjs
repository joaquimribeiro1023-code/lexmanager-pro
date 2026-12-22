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

// Automações de 21/12/2026 (segunda leva): prazos, audiências, encerramento, êxito, contratos,
// cobrança antes do vencimento, horas do mês, funil, documentos no portal, pedidos e convites,
// além do botão "Avisos", da simulação e do horário comercial. MySQL real e descartável; o envio
// de e-mail é falso (nenhum e-mail sai) e o servidor usa conta só com SELECT/INSERT/UPDATE/DELETE.
test('automações (segunda leva) com MySQL dedicado',{timeout:240000},async t=>{
 const hostUsuario=hostContaTeste();
 // O .env local pode ter o interruptor de testes ligado; aqui vale o comportamento padrão.
 process.env.AUTOMACOES_IGNORAR_ASSINATURA='false';
 const token=randomBytes(6).toString('hex');
 const banco=`lexmanager_teste_${token}`,usuario=`lex_aur_${token}`;
 assert.match(banco,/^lexmanager_teste_[a-f0-9]{12}$/);
 const privado=fs.mkdtempSync(path.join(backendDir,'.integracao-aur-'));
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
  await admin.query(`DELETE FROM \`${banco}\`.esquema_migracoes WHERE arquivo='migracao_avisos_2026_12_21.sql'`);
  await aplicarMigracoes({arquivos:['migracao_avisos_2026_12_21.sql'],config,log:()=>{}});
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
  const email='admin@aur.invalid';
  const c0=await req('/auth/cadastro',{method:'POST',esperado:201,body:{nome:'Admin Teste',nomeEscritorio:'Escritório Regras',email,senha,aceiteTermos:true}});
  await req('/auth/confirmar-codigo',{method:'POST',body:{email,codigo:c0.data.codigoDev}});
  const l0=await req('/auth/login',{method:'POST',body:{email,senha}});const a={cookie:l0.cookie,email,...l0.data.usuario};
  const E=a.escritorioId;
  await q('UPDATE §.planos SET max_usuarios=20,max_processos_ativos=100');
  const hash=await bcrypt.hash(senha,4);
  const pessoa=async(nome,mail,papel,extra={})=>(await q('INSERT INTO §.usuarios(escritorio_id,nome,email,senha_hash,papel,ativo,email_verificado_em,cliente_id) VALUES(?,?,?,?,?,?,NOW(),?)',[E,nome,mail,hash,papel,extra.ativo??1,extra.cliente_id??null])).insertId;
  const login=async mail=>(await req('/auth/login',{method:'POST',body:{email:mail,senha}})).cookie;
  const advId=await pessoa('Advogada Teste','adv@aur.invalid','ADVOGADO'),finId=await pessoa('Financeiro Teste','fin@aur.invalid','FINANCEIRO');
  const advCookie=await login('adv@aur.invalid');
  const C1=(await q("INSERT INTO §.clientes(escritorio_id,tipo,nome,documento,email) VALUES(?,'PF','Cliente Portal','52998224725','cliente@aur.invalid')",[E])).insertId;
  const portalId=await pessoa('Cliente Portal','portal@aur.invalid','CLIENTE',{cliente_id:C1});
  const processo=async(numero,situacao='ATIVO')=>(await q('INSERT INTO §.processos(escritorio_id,numero,titulo,cliente_id,responsavel_id,situacao) VALUES(?,?,?,?,?,?)',[E,numero,'Ação '+numero,C1,advId,situacao])).insertId;
  const P1=await processo('3000001-11.2026.8.26.0100');

  process.env.DB_HOST=config.host;process.env.DB_PORT=String(config.port);process.env.DB_NAME=banco;process.env.DB_USER=usuario;process.env.DB_PASSWORD=password;
  process.env.DB_SSL=config.ssl?'true':'false';
  const {executarComTrava,proximoDiaUtil}=await import('../dist/services/automacoes.js');
  const {pool}=await import('../dist/config/database.js');
  const enviados=[];
  const deps=(extra={})=>({enviar:async(destino,assunto,texto)=>{enviados.push({destino,assunto,texto});},agora:new Date(),baseUrl:base,emailOk:true,ignorarHorario:true,...extra});
  const rodar=async(tipo,extra)=>{const r=(await executarComTrava(E,deps(extra))).find(x=>x.tipo===tipo)?.resultado;if(r?.falhas)console.log('FALHAS em',tipo,JSON.stringify(await q('SELECT chave,descricao FROM §.automacoes_execucoes WHERE situacao=\'FALHA\'')));return r;};
  const ligar=async(tipo,cfg={})=>req('/automacoes/'+tipo,{method:'PUT',cookie:a.cookie,body:{ativo:true,config:cfg}});
  const avisosDe=async id=>q('SELECT titulo,texto,link FROM §.avisos WHERE usuario_id=? ORDER BY id',[id]);
  const tarefas=async padrao=>q('SELECT titulo,descricao,responsavel_id,data_entrega FROM §.tarefas WHERE escritorio_id=? AND titulo LIKE ? ORDER BY id',[E,padrao]);
  const hoje=new Date().toLocaleDateString('sv-SE');
  try{
   await t.test('simular: mostra o que faria, sem gravar nem enviar; só administrador',async()=>{
    await q("INSERT INTO §.prazos(escritorio_id,processo_id,responsavel_id,titulo,origem,data_final,situacao) VALUES(?,?,?,'Contestação','Intimação',DATE_SUB(NOW(),INTERVAL 1 HOUR),'ABERTO')",[E,P1,advId]);
    await req('/automacoes/PRAZO_VENCIDO_AVISO/simular',{method:'POST',cookie:advCookie,esperado:403,body:{config:{}}});
    await req('/automacoes/PROCESSO_PARADO_TAREFA/simular',{method:'POST',cookie:a.cookie,esperado:400,body:{config:{dias:1}}});
    const r=(await req('/automacoes/PRAZO_VENCIDO_AVISO/simular',{method:'POST',cookie:a.cookie,body:{config:{avisar_admin:true}}})).data;
    assert.equal(r.feitas,1);assert.match(r.mensagem,/Se rodasse agora: 1 aviso/);assert.match(r.amostra[0],/Contestação.*Advogada Teste, Admin Teste/);
    assert.ok(r.observacao,'regra desligada: explica a simulação');
    assert.equal((await q('SELECT COUNT(*) n FROM §.automacoes_execucoes'))[0].n,0);
    assert.equal((await q('SELECT COUNT(*) n FROM §.avisos'))[0].n,0);
    assert.equal((await q('SELECT COUNT(*) n FROM §.automacoes'))[0].n,0,'simular não liga a regra');
   });

   await t.test('prazo vencido: aviso no sistema e e-mail ao responsável e aos administradores, uma vez por data',async()=>{
    await q("INSERT INTO §.prazos(escritorio_id,processo_id,responsavel_id,titulo,origem,data_final,situacao) VALUES(?,?,?,'Já concluído','x',DATE_SUB(NOW(),INTERVAL 1 HOUR),'CONCLUIDO'),(?,?,?,'Muito antigo','x',DATE_SUB(NOW(),INTERVAL 10 DAY),'ABERTO'),(?,?,?,'Futuro','x',DATE_ADD(NOW(),INTERVAL 1 DAY),'ABERTO')",[E,P1,advId,E,P1,advId,E,P1,advId]);
    await ligar('PRAZO_VENCIDO_AVISO');
    assert.equal((await rodar('PRAZO_VENCIDO_AVISO')).feitas,1);
    const doAdv=await avisosDe(advId);assert.equal(doAdv.length,1);assert.match(doAdv[0].titulo,/Prazo vencido: Contestação/);assert.equal(doAdv[0].link,'prazos.html');
    assert.equal((await avisosDe(a.id)).length,1);
    assert.deepEqual(enviados.map(e=>e.destino).sort(),['adv@aur.invalid',email].sort());assert.match(enviados[0].texto,/prazos\.html/);
    assert.equal((await rodar('PRAZO_VENCIDO_AVISO')).feitas,0,'não repete');
    // Prorrogado e vencido de novo: avisa de novo.
    await q("UPDATE §.prazos SET data_final=DATE_SUB(NOW(),INTERVAL 30 MINUTE) WHERE titulo='Contestação'");
    assert.equal((await rodar('PRAZO_VENCIDO_AVISO')).feitas,1);
   });

   await t.test('avisos: cada um vê e marca só os seus; cliente não acessa',async()=>{
    assert.equal((await req('/avisos/contador',{cookie:advCookie})).data.naoLidos,2);
    const lista=(await req('/avisos',{cookie:advCookie})).data;assert.equal(lista.itens.length,2);assert.equal(lista.naoLidos,2);
    const doAdmin=(await q('SELECT id FROM §.avisos WHERE usuario_id=? LIMIT 1',[a.id]))[0].id;
    assert.equal((await req('/avisos/lidos',{method:'POST',cookie:advCookie,body:{ids:[doAdmin]}})).data.marcados,0,'aviso de outra pessoa não é marcado');
    assert.equal((await req('/avisos/lidos',{method:'POST',cookie:advCookie,body:{ids:[lista.itens[0].id]}})).data.marcados,1);
    assert.equal((await req('/avisos/contador',{cookie:advCookie})).data.naoLidos,1);
    await req('/avisos/lidos',{method:'POST',cookie:advCookie,body:{}});
    assert.equal((await req('/avisos/contador',{cookie:advCookie})).data.naoLidos,0);
    assert.equal((await req('/avisos/contador',{cookie:a.cookie})).data.naoLidos,2,'os do administrador continuam');
    await req('/avisos/lidos',{method:'POST',cookie:advCookie,esperado:400,body:{ids:['x']}});
    await req('/avisos',{cookie:await login('portal@aur.invalid'),esperado:403});
   });

   await t.test('prazo com responsável desativado: avisa os administradores',async()=>{
    await ligar('PRAZO_RESPONSAVEL_INATIVO');
    const saiu=await pessoa('Pessoa Que Saiu','saiu@aur.invalid','ADVOGADO');
    await q("INSERT INTO §.prazos(escritorio_id,processo_id,responsavel_id,titulo,origem,data_final,situacao) VALUES(?,?,?,'Réplica','x',DATE_ADD(NOW(),INTERVAL 5 DAY),'ABERTO')",[E,P1,saiu]);
    assert.equal((await rodar('PRAZO_RESPONSAVEL_INATIVO')).feitas,0,'conta ativa: nada a fazer');
    await q('UPDATE §.usuarios SET ativo=0 WHERE id=?',[saiu]);
    assert.equal((await rodar('PRAZO_RESPONSAVEL_INATIVO')).feitas,1);
    assert.ok((await avisosDe(a.id)).some(x=>/Prazo com responsável desativado: Réplica/.test(x.titulo)&&/Pessoa Que Saiu/.test(x.texto)));
    assert.equal((await rodar('PRAZO_RESPONSAVEL_INATIVO')).feitas,0,'não repete');
   });

   await t.test('audiência: lembra o responsável e o cliente (sem observações internas)',async()=>{
    await ligar('AUDIENCIA_LEMBRETE',{avisar_cliente:true});
    const dia=proximoDiaUtil(hoje,new Set());
    await q("INSERT INTO §.agenda(escritorio_id,titulo,tipo,inicio,local,processo_id,compartilhar_cliente,observacoes) VALUES(?,'Estratégia interna X','AUDIENCIA',?,'Fórum Central, sala 3',?,1,'nota interna'),(?,'Reunião de equipe','REUNIAO',?,NULL,?,1,NULL),(?,'Audiência distante','AUDIENCIA',DATE_ADD(NOW(),INTERVAL 9 DAY),NULL,?,1,NULL)",
     [E,dia+' 14:00:00',P1,E,dia+' 09:00:00',P1,E,P1]);
    enviados.length=0;
    assert.equal((await rodar('AUDIENCIA_LEMBRETE')).feitas,2,'equipe + cliente, só a audiência do próximo dia útil');
    assert.ok((await avisosDe(advId)).some(x=>/^Audiência .* 14:00: Estratégia interna X/.test(x.titulo)));
    const doCliente=enviados.find(e=>e.destino==='cliente@aur.invalid');
    assert.ok(doCliente);assert.match(doCliente.texto,/audiência marcada para .* 14:00/);assert.match(doCliente.texto,/Fórum Central, sala 3/);
    assert.ok(!doCliente.texto.includes('Estratégia')&&!doCliente.texto.includes('nota interna'),'cliente não vê título nem observações internas');
    assert.equal((await rodar('AUDIENCIA_LEMBRETE')).feitas,0);
   });

   await t.test('processo encerrado: tarefas de encerramento e cobrança de êxito do contrato',async()=>{
    await ligar('PROCESSO_ENCERRADO_TAREFAS');await ligar('EXITO_COBRAR',{prazo_dias:3,responsavel_id:finId});
    const P2=await processo('3000002-22.2026.8.26.0100'),P3=await processo('3000003-33.2026.8.26.0100','ENCERRADO');
    await q("INSERT INTO §.contratos(escritorio_id,titulo,numero,tipo,cliente_id,processo_id,valor,percentual_exito,inicio,situacao) VALUES(?,'Honorários P2','CT-2','EXITO',?,?,0,20,CURDATE(),'VIGENTE'),(?,'Honorários P3','CT-3','EXITO',?,?,0,20,CURDATE(),'VIGENTE')",[E,C1,P2,E,C1,P3]);
    // P2 é encerrado agora (com registro na auditoria); P3 já estava encerrado antes de ligar as regras.
    await q("UPDATE §.processos SET situacao='ENCERRADO' WHERE id=?",[P2]);
    await q("INSERT INTO §.auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,'ATUALIZAR','processos',?,'{}')",[E,a.id,P2]);
    assert.equal((await rodar('PROCESSO_ENCERRADO_TAREFAS')).feitas,1);
    const enc=await tarefas('%3000002-22%');
    assert.deepEqual(enc.map(x=>x.titulo).filter(x=>!x.startsWith('Cobrar')),['Prestar contas ao cliente — 3000002-22.2026.8.26.0100','Devolver documentos originais ao cliente — 3000002-22.2026.8.26.0100','Arquivar o processo no escritório — 3000002-22.2026.8.26.0100']);
    assert.ok(enc.every(x=>x.responsavel_id===advId||x.titulo.startsWith('Cobrar')));
    const [exito]=await tarefas('Cobrar honorários de êxito%');
    assert.equal(exito.titulo,'Cobrar honorários de êxito: Honorários P2 (CT-2)');assert.equal(exito.responsavel_id,finId);assert.match(exito.descricao,/20% de êxito/);
    assert.equal((await tarefas('%3000003-33%')).length,0,'encerrado antes de ligar não entra');
   });

   await t.test('contrato perto do fim: tarefa de renovação uma vez',async()=>{
    await ligar('CONTRATO_FIM_TAREFA',{dias_antes:30});
    await q("INSERT INTO §.contratos(escritorio_id,titulo,numero,tipo,cliente_id,valor,inicio,fim,situacao) VALUES(?,'Consultoria mensal','CT-9','MENSAL',?,1000,CURDATE(),DATE_ADD(CURDATE(),INTERVAL 20 DAY),'VIGENTE'),(?,'Longo','CT-10','MENSAL',?,1000,CURDATE(),DATE_ADD(CURDATE(),INTERVAL 90 DAY),'VIGENTE')",[E,C1,E,C1]);
    assert.equal((await rodar('CONTRATO_FIM_TAREFA')).feitas,1);
    const [tf]=await tarefas('Renovar ou encerrar contrato%');assert.equal(tf.titulo,'Renovar ou encerrar contrato: Consultoria mensal (CT-9)');
    assert.equal(tf.responsavel_id,a.id,'contrato sem processo nem responsável: a tarefa vai para o administrador');
    assert.equal((await rodar('CONTRATO_FIM_TAREFA')).feitas,0);
   });

   await t.test('parcela perto de vencer: lembrete ao cliente; fora do horário comercial espera',async()=>{
    await ligar('PARCELA_VENCENDO_LEMBRETE',{dias_antes:3});
    await q("INSERT INTO §.lancamentos(escritorio_id,descricao,tipo,valor,vencimento,status,cliente_id,compartilhar_cliente) VALUES(?,'Parcela 1/3','RECEITA','800.00',DATE_ADD(CURDATE(),INTERVAL 2 DAY),'PENDENTE',?,1),(?,'Parcela 2/3','RECEITA','800.00',DATE_ADD(CURDATE(),INTERVAL 10 DAY),'PENDENTE',?,1)",[E,C1,E,C1]);
    // Sábado às 10h: nada sai e nada é reservado.
    const sabado=new Date();sabado.setDate(sabado.getDate()+((6-sabado.getDay()+7)%7||7));sabado.setHours(10,0,0,0);
    enviados.length=0;
    const fora=await rodar('PARCELA_VENCENDO_LEMBRETE',{ignorarHorario:false,agora:sabado});
    assert.match(fora.aviso,/Fora do horário comercial/);assert.equal(fora.feitas,0);
    assert.ok(!enviados.some(e=>e.destino==='cliente@aur.invalid'));
    const r=await rodar('PARCELA_VENCENDO_LEMBRETE');
    assert.equal(r.feitas,1);
    const m=enviados.find(e=>e.destino==='cliente@aur.invalid');assert.match(m.texto,/Parcela 1\/3 — R\$\s?800,00/);assert.match(m.assunto,/Lembrete de vencimento — Escritório Regras/);
   });

   await t.test('horas do mês: resumo por cliente aos administradores e ao financeiro, uma vez por mês',async()=>{
    await ligar('HORAS_RESUMO_MENSAL');
    const d=new Date();const mesPassado=new Date(d.getFullYear(),d.getMonth()-1,10).toLocaleDateString('sv-SE');
    await q("INSERT INTO §.apontamentos(escritorio_id,usuario_id,cliente_id,processo_id,data,minutos,descricao,faturavel,valor_hora) VALUES(?,?,?,?,?,90,'Petição',1,200),(?,?,?,?,?,60,'Estudo',0,200)",[E,advId,C1,P1,mesPassado,E,advId,C1,P1,mesPassado]);
    assert.equal((await rodar('HORAS_RESUMO_MENSAL')).feitas,0,'ligada neste mês: o primeiro resumo é o deste mês, no mês que vem');
    await q("UPDATE §.automacoes SET ativado_em=DATE_SUB(NOW(),INTERVAL 40 DAY) WHERE escritorio_id=? AND tipo='HORAS_RESUMO_MENSAL'",[E]);
    enviados.length=0;
    assert.equal((await rodar('HORAS_RESUMO_MENSAL')).feitas,1);
    const [av]=await avisosDe(finId);assert.match(av.titulo,/Horas faturáveis de \d\d\/\d{4}: 1,5 h/);assert.match(av.texto,/Cliente Portal: 1,5 h — R\$\s?300,00/);
    assert.deepEqual(enviados.map(e=>e.destino).sort(),[email,'fin@aur.invalid'].sort());
    assert.equal((await rodar('HORAS_RESUMO_MENSAL')).feitas,0);
   });

   await t.test('oportunidade parada, publicação nova (tarefa) e publicações esquecidas',async()=>{
    await ligar('OPORTUNIDADE_PARADA',{dias:10,prazo_dias:2});
    await q("INSERT INTO §.oportunidades(escritorio_id,titulo,contato,responsavel_id,situacao,criado_em) VALUES(?,'Inventário Silva','(11) 90000-0000',?,'PROPOSTA',DATE_SUB(NOW(),INTERVAL 20 DAY)),(?,'Já ganha',NULL,?,'GANHA',DATE_SUB(NOW(),INTERVAL 20 DAY))",[E,advId,E,advId]);
    assert.equal((await rodar('OPORTUNIDADE_PARADA')).feitas,1);
    const [op]=await tarefas('Retomar contato%');assert.equal(op.titulo,'Retomar contato: Inventário Silva');assert.match(op.descricao,/90000-0000/);assert.equal(op.responsavel_id,advId);

    await ligar('PUBLICACAO_TAREFA_ANALISE');await ligar('PUBLICACAO_NAO_LIDA',{dias:2});
    const pub=(djen,dias)=>q(`INSERT INTO §.publicacoes(escritorio_id,djen_id,data_disponibilizacao,sigla_tribunal,tipo_comunicacao,numero_processo,numero_processo_mascara,processo_id,texto,criado_em) VALUES(?,?,CURDATE(),'TJSP','Intimação',?,?,?,'Texto',DATE_SUB(NOW(),INTERVAL ? DAY))`,[E,djen,'30000011120268260100','3000001-11.2026.8.26.0100',P1,dias]);
    await pub(501,0);await pub(502,3);
    const r1=await executarComTrava(E,deps());
    assert.equal(r1.find(x=>x.tipo==='PUBLICACAO_TAREFA_ANALISE').resultado.feitas,1,'só a que chegou depois de ligar');
    assert.equal(r1.find(x=>x.tipo==='PUBLICACAO_NAO_LIDA').resultado.feitas,1,'a de 3 dias está esquecida');
    const [an]=await tarefas('Analisar publicação%');assert.equal(an.titulo,'Analisar publicação: 3000001-11.2026.8.26.0100 (Intimação)');assert.equal(an.responsavel_id,advId);
    assert.ok((await avisosDe(a.id)).some(x=>x.titulo==='1 publicação(ões) sem leitura'));
    assert.equal((await rodar('PUBLICACAO_NAO_LIDA')).feitas,0,'uma vez por dia');
   });

   await t.test('documento no portal, pedido de acesso e convite expirado',async()=>{
    await ligar('DOCUMENTO_CLIENTE_AVISO');await ligar('SOLICITACAO_PENDENTE',{dias:2});await ligar('CONVITE_EXPIRADO');
    await q("UPDATE §.automacoes SET ativado_em=DATE_SUB(NOW(),INTERVAL 1 DAY) WHERE escritorio_id=? AND tipo='CONVITE_EXPIRADO'",[E]);
    const doc=(nome,compartilhar)=>q('INSERT INTO §.documentos(escritorio_id,processo_id,nome_original,arquivo_chave,mime,tamanho_bytes,enviado_por,compartilhar_cliente) VALUES(?,?,?,?,?,?,?,?)',[E,P1,nome,randomBytes(16).toString('hex'),'application/pdf',1000,a.id,compartilhar]);
    await doc('Sentença.pdf',1);await doc('Acordo.pdf',1);await doc('Parecer interno.pdf',0);
    enviados.length=0;
    assert.equal((await rodar('DOCUMENTO_CLIENTE_AVISO')).feitas,1,'um e-mail por cliente');
    const paraPortal=enviados.filter(e=>e.destino==='portal@aur.invalid');assert.equal(paraPortal.length,1);
    assert.match(paraPortal[0].texto,/2 documentos novos/);assert.match(paraPortal[0].texto,/Sentença\.pdf/);assert.match(paraPortal[0].texto,/portal\.html/);
    assert.ok(!paraPortal[0].texto.includes('Parecer interno'));
    assert.equal((await rodar('DOCUMENTO_CLIENTE_AVISO')).feitas,0,'os dois documentos ficam registrados');

    const pendente=await pessoa('Pessoa Pendente','pendente@aur.invalid','CLIENTE',{ativo:0});
    await q("INSERT INTO §.solicitacoes_acesso(escritorio_id,usuario_id,tipo,status,solicitado_em) VALUES(?,?,'CLIENTE','PENDENTE',DATE_SUB(NOW(),INTERVAL 3 DAY))",[E,pendente]);
    assert.equal((await rodar('SOLICITACAO_PENDENTE')).feitas,1);
    assert.ok((await avisosDe(a.id)).some(x=>x.titulo==='Pedido de acesso pendente: Pessoa Pendente'&&x.link==='aprovacoes.html'));

    await q("INSERT INTO §.convites_clientes(escritorio_id,cliente_id,email,token_hash,expira_em,criado_por) VALUES(?,?,'cliente@aur.invalid',?,DATE_SUB(NOW(),INTERVAL 1 HOUR),?)",[E,C1,randomBytes(32).toString('hex'),advId]);
    assert.equal((await rodar('CONVITE_EXPIRADO')).feitas,1);
    assert.ok((await avisosDe(advId)).some(x=>x.titulo==='Convite do portal expirou: Cliente Portal'),'quem convidou é avisado');
   });

   await t.test('tela: 18 regras em 4 grupos e "Executar agora" resume o que foi feito',async()=>{
    const r=(await req('/automacoes',{cookie:a.cookie})).data;
    assert.equal(r.itens.length,18);assert.deepEqual(r.horarioCliente,{ini:8,fim:18});
    assert.equal(r.itens.filter(i=>i.ativo).length,14);
    // Sem e-mail no servidor de teste, as regras a clientes avisam e as da equipe seguem pelo botão Avisos.
    const x=(await req('/automacoes/executar',{method:'POST',cookie:a.cookie})).data;
    assert.match(x.mensagem,/E-mail não configurado no servidor/);
   });

   await t.test('assinatura vencida: regras pausam, mas avisos ainda podem ser marcados como lidos',async()=>{
    await q('UPDATE §.assinaturas SET data_fim=DATE_SUB(NOW(),INTERVAL 1 DAY) WHERE escritorio_id=?',[E]);
    assert.deepEqual(await executarComTrava(E,deps()),[]);
    // Interruptor temporário de testes: com ele, as regras rodam mesmo sem assinatura em dia.
    process.env.AUTOMACOES_IGNORAR_ASSINATURA='true';
    try{assert.ok((await executarComTrava(E,deps())).length>0);}finally{process.env.AUTOMACOES_IGNORAR_ASSINATURA='false';}
    await req('/avisos/lidos',{method:'POST',cookie:a.cookie,body:{}});
    await req('/automacoes/PRAZO_VENCIDO_AVISO',{method:'PUT',cookie:a.cookie,esperado:402,body:{ativo:false,config:{}}});
   });
  }finally{await pool.end();}
 }finally{
  if(child&&child.exitCode===null){child.kill('SIGTERM');await new Promise(r=>setTimeout(r,300));}
  if(criouUsuario)await admin.query(`DROP USER ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)}`);
  if(criouBanco&&/^lexmanager_teste_[a-f0-9]{12}$/.test(banco))await admin.query(`DROP DATABASE \`${banco}\``);
  await admin.end();
  const relativo=path.relative(backendDir,privado);
  if(!relativo.startsWith('..')&&path.basename(privado).startsWith('.integracao-aur-'))fs.rmSync(privado,{recursive:true,force:true});
 }
});
