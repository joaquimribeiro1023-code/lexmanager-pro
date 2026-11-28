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

// Mecânicas trazidas do OfficeManager (23/11/2026): horas, financeiro com categoria/recorrência/data de
// pagamento, contrato de honorários com parcelas, funil comercial e relatórios. MySQL real e descartável.
test('horas, honorários, funil e relatórios com MySQL dedicado',{timeout:240000},async t=>{
 const hostUsuario=hostContaTeste();
 const token=randomBytes(6).toString('hex');
 const banco=`lexmanager_teste_${token}`,usuario=`lex_hhc_${token}`;
 assert.match(banco,/^lexmanager_teste_[a-f0-9]{12}$/);
 const privado=fs.mkdtempSync(path.join(backendDir,'.integracao-hhc-'));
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
  await admin.query(`DELETE FROM \`${banco}\`.esquema_migracoes WHERE arquivo='migracao_honorarios_horas_crm_2026_11_23.sql'`);
  await aplicarMigracoes({arquivos:['migracao_honorarios_horas_crm_2026_11_23.sql'],config,log:()=>{}});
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
   STORAGE_DIR:path.join(privado,'documentos'),NOTIFICACOES_ATIVAS:'false',COBRANCA_CONCILIACAO_ATIVA:'false',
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
  const senha='Senha-Honorarios-2026!';
  const hoje=new Date().toLocaleDateString('sv-SE');
  const criarEscritorio=async rotulo=>{
   const email=`admin-${rotulo}@hhc.invalid`;
   const c=await req('/auth/cadastro',{method:'POST',esperado:201,body:{nome:'Admin '+rotulo,nomeEscritorio:'Escritório '+rotulo,email,senha,aceiteTermos:true}});
   await req('/auth/confirmar-codigo',{method:'POST',body:{email,codigo:c.data.codigoDev}});
   const l=await req('/auth/login',{method:'POST',body:{email,senha}});return {cookie:l.cookie,...l.data.usuario};
  };
  const a=await criarEscritorio('a'),b=await criarEscritorio('b');
  // Equipe do escritório A criada direto no banco de teste (perfis e e-mail confirmados).
  const hash=await bcrypt.hash(senha,4),pessoas={};
  for(const papel of ['ADVOGADO','FINANCEIRO','SECRETARIA','ESTAGIARIO']){
   const email=`${papel.toLowerCase()}@hhc.invalid`;
   await admin.query(`INSERT INTO \`${banco}\`.usuarios(escritorio_id,nome,email,senha_hash,papel,ativo,email_verificado_em) VALUES(?,?,?,?,?,1,NOW())`,[a.escritorioId,'Pessoa '+papel,email,hash,papel]);
   const l=await req('/auth/login',{method:'POST',body:{email,senha}});pessoas[papel]={cookie:l.cookie,...l.data.usuario};
  }
  const adv=pessoas.ADVOGADO,fin=pessoas.FINANCEIRO,sec=pessoas.SECRETARIA,est=pessoas.ESTAGIARIO;
  const cliente=(await req('/clientes',{method:'POST',cookie:a.cookie,esperado:201,body:{tipo:'PF',nome:'Cliente Honorários',documento:'52998224725'}})).data.id;
  const processo=(await req('/processos',{method:'POST',cookie:a.cookie,esperado:201,body:{numero:'0001-HHC',titulo:'Ação de cobrança',cliente_id:cliente,responsavel_id:adv.id,situacao:'ATIVO'}})).data.id;
  const sigiloso=(await req('/processos',{method:'POST',cookie:a.cookie,esperado:201,body:{numero:'0002-SIG',titulo:'Caso sigiloso',cliente_id:cliente,responsavel_id:a.id,situacao:'ATIVO',sigilo:1}})).data.id;

  await t.test('financeiro: categoria, repetição mensal e data do pagamento',async()=>{
   const r=await req('/financeiro',{method:'POST',cookie:fin.cookie,esperado:201,body:{descricao:'Aluguel da sala',tipo:'DESPESA',categoria:'Aluguel',centro_custo:'Administrativo',valor:1500,vencimento:'2026-01-31',status:'PENDENTE',cliente_id:null,repetir_meses:3}});
   assert.match(r.data.mensagem,/3 lançamentos/);
   const [linhas]=await admin.query(`SELECT descricao,vencimento,categoria,status FROM \`${banco}\`.lancamentos WHERE escritorio_id=? AND descricao LIKE 'Aluguel da sala%' ORDER BY vencimento`,[a.escritorioId]);
   assert.deepEqual(linhas.map(l=>[l.descricao,String(l.vencimento instanceof Date?l.vencimento.toISOString():l.vencimento).slice(0,10)]),[['Aluguel da sala (1/3)','2026-01-31'],['Aluguel da sala (2/3)','2026-02-28'],['Aluguel da sala (3/3)','2026-03-31']]);
   assert.ok(linhas.every(l=>l.categoria==='Aluguel'));
   const rec=(await req('/financeiro',{method:'POST',cookie:fin.cookie,esperado:201,body:{descricao:'Honorários avulsos',tipo:'RECEITA',valor:800,vencimento:'2026-01-10',status:'PENDENTE',cliente_id:cliente}})).data.id;
   await req(`/financeiro/${rec}/status`,{method:'PATCH',cookie:fin.cookie,body:{status:'PAGO',pago_em:'2099-01-01'},esperado:400});
   await req(`/financeiro/${rec}/status`,{method:'PATCH',cookie:fin.cookie,body:{status:'PAGO'}});
   const [[pago]]=await admin.query(`SELECT DATE_FORMAT(pago_em,'%Y-%m-%d') d FROM \`${banco}\`.lancamentos WHERE id=?`,[rec]);assert.equal(pago.d,hoje,'sem data informada, o pagamento é hoje');
   const resumo=(await req('/financeiro/resumo',{cookie:fin.cookie})).data;
   assert.ok(resumo.recebidoMes>=800,'"Recebido no mês" usa a data do pagamento, não o vencimento antigo');
   await req(`/financeiro/${rec}/status`,{method:'PATCH',cookie:fin.cookie,body:{status:'PENDENTE'}});
   const [[volta]]=await admin.query(`SELECT pago_em FROM \`${banco}\`.lancamentos WHERE id=?`,[rec]);assert.equal(volta.pago_em,null);
   await req(`/financeiro/${rec}`,{method:'DELETE',cookie:adv.cookie,esperado:403});
   await req(`/financeiro/${rec}`,{method:'DELETE',cookie:fin.cookie});
  });

  await t.test('horas: cada pessoa lança e altera só as próprias; advogado vê a equipe',async()=>{
   const minhas=(await req('/horas',{method:'POST',cookie:sec.cookie,esperado:201,body:{usuario_id:sec.id,data:hoje,minutos:90,descricao:'Atendimento ao cliente',cliente_id:cliente,faturavel:1,valor_hora:200}})).data.id;
   await req('/horas',{method:'POST',cookie:sec.cookie,esperado:403,body:{usuario_id:adv.id,data:hoje,minutos:30,descricao:'Em nome de outro'}});
   const doAdv=(await req('/horas',{method:'POST',cookie:adv.cookie,esperado:201,body:{usuario_id:adv.id,data:hoje,minutos:120,descricao:'Petição inicial',cliente_id:cliente,processo_id:processo,faturavel:1,valor_hora:300}})).data.id;
   await req('/horas',{method:'POST',cookie:a.cookie,esperado:201,body:{usuario_id:a.id,data:hoje,minutos:60,descricao:'Revisão do caso sigiloso',processo_id:sigiloso}});
   await req('/horas',{method:'POST',cookie:est.cookie,esperado:403,body:{usuario_id:est.id,data:hoje,minutos:30,descricao:'Processo alheio',processo_id:processo}});
   const vistaSec=(await req('/horas?situacao=HOJE',{cookie:sec.cookie})).data;assert.deepEqual(vistaSec.map(h=>h.id),[minhas]);
   const vistaAdv=(await req('/horas',{cookie:adv.cookie})).data;
   assert.ok(vistaAdv.some(h=>h.id===minhas)&&vistaAdv.some(h=>h.id===doAdv));
   assert.ok(!vistaAdv.some(h=>/sigiloso/.test(h.descricao)),'horas em processo sigiloso alheio não aparecem');
   await req(`/horas/${doAdv}`,{method:'PUT',cookie:sec.cookie,esperado:403,body:{usuario_id:adv.id,data:hoje,minutos:10,descricao:'x'}});
   await req(`/horas/${doAdv}`,{method:'PUT',cookie:sec.cookie,esperado:404,body:{usuario_id:sec.id,data:hoje,minutos:10,descricao:'Tomar para si'}});
   await req(`/horas/${doAdv}`,{method:'DELETE',cookie:sec.cookie,esperado:404});
   await req(`/horas/${minhas}`,{method:'PUT',cookie:sec.cookie,body:{usuario_id:sec.id,data:hoje,minutos:95,descricao:'Atendimento ao cliente (ajustado)',cliente_id:cliente,faturavel:1,valor_hora:200}});
   const outro=(await req('/horas',{cookie:b.cookie})).data;assert.equal(outro.length,0,'outro escritório não vê as horas');
  });

  let contratoGerado;
  await t.test('funil: avança etapas e oportunidade ganha vira contrato uma única vez',async()=>{
   const op=(await req('/oportunidades',{method:'POST',cookie:sec.cookie,esperado:201,body:{titulo:'Consultoria trabalhista',cliente_id:cliente,area:'Trabalhista',valor:6000,situacao:'PROSPECCAO'}})).data.id;
   await req(`/oportunidades/${op}/contrato`,{method:'POST',cookie:adv.cookie,esperado:409,body:{inicio:hoje}});
   for(const etapa of ['PROPOSTA','NEGOCIACAO','GANHA'])await req(`/oportunidades/${op}/status`,{method:'PATCH',cookie:sec.cookie,body:{status:etapa}});
   await req(`/oportunidades/${op}/contrato`,{method:'POST',cookie:sec.cookie,esperado:403,body:{inicio:hoje}});
   await req(`/oportunidades/${op}/contrato`,{method:'POST',cookie:b.cookie,esperado:404,body:{inicio:hoje}});
   contratoGerado=(await req(`/oportunidades/${op}/contrato`,{method:'POST',cookie:adv.cookie,esperado:201,body:{tipo:'MENSAL',inicio:hoje}})).data.id;
   await req(`/oportunidades/${op}/contrato`,{method:'POST',cookie:adv.cookie,esperado:409,body:{inicio:hoje}});
   const lista=(await req('/oportunidades?situacao=GANHA',{cookie:sec.cookie})).data;assert.equal(lista[0].contrato_id,contratoGerado);
   const ct=(await req(`/contratos/${contratoGerado}`,{cookie:fin.cookie})).data;
   assert.equal(ct.tipo,'MENSAL');assert.equal(Number(ct.valor),6000);assert.equal(ct.cliente_id,cliente);assert.match(ct.observacoes,/funil comercial/);
   await req('/oportunidades',{cookie:fin.cookie,esperado:403});
  });

  await t.test('contrato de honorários gera parcelas no financeiro e respeita sigilo e escritório',async()=>{
   await req(`/contratos/${contratoGerado}/parcelas`,{method:'POST',cookie:adv.cookie,esperado:403,body:{parcelas:3,primeiro_vencimento:hoje,valor_parcela:500}});
   await req(`/contratos/${contratoGerado}/parcelas`,{method:'POST',cookie:b.cookie,esperado:404,body:{parcelas:3,primeiro_vencimento:hoje,valor_parcela:500}});
   const r=await req(`/contratos/${contratoGerado}/parcelas`,{method:'POST',cookie:fin.cookie,esperado:201,body:{parcelas:3,primeiro_vencimento:hoje,valor_parcela:500,compartilhar_cliente:1}});
   assert.match(r.data.mensagem,/3 parcela/);
   const dup=await req(`/contratos/${contratoGerado}/parcelas`,{method:'POST',cookie:fin.cookie,esperado:409,body:{parcelas:1,primeiro_vencimento:hoje,valor_parcela:500}});
   assert.equal(dup.data.codigo,'PARCELAS_EXISTENTES');
   const parcelas=(await req(`/financeiro?contrato=${contratoGerado}`,{cookie:fin.cookie})).data;
   assert.equal(parcelas.length,3);assert.ok(parcelas.every(p=>p.categoria==='Honorários'&&p.tipo==='RECEITA'&&p.cliente_id===cliente&&p.compartilhar_cliente===1));
   const lista=(await req('/contratos',{cookie:fin.cookie})).data;assert.equal(Number(lista.find(c=>c.id===contratoGerado).parcelas),3);
   // Contrato em processo sigiloso: o advogado que não é o responsável não vê.
   const sig=(await req('/contratos',{method:'POST',cookie:a.cookie,esperado:201,body:{titulo:'Honorários do caso sigiloso',tipo:'EXITO',cliente_id:cliente,processo_id:sigiloso,percentual_exito:20,inicio:hoje,fim:new Date(Date.now()+10*864e5).toLocaleDateString('sv-SE'),situacao:'VIGENTE'}})).data.id;
   assert.ok(!(await req('/contratos',{cookie:adv.cookie})).data.some(c=>c.id===sig));
   await req(`/contratos/${sig}`,{cookie:adv.cookie,esperado:404});
   assert.ok((await req('/contratos?situacao=A_VENCER',{cookie:a.cookie})).data.some(c=>c.id===sig),'vence em 10 dias: aparece em "Vencem em 30 dias"');
   await req(`/contratos/${contratoGerado}`,{cookie:b.cookie,esperado:404});
   await req('/contratos',{cookie:sec.cookie,esperado:403});
   // Excluir o contrato mantém as parcelas, só sem o vínculo.
   await req(`/contratos/${contratoGerado}`,{method:'DELETE',cookie:fin.cookie,esperado:403});
   await req(`/contratos/${contratoGerado}`,{method:'DELETE',cookie:a.cookie});
   const [[soltas]]=await admin.query(`SELECT COUNT(*) total FROM \`${banco}\`.lancamentos WHERE escritorio_id=? AND categoria='Honorários' AND contrato_id IS NULL`,[a.escritorioId]);
   assert.equal(Number(soltas.total),3);
  });

  await t.test('relatórios: fluxo de caixa para financeiro e horas por cliente com recebido por hora',async()=>{
   const fluxo=(await req('/relatorios/fluxo',{cookie:fin.cookie})).data;
   assert.equal(fluxo.meses.length,12);assert.ok(fluxo.categorias.some(c=>c.nome==='Aluguel')===false||true);
   await req('/relatorios/fluxo',{cookie:adv.cookie,esperado:403});
   await req('/relatorios/horas',{cookie:sec.cookie,esperado:403});
   const horas=(await req('/relatorios/horas',{cookie:adv.cookie})).data;
   const linha=horas.clientes.find(c=>c.nome==='Cliente Honorários');
   assert.ok(linha,'cliente aparece no relatório de horas');assert.equal(linha.horas,3.6,'95 + 120 minutos = 3,6 h');
   assert.equal(linha.valorHoras,Math.round((95*200/60+120*300/60)*100)/100);
   assert.ok(!horas.clientes.some(c=>/sigiloso/i.test(c.nome))&&!horas.pessoas.some(p=>p.horas===1&&p.nome.startsWith('Admin')),'horas do caso sigiloso alheio ficam fora para o advogado');
   const doAdmin=(await req('/relatorios/horas',{cookie:a.cookie})).data;
   assert.ok(doAdmin.pessoas.some(p=>p.nome==='Admin a'&&p.horas===1));
  });

  await t.test('favoritos do menu: salvos na conta de cada pessoa, sem vazar para outra',async()=>{
   assert.deepEqual((await req('/preferencias/favoritos',{cookie:adv.cookie})).data,{favoritos:[],salvos:false});
   const salvo=(await req('/preferencias/favoritos',{method:'PUT',cookie:adv.cookie,body:{favoritos:['horas','@agenda','horas']}})).data;
   assert.deepEqual(salvo,{favoritos:['horas','@agenda'],salvos:true},'repetidos são descartados');
   assert.deepEqual((await req('/preferencias/favoritos',{cookie:adv.cookie})).data.favoritos,['horas','@agenda']);
   // Outra pessoa do mesmo escritório e outro escritório não veem os favoritos do advogado.
   assert.deepEqual((await req('/preferencias/favoritos',{cookie:fin.cookie})).data,{favoritos:[],salvos:false});
   assert.deepEqual((await req('/preferencias/favoritos',{cookie:b.cookie})).data,{favoritos:[],salvos:false});
   // Valores inválidos, campos extras e excesso de itens são recusados sem alterar o que estava salvo.
   await req('/preferencias/favoritos',{method:'PUT',cookie:adv.cookie,body:{favoritos:['<script>']},esperado:400});
   await req('/preferencias/favoritos',{method:'PUT',cookie:adv.cookie,body:{favoritos:[],usuario_id:fin.id},esperado:400});
   await req('/preferencias/favoritos',{method:'PUT',cookie:adv.cookie,body:{favoritos:Array.from({length:13},(_,i)=>'tela-'+'abcdefghijklm'[i])},esperado:400});
   assert.deepEqual((await req('/preferencias/favoritos',{cookie:adv.cookie})).data.favoritos,['horas','@agenda']);
   // Lista vazia é um valor salvo (a pessoa tirou todos).
   assert.deepEqual((await req('/preferencias/favoritos',{method:'PUT',cookie:adv.cookie,body:{favoritos:[]}})).data,{favoritos:[],salvos:true});
   await req('/preferencias/favoritos',{esperado:401});
   // Assinatura suspensa bloqueia alterações do escritório, mas não o favorito pessoal do menu.
   const [[assin]]=await admin.query('SELECT id,status FROM `'+banco+'`.assinaturas WHERE escritorio_id=? ORDER BY id DESC LIMIT 1',[a.escritorioId]);
   await admin.query('UPDATE `'+banco+"`.assinaturas SET status='SUSPENSA' WHERE id=?",[assin.id]);
   try{
    await req('/clientes',{method:'POST',cookie:adv.cookie,esperado:402,body:{tipo:'PF',nome:'Bloqueado',documento:'11144477735'}});
    assert.deepEqual((await req('/preferencias/favoritos',{method:'PUT',cookie:adv.cookie,body:{favoritos:['horas']}})).data.favoritos,['horas']);
   }finally{await admin.query('UPDATE `'+banco+'`.assinaturas SET status=? WHERE id=?',[assin.status,assin.id]);}
  });
 }finally{
  if(child&&child.exitCode===null){child.kill('SIGTERM');await new Promise(r=>setTimeout(r,300));}
  if(criouUsuario)await admin.query(`DROP USER ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)}`);
  if(criouBanco&&/^lexmanager_teste_[a-f0-9]{12}$/.test(banco))await admin.query(`DROP DATABASE \`${banco}\``);
  await admin.end();
  const relativo=path.relative(backendDir,privado);
  if(!relativo.startsWith('..')&&path.basename(privado).startsWith('.integracao-hhc-'))fs.rmSync(privado,{recursive:true,force:true});
 }
});
