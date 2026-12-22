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
import http from 'node:http';
import {hostContaTeste} from './helpers/mysql-fixture.mjs';

// PublicaÃ§Ãµes do DJEN (02/12/2026): OABs monitoradas, importaÃ§Ã£o sem duplicar, ligaÃ§Ã£o ao processo
// pelo nÃºmero, sigilo, estagiÃ¡rio, leitura e isolamento entre escritÃ³rios. MySQL real e descartÃ¡vel;
// o "DJEN" Ã© um servidor local falso (DJEN_API_URL), entÃ£o nenhum dado sai para o CNJ.
test('publicaÃ§Ãµes do DJEN com MySQL dedicado e DJEN simulado',{timeout:240000},async t=>{
 const hostUsuario=hostContaTeste();
 const token=randomBytes(6).toString('hex');
 const banco=`lexmanager_teste_${token}`,usuario=`lex_djn_${token}`;
 assert.match(banco,/^lexmanager_teste_[a-f0-9]{12}$/);
 const privado=fs.mkdtempSync(path.join(backendDir,'.integracao-djn-'));
 const migrationEnv=path.join(backendDir,'.env.migracao');
 const adminEnv=fs.existsSync(migrationEnv)?dotenv.parse(fs.readFileSync(migrationEnv)):{};
 const config={...conexaoBanco(),...(adminEnv.DB_USER?{user:adminEnv.DB_USER,password:adminEnv.DB_PASSWORD}:{}),database:banco};
 const admin=await mysql.createConnection({...config,database:undefined});
 let criouBanco=false,criouUsuario=false,child,output='',djen;
 try{
  const [existe]=await admin.execute('SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?',[banco]);
  assert.equal(existe.length,0);
  await admin.query(`CREATE DATABASE \`${banco}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);criouBanco=true;
  await aplicarMigracoes({instalar:true,config,log:()=>{}});
  // A migraÃ§Ã£o nova pode ser repetida sem efeito.
  await admin.query(`DELETE FROM \`${banco}\`.esquema_migracoes WHERE arquivo='migracao_publicacoes_djen_2026_12_02.sql'`);
  await aplicarMigracoes({arquivos:['migracao_publicacoes_djen_2026_12_02.sql'],config,log:()=>{}});
  // The cursor migration was applied by the installer above; replay it through
  // the migration runner to verify the recorded checksum makes the operation safe.
  await aplicarMigracoes({arquivos:['migracao_djen_cursor_2026_12_03.sql'],config,log:()=>{}});
  // DJEN falso: responde como a API do CNJ e registra o que foi pedido.
  const pedidos=[];
  const comunicacao=(id,numero,texto,link='https://eproc1g.tjsp.jus.br/doc?'+id)=>({id,data_disponibilizacao:'2026-12-01',siglaTribunal:'TJSP',tipoComunicacao:'IntimaÃ§Ã£o',tipoDocumento:'Despacho',
   nomeOrgao:'1Âª Vara CÃ­vel',nomeClasse:'PROCEDIMENTO COMUM',numero_processo:numero.replace(/\D/g,''),numeroprocessocommascara:numero,texto,link,
   destinatarios:[{nome:'CLIENTE DJEN',polo:'A'}],destinatarioadvogados:[{advogado:{nome:'ADV TESTE',numero_oab:'123456',uf_oab:'SP'}}]});
  djen=http.createServer((rq,rs)=>{
   const u=new URL(rq.url,'http://x');pedidos.push(Object.fromEntries(u.searchParams));
   const itens=u.searchParams.get('numeroOab')==='123456'?[
    comunicacao(9001,'1000001-11.2026.8.26.0100','<p>Intime-se a parte autora para r&eacute;plica no prazo de <b>15 dias</b>.</p><script>alert(1)</script>'),
    comunicacao(9002,'1000002-22.2026.8.26.0100','<p>Processo sigiloso: manifeste-se.</p>'),
    comunicacao(9003,'9999999-99.2026.8.26.0100','<p>Processo ainda n&atilde;o cadastrado.</p>','javascript:alert(1)'),
    comunicacao(9003,'9999999-99.2026.8.26.0100','<p>Repetida na mesma resposta.</p>')]:[];
   rs.writeHead(200,{'Content-Type':'application/json'});rs.end(JSON.stringify({status:'success',count:itens.length,items:itens}));
  });
  await new Promise(r=>djen.listen(0,'127.0.0.1',r));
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
   STORAGE_DIR:path.join(privado,'documentos'),NOTIFICACOES_ATIVAS:'false',DJEN_API_URL:`http://127.0.0.1:${djen.address().port}/api/v1/comunicacao`,DJEN_SINCRONIZACAO_ATIVA:'true',COBRANCA_CONCILIACAO_ATIVA:'false',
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
  const senha='Senha-Publicacoes-2026!';
  const hoje=new Date().toLocaleDateString('sv-SE');
  const criarEscritorio=async rotulo=>{
   const email=`admin-${rotulo}@djn.invalid`;
   const c=await req('/auth/cadastro',{method:'POST',esperado:201,body:{nome:'Admin '+rotulo,nomeEscritorio:'EscritÃ³rio '+rotulo,email,senha,aceiteTermos:true}});
   await req('/auth/confirmar-codigo',{method:'POST',body:{email,codigo:c.data.codigoDev}});
   const l=await req('/auth/login',{method:'POST',body:{email,senha}});return {cookie:l.cookie,...l.data.usuario};
  };
  const a=await criarEscritorio('a'),b=await criarEscritorio('b');

  const hash=await bcrypt.hash(senha,4),pessoas={};
  for(const papel of ['ADVOGADO','ESTAGIARIO','SECRETARIA','FINANCEIRO']){
   const email=`${papel.toLowerCase()}@djn.invalid`;
   await admin.query(`INSERT INTO \`${banco}\`.usuarios(escritorio_id,nome,email,senha_hash,papel,ativo,email_verificado_em) VALUES(?,?,?,?,?,1,NOW())`,[a.escritorioId,'Pessoa '+papel,email,hash,papel]);
   const l=await req('/auth/login',{method:'POST',body:{email,senha}});pessoas[papel]={cookie:l.cookie,...l.data.usuario};
  }
  const adv=pessoas.ADVOGADO,est=pessoas.ESTAGIARIO,sec=pessoas.SECRETARIA,fin=pessoas.FINANCEIRO;
  const cliente=(await req('/clientes',{method:'POST',cookie:a.cookie,esperado:201,body:{tipo:'PF',nome:'Cliente DJEN',documento:'52998224725'}})).data.id;
  const comum=(await req('/processos',{method:'POST',cookie:a.cookie,esperado:201,body:{numero:'1000001-11.2026.8.26.0100',titulo:'AÃ§Ã£o comum',cliente_id:cliente,responsavel_id:adv.id,situacao:'ATIVO'}})).data.id;
  const sigiloso=(await req('/processos',{method:'POST',cookie:a.cookie,esperado:201,body:{numero:'1000002-22.2026.8.26.0100',titulo:'Caso sigiloso',cliente_id:cliente,responsavel_id:a.id,situacao:'ATIVO',sigilo:1}})).data.id;
  const esperarBusca=async cookie=>{for(let i=0;i<100;i++){const r=(await req('/publicacoes/termos',{cookie})).data;if(!r.sincronizando)return r;await new Promise(x=>setTimeout(x,100));}throw Error('busca nÃ£o terminou');};

  await t.test('OAB monitorada: validaÃ§Ã£o, permissÃ£o e primeira busca importa sem duplicar',async()=>{
   await req('/publicacoes/termos',{method:'POST',cookie:a.cookie,esperado:400,body:{numero_oab:'12a',uf_oab:'SP'}});
   await req('/publicacoes/termos',{method:'POST',cookie:a.cookie,esperado:400,body:{numero_oab:'123',uf_oab:'XX'}});
   await req('/publicacoes/termos',{method:'POST',cookie:sec.cookie,esperado:403,body:{numero_oab:'123456',uf_oab:'SP'}});
   await req('/publicacoes/termos',{cookie:fin.cookie,esperado:403});
   await req('/publicacoes/termos',{method:'POST',cookie:adv.cookie,esperado:201,body:{numero_oab:'0123456',uf_oab:'sp',nome:'Adv Teste'}});
   await req('/publicacoes/termos',{method:'POST',cookie:a.cookie,esperado:409,body:{numero_oab:'123456',uf_oab:'SP'}});
   const termos=await esperarBusca(a.cookie);
   assert.equal(termos.itens.length,1);assert.equal(termos.itens[0].numero_oab,'123456','zeros Ã  esquerda saem');assert.equal(termos.itens[0].ultimo_erro,null);
   const q=pedidos[0];assert.equal(q.numeroOab,'123456');assert.equal(q.ufOab,'SP');assert.ok(q.dataDisponibilizacaoInicio<q.dataDisponibilizacaoFim);
   const todas=(await req('/publicacoes?situacao=todas',{cookie:a.cookie})).data;
   assert.equal(todas.total,3,'a repetida na resposta entra uma vez sÃ³');
   const p1=todas.itens.find(p=>p.numero_processo_mascara==='1000001-11.2026.8.26.0100');
   assert.equal(p1.processo_id,comum,'ligada ao processo pelo número');assert.match(p1.texto,/réplica no prazo de 15 dias\./);assert.ok(!p1.texto.includes('alert'));
   assert.equal(p1.link,'https://eproc1g.tjsp.jus.br/doc?9001');
   const p3=todas.itens.find(p=>p.numero_processo_mascara==='9999999-99.2026.8.26.0100');
   assert.equal(p3.processo_id,null);assert.equal(p3.link,null,'link perigoso Ã© descartado');
   assert.equal((await req('/publicacoes/contador',{cookie:a.cookie})).data.naoLidas,3);
  });

  await t.test('sigilo e estagiÃ¡rio: cada um vÃª sÃ³ o que pode',async()=>{
   const doAdv=(await req('/publicacoes?situacao=todas',{cookie:adv.cookie})).data;
   assert.equal(doAdv.total,2,'advogado nÃ£o vÃª a do processo sigiloso de outro responsÃ¡vel');
   assert.ok(!doAdv.itens.some(p=>p.processo_id===sigiloso));
   const doEst=(await req('/publicacoes?situacao=todas',{cookie:est.cookie})).data;
   assert.deepEqual(doEst.itens.map(p=>p.processo_id),[null],'estagiÃ¡rio: sÃ³ a ainda sem processo');
   const sigilosa=(await req('/publicacoes?situacao=todas',{cookie:a.cookie})).data.itens.find(p=>p.processo_id===sigiloso);
   await req(`/publicacoes/${sigilosa.id}/lida`,{method:'PATCH',cookie:adv.cookie,esperado:404,body:{lida:true}});
   assert.equal((await req('/publicacoes/contador',{cookie:adv.cookie})).data.naoLidas,2);
   await req('/publicacoes?situacao=todas',{cookie:fin.cookie,esperado:403});
  });

  await t.test('leitura, ligaÃ§Ã£o manual, busca no texto, isolamento e nova rodada sem duplicar',async()=>{
   const lista=(await req('/publicacoes?situacao=todas',{cookie:a.cookie})).data.itens;
   const semProcesso=lista.find(p=>p.processo_id===null),comumPub=lista.find(p=>p.processo_id===comum);
   await req(`/publicacoes/${comumPub.id}/lida`,{method:'PATCH',cookie:sec.cookie,body:{lida:true}});
   const naoLidas=(await req('/publicacoes',{cookie:a.cookie})).data;
   assert.equal(naoLidas.total,2);assert.ok(!naoLidas.itens.some(p=>p.id===comumPub.id));
   const lida=(await req('/publicacoes?situacao=todas',{cookie:a.cookie})).data.itens.find(p=>p.id===comumPub.id);
   assert.equal(lida.lida_por_nome,'Pessoa SECRETARIA');
   await req(`/publicacoes/${semProcesso.id}/vincular`,{method:'POST',cookie:sec.cookie,esperado:403,body:{processo_id:comum}});
   await req(`/publicacoes/${semProcesso.id}/vincular`,{method:'POST',cookie:adv.cookie,esperado:400,body:{processo_id:sigiloso}});
   await req(`/publicacoes/${semProcesso.id}/vincular`,{method:'POST',cookie:adv.cookie,body:{processo_id:comum}});
   assert.equal((await req(`/publicacoes?situacao=todas&processo=${comum}`,{cookie:adv.cookie})).data.total,2);
   assert.equal((await req('/publicacoes?situacao=todas&q='+encodeURIComponent('ainda não cadastrado'),{cookie:a.cookie})).data.total,1);
   // Outro escritÃ³rio nÃ£o vÃª nada e nÃ£o altera nada.
   assert.equal((await req('/publicacoes?situacao=todas',{cookie:b.cookie})).data.total,0);
   await req(`/publicacoes/${semProcesso.id}/lida`,{method:'PATCH',cookie:b.cookie,esperado:404,body:{lida:true}});
   assert.equal((await req('/publicacoes/termos',{cookie:b.cookie})).data.itens.length,0);
   // Busca manual de novo: as mesmas comunicaÃ§Ãµes nÃ£o duplicam; segunda busca seguida Ã© recusada.
    const [obtida]=await admin.query("SELECT GET_LOCK('lexmanager_djen',0) AS ok");assert.equal(Number(obtida[0].ok),1);
   try{
    const bloqueada=await req('/publicacoes/sincronizar',{method:'POST',cookie:a.cookie,esperado:202});
    assert.match(bloqueada.data.mensagem,/outra instancia/i);
    assert.equal((await req('/publicacoes/termos',{cookie:a.cookie})).data.sincronizando,true,'status consulta a trava compartilhada');
   }finally{await admin.query("SELECT RELEASE_LOCK('lexmanager_djen')");}
   await req('/publicacoes/sincronizar',{method:'POST',cookie:a.cookie,esperado:202});
   await esperarBusca(a.cookie);
   assert.equal((await req('/publicacoes?situacao=todas',{cookie:a.cookie})).data.total,3);
   await req('/publicacoes/sincronizar',{method:'POST',cookie:a.cookie,esperado:429});
   // Auditoria registra a OAB monitorada.
   const [aud]=await admin.query(`SELECT acao FROM \`${banco}\`.auditoria WHERE escritorio_id=? AND acao IN ('CRIAR_TERMO_DJEN','VINCULAR_PUBLICACAO')`,[a.escritorioId]);
   assert.deepEqual(aud.map(x=>x.acao).sort(),['CRIAR_TERMO_DJEN','VINCULAR_PUBLICACAO']);
   // Parar de monitorar mantÃ©m as publicaÃ§Ãµes.
   const termo=(await req('/publicacoes/termos',{cookie:a.cookie})).data.itens[0];
   await req('/publicacoes/termos/'+termo.id,{method:'DELETE',cookie:a.cookie});
   assert.equal((await req('/publicacoes/termos',{cookie:a.cookie})).data.itens.length,0);
   assert.equal((await req('/publicacoes?situacao=todas',{cookie:a.cookie})).data.total,3);
  });
  await t.test('resumes a partial search from its persisted page cursor',async()=>{
   process.env.DB_HOST=config.host;process.env.DB_PORT=String(config.port);process.env.DB_NAME=banco;process.env.DB_USER=usuario;process.env.DB_PASSWORD=password;
   process.env.DB_SSL=config.ssl?'true':'false';
   const {sincronizarTermo}=await import('../dist/services/djen.js');
   const {pool}=await import('../dist/config/database.js');
   try{
    const [criada]=await admin.execute(`INSERT INTO \`${banco}\`.djen_termos(escritorio_id,numero_oab,uf_oab) VALUES(?,?,?)`,[a.escritorioId,'7777777','SP']);
    const id=criada.insertId;
    const termo=async()=>{const [r]=await admin.execute(`SELECT id,escritorio_id,numero_oab,uf_oab,CAST(sincronizado_ate AS CHAR) sincronizado_ate,CAST(busca_de AS CHAR) busca_de,CAST(busca_ate AS CHAR) busca_ate,pagina_pendente FROM \`${banco}\`.djen_termos WHERE id=?`,[id]);return r[0];};
    const pagina=(primeiro,total)=>Array.from({length:total},(_,i)=>({id:primeiro+i,data_disponibilizacao:hoje,siglaTribunal:'TJSP',texto:'Pagination test'}));
    const primeira=await sincronizarTermo(await termo(),{pausa:0,maxPaginas:1,buscar:async url=>{assert.equal(new URL(url).searchParams.get('pagina'),'1');return {ok:true,status:200,json:async()=>({items:pagina(700000,100)})};}});
     assert.match(primeira.erro,/pagina 2/);
    let salvo=await termo();assert.equal(Number(salvo.pagina_pendente),2);assert.ok(salvo.busca_de);assert.ok(salvo.busca_ate);
    const dataFinal=salvo.busca_ate,paginas=[];
    const retomada=await sincronizarTermo(salvo,{pausa:0,maxPaginas:1,buscar:async url=>{const page=new URL(url).searchParams.get('pagina');paginas.push(page);return {ok:true,status:200,json:async()=>({items:pagina(700100,1)})};}});
    assert.equal(retomada.erro,null);assert.deepEqual(paginas,['2']);
    salvo=await termo();assert.equal(salvo.busca_de,null);assert.equal(salvo.busca_ate,null);assert.equal(Number(salvo.pagina_pendente),1);assert.equal(String(salvo.sincronizado_ate),dataFinal);
    const [[contagem]]=await admin.query(`SELECT COUNT(*) contagem FROM \`${banco}\`.publicacoes WHERE termo_id=?`,[id]);assert.equal(Number(contagem.contagem),101);
   }finally{await pool.end();}
  });
 }finally{
  if(child&&child.exitCode===null){child.kill('SIGTERM');await new Promise(r=>setTimeout(r,300));}
  if(djen)await new Promise(r=>djen.close(r));
  if(criouUsuario)await admin.query(`DROP USER ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)}`);
  if(criouBanco&&/^lexmanager_teste_[a-f0-9]{12}$/.test(banco))await admin.query(`DROP DATABASE \`${banco}\``);
  await admin.end();
  const relativo=path.relative(backendDir,privado);
  if(!relativo.startsWith('..')&&path.basename(privado).startsWith('.integracao-djn-'))fs.rmSync(privado,{recursive:true,force:true});
 }
});
