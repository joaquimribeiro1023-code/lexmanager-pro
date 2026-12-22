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
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import {gunzipSync} from 'node:zlib';
import {backendDir,conexaoBanco} from '../scripts/lib/ambiente.mjs';
import {aplicarMigracoes} from '../scripts/migrar.mjs';
import {totp} from '../dist/services/mfa.js';
import {criarServicoCobranca} from '../dist/services/conciliacaoCobranca.js';
import {pool as poolCompartilhado} from '../dist/config/database.js';
import {hostContaTeste} from './helpers/mysql-fixture.mjs';

test('fluxos HTTP e isolamento com MySQL dedicado, sem e-mail ou pagamentos externos', {timeout:180000}, async t => {
  const hostUsuario=hostContaTeste();
  const token=randomBytes(6).toString('hex');
  const banco=`lexmanager_teste_${token}`, usuario=`lex_e2e_${token}`;
  assert.match(banco,/^lexmanager_teste_[a-f0-9]{12}$/);
  const privado=fs.mkdtempSync(path.join(backendDir,'.integracao-'));
  const migrationEnv=path.join(backendDir,'.env.migracao');
  const adminEnv=fs.existsSync(migrationEnv)?dotenv.parse(fs.readFileSync(migrationEnv)):{};
  const config={...conexaoBanco(),...(adminEnv.DB_USER?{user:adminEnv.DB_USER,password:adminEnv.DB_PASSWORD}:{}),database:banco};
  const admin=await mysql.createConnection({...config,database:undefined});
  let criouBanco=false,criouUsuario=false,child,appPool;
  let output='';
  try{
    const [existing]=await admin.execute('SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?',[banco]);
    assert.equal(existing.length,0,'O banco de teste deve ser novo.');
    await admin.query(`CREATE DATABASE \`${banco}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);criouBanco=true;
    await aplicarMigracoes({instalar:true,config,log:()=>{}});
    const password=randomBytes(32).toString('hex');
    await admin.query(`CREATE USER ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)} IDENTIFIED BY ${mysql.escape(password)}`);criouUsuario=true;
    await admin.query(`GRANT SELECT,INSERT,UPDATE,DELETE ON \`${banco}\`.* TO ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)}`);
    appPool=mysql.createPool({...config,user:usuario,password,connectionLimit:5,dateStrings:true});
    const probe=net.createServer();
    await new Promise((resolve,reject)=>{probe.once('error',reject);probe.listen(0,'127.0.0.1',resolve);});
    const port=probe.address().port;
    await new Promise(resolve=>probe.close(resolve));
    const base=`http://127.0.0.1:${port}`;
    const segredoJwt=randomBytes(48).toString('hex');
    const envFile=path.join(privado,'.env');fs.writeFileSync(envFile,'# ambiente dedicado\n');
    const env={...process.env,NODE_ENV:'development',DOTENV_CONFIG_PATH:envFile,PORT:String(port),APP_PUBLIC_URL:base,
      DB_HOST:config.host,DB_PORT:String(config.port),DB_NAME:banco,DB_USER:usuario,DB_PASSWORD:password,
      JWT_SECRET:segredoJwt,MFA_ENCRYPTION_KEY:randomBytes(32).toString('hex'),DEV_AUTO_VERIFY_EMAIL:'false',
      STORAGE_DIR:path.join(privado,'documentos'),NOTIFICACOES_ATIVAS:'false',COBRANCA_CONCILIACAO_ATIVA:'false',
      EMAIL_FROM:'',RESEND_API_KEY:'',SMTP_HOST:'',SMTP_USER:'',SMTP_PASSWORD:'',MP_ACCESS_TOKEN:'',MP_WEBHOOK_SECRET:'',DATAJUD_API_KEY:'',CLAMSCAN_PATH:'',TRUST_PROXY:'0',OPERADOR_NOME:'Operador de teste & filhos'};
    for(const key of Object.keys(env))if(key.endsWith('_FILE'))delete env[key];
    child=spawn(process.execPath,['dist/server.js'],{cwd:backendDir,env,shell:false,stdio:['ignore','pipe','pipe']});
    child.stdout.on('data',chunk=>{output=(output+chunk.toString()).slice(-12000);});
    child.stderr.on('data',chunk=>{output=(output+chunk.toString()).slice(-12000);});
    child.once('error',()=>{});
    let ready=false;
    for(let i=0;i<300;i++){
      if(child.exitCode!==null)throw Error('Servidor de teste encerrou: '+output);
      try{const r=await fetch(base+'/api/v1/ready');if(r.status===200){ready=true;break;}}catch{}
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    assert.ok(ready,'Servidor de teste deve ficar pronto: '+output);
    const request=async(route,{method='GET',body,cookie,form,expected=200,csrf=true}={})=>{
      const headers={};if(csrf)headers['X-Lex-Request']='1';if(cookie)headers.Cookie=cookie;
      if(body!==undefined)headers['Content-Type']='application/json';
      const response=await fetch(base+'/api/v1'+route,{method,headers,body:form|| (body!==undefined?JSON.stringify(body):undefined)});
      const text=await response.text();let data;try{data=JSON.parse(text);}catch{data=text;}
      assert.equal(response.status,expected,`${method} ${route}: esperado ${expected}; recebeu ${response.status}; ${data?.erro||''}`);
      const setCookie=response.headers.getSetCookie()[0];
      return {data,cookie:setCookie?.split(';')[0],response};
    };
    const senha='Senha-Integracao-2026!';
    let a,b,clienteA,clienteB,processoA,processoB,processoSigiloso,documento,portal;
    const colaboradores={};
    await t.test('instalação repetida não altera preços e prontidão verifica esquema completo',async()=>{
      await aplicarMigracoes({instalar:true,config,log:()=>{}});
      await request('/health');await request('/ready');
      await request('/auth/cadastro',{method:'POST',body:{},csrf:false,expected:403});
      for(const route of ['/termos.html','/termos%2ehtml','/%74ermos.html','/foo%2f..%2ftermos.html']){
        const response=await fetch(base+route),html=await response.text();
        assert.equal(response.status,200);assert.ok(html.includes('Operador de teste &amp; filhos'));
        assert.ok(!html.includes('[RAZÃO SOCIAL OU NOME DO OPERADOR]'));
      }
    });
    await t.test('desenvolvimento HTTP preserva CSP sem forçar HTTPS e aceita somente origens autorizadas',async()=>{
      const pagina=await fetch(base+'/login.html');assert.equal(pagina.status,200);
      const politica=pagina.headers.get('content-security-policy');assert.ok(politica,'A página de login deve manter a CSP.');
      const diretivas=new Map(politica.split(';').map(item=>item.trim().split(/\s+/)).map(([nome,...valores])=>[nome,valores]));
      assert.equal(diretivas.has('upgrade-insecure-requests'),false,'HTTP de desenvolvimento não deve converter scripts e estilos para HTTPS.');
      assert.equal(pagina.headers.has('strict-transport-security'),false,'Desenvolvimento HTTP não deve persistir obrigação de HTTPS.');
      for(const nome of ['default-src','script-src','connect-src','form-action'])assert.deepEqual(diretivas.get(nome),["'self'"],nome);
      for(const nome of ['object-src','frame-ancestors','base-uri'])assert.deepEqual(diretivas.get(nome),["'none'"],nome);
      const tentar=async(headers,esperado)=>{
        const resposta=await fetch(base+'/api/v1/auth/login',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:'{}'});
        assert.equal(resposta.status,esperado,`Origem ${headers.Origin||'(ausente)'} deve responder ${esperado}.`);
        return resposta;
      };
      // Corpo inválido chega à validação somente se passou pela proteção de
      // origem. Não é necessário usar credenciais nem alterar contas neste teste.
      await tentar({Origin:base,'X-Lex-Request':'1'},400);
      const outraPorta=port===65535?port-1:port+1;
      for(const origem of [`http://192.0.2.99:${port}`,`http://127.0.0.2:${port}`,`http://127.0.0.1:${outraPorta}`,`https://127.0.0.1:${port}`,'null']){
        await tentar({Origin:origem,'X-Lex-Request':'1'},403);
      }
      await tentar({Origin:base},403);
      await tentar({Origin:base,'X-Lex-Request':'1','Sec-Fetch-Site':'cross-site'},403);
    });
    await t.test('cadastro, confirmação e login de dois escritórios',async()=>{
      const criar=async(sufixo)=>{
        const email=`escritorio-${sufixo}@teste.invalid`;
        const cadastro=await request('/auth/cadastro',{method:'POST',expected:201,body:{nome:`Administrador ${sufixo}`,nomeEscritorio:`Escritório ${sufixo}`,email,senha,aceiteTermos:true}});
        assert.match(cadastro.data.codigoDev||'',/^\d{6}$/,'Desenvolvimento local deve devolver o código de confirmação.');
        assert.equal(cadastro.data.confirmarPorCodigo,true);assert.equal(cadastro.data.linkDev,undefined);
        await request('/auth/login',{method:'POST',body:{email,senha},expected:403});
        const errado=cadastro.data.codigoDev==='000000'?'111111':'000000';
        await request('/auth/confirmar-codigo',{method:'POST',body:{email,codigo:errado},expected:400});
        await request('/auth/confirmar-codigo',{method:'POST',body:{email:'ninguem@teste.invalid',codigo:cadastro.data.codigoDev},expected:400});
        await request('/auth/confirmar-codigo',{method:'POST',body:{email,codigo:cadastro.data.codigoDev}});
        await request('/auth/confirmar-codigo',{method:'POST',body:{email,codigo:cadastro.data.codigoDev},expected:400});
        const login=await request('/auth/login',{method:'POST',body:{email,senha}});
        const cookie=login.response.headers.getSetCookie()[0];
        assert.ok(login.cookie);assert.match(cookie,/;\s*HttpOnly(?:;|$)/i);
        assert.match(cookie,/;\s*SameSite=Strict(?:;|$)/i);
        assert.doesNotMatch(cookie,/;\s*Secure(?:;|$)/i,'Cookie HTTP de desenvolvimento deve funcionar no IP da rede local.');
        return {email,cookie:login.cookie,...login.data.usuario};
      };
      a=await criar('a');b=await criar('b');assert.notEqual(a.escritorioId,b.escritorioId);
    });
    await t.test('CRUD, chaves entre escritórios e processos sigilosos',async()=>{
      const novoCliente=async(user,nome)=>(await request('/clientes',{method:'POST',cookie:user.cookie,expected:201,body:{tipo:'PF',nome,documento:'529.982.247-25'}})).data.id;
      clienteA=await novoCliente(a,'Cliente A');clienteB=await novoCliente(b,'Cliente B');
      const novoProcesso=async(user,cid,titulo,sigilo=0)=>(await request('/processos',{method:'POST',cookie:user.cookie,expected:201,body:{numero:titulo,titulo,cliente_id:cid,responsavel_id:user.id,situacao:'ATIVO',sigilo}})).data.id;
      processoA=await novoProcesso(a,clienteA,'Processo A');processoB=await novoProcesso(b,clienteB,'Processo B');
      processoSigiloso=await novoProcesso(a,clienteA,'Processo sigiloso',1);
      await request(`/processos/${processoA}`,{cookie:b.cookie,expected:404});
      await request(`/clientes/${clienteA}`,{cookie:b.cookie,expected:404});
      await request('/processos',{method:'POST',cookie:b.cookie,expected:400,body:{numero:'Inválido',titulo:'Vínculo externo',cliente_id:clienteA,responsavel_id:b.id,situacao:'ATIVO'}});
      const list=await request('/processos',{cookie:a.cookie});assert.ok(!list.data.some(p=>p.id===processoB));
    });
    await t.test('perfis, sigilo, CSRF e webhook sem assinatura',async()=>{
      const hashed=await bcrypt.hash(senha,12);
      for(const papel of ['ADVOGADO','ESTAGIARIO','SECRETARIA','FINANCEIRO']){
        const [result]=await admin.query(`INSERT INTO \`${banco}\`.usuarios(escritorio_id,nome,email,senha_hash,papel,ativo,email_verificado_em) VALUES(?,?,?,?,?,1,NOW())`,[a.escritorioId,papel,`${papel.toLowerCase()}@teste.invalid`,hashed,papel]);
        const jwtToken=jwt.sign({sub:String(result.insertId),v:0},segredoJwt,{algorithm:'HS256',expiresIn:'5m',issuer:'lexmanager',audience:'lexmanager-web'});
        const cookie=`lex_sessao=${jwtToken}`;
        colaboradores[papel]={id:result.insertId,cookie};
        await request('/administracao/resumo',{cookie,expected:403});
        if(papel==='FINANCEIRO')await request('/processos',{cookie,expected:403});
        else await request(`/processos/${processoSigiloso}`,{cookie,expected:404});
        if(papel==='ESTAGIARIO')await request(`/processos/${processoA}`,{cookie,expected:404});
      }
      await request('/tarefas',{method:'POST',cookie:a.cookie,csrf:false,body:{},expected:403});
      await request('/cobranca/webhook',{method:'POST',csrf:false,body:{type:'subscription_preapproval',data:{id:'123'}},expected:401});
    });
    await t.test('estagiário vê somente agenda dos próprios processos e altera somente seus prazos',async()=>{
      const estagiario=colaboradores.ESTAGIARIO;
      const processo=(await request('/processos',{method:'POST',cookie:a.cookie,expected:201,body:{numero:'Processo estágio',titulo:'Processo do estagiário',cliente_id:clienteA,responsavel_id:estagiario.id,situacao:'ATIVO'}})).data.id;
      const agendar=async(processoId,titulo)=>(await request('/agenda',{method:'POST',cookie:a.cookie,expected:201,body:{titulo,tipo:'REUNIAO',inicio:'2026-10-29T10:00',processo_id:processoId}})).data.id;
      const agendaAlheia=await agendar(processoA,'Compromisso de outra equipe');
      const agendaPropria=await agendar(processo,'Compromisso do estágio');
      await request(`/agenda/${agendaAlheia}`,{cookie:estagiario.cookie,expected:404});
      const lista=(await request('/agenda',{cookie:estagiario.cookie})).data;
      assert.ok(lista.some(item=>item.id===agendaPropria));assert.ok(!lista.some(item=>item.id===agendaAlheia));
      const dados={titulo:'Prazo da supervisão',origem:'Teste de autorização',processo_id:processo,responsavel_id:a.id,data_final:'2026-10-29T18:00',situacao:'ABERTO'};
      const prazo=(await request('/prazos',{method:'POST',cookie:a.cookie,expected:201,body:dados})).data.id;
      await request(`/prazos/${prazo}`,{cookie:estagiario.cookie});
      await request(`/prazos/${prazo}/status`,{method:'PATCH',cookie:estagiario.cookie,body:{status:'CONCLUIDO'},expected:404});
      await request(`/prazos/${prazo}`,{method:'PUT',cookie:estagiario.cookie,body:{...dados,responsavel_id:estagiario.id},expected:404});
      const intacto=(await request(`/prazos/${prazo}`,{cookie:a.cookie})).data;
      assert.equal(intacto.situacao,'ABERTO');assert.equal(intacto.responsavel_id,a.id);
      const proprio=(await request('/prazos',{method:'POST',cookie:estagiario.cookie,expected:201,body:{...dados,responsavel_id:estagiario.id}})).data.id;
      await request(`/prazos/${proprio}/status`,{method:'PATCH',cookie:estagiario.cookie,body:{status:'CONCLUIDO'}});
      assert.equal((await request(`/prazos/${proprio}`,{cookie:a.cookie})).data.situacao,'CONCLUIDO');
    });
    await t.test('atrasos aparecem nos filtros e no painel sem contar itens concluídos ou sigilosos alheios',async()=>{
      const dados={origem:'Controle de atrasos',responsavel_id:a.id,data_final:'2001-01-01T10:00',situacao:'ABERTO'};
      const criar=async(body)=>(await request('/prazos',{method:'POST',cookie:a.cookie,expected:201,body})).data.id;
      const aberto=await criar({...dados,titulo:'Prazo vencido aberto',processo_id:processoA});
      const concluido=await criar({...dados,titulo:'Prazo vencido concluído',processo_id:processoA,situacao:'CONCLUIDO'});
      const sigiloso=await criar({...dados,titulo:'Prazo vencido sigiloso',processo_id:processoSigiloso});
      const tarefaDados={titulo:'Tarefa vencida',responsavel_id:a.id,prioridade:'ALTA',situacao:'EM_ANDAMENTO',data_entrega:'2001-01-01T10:00'};
      const tarefa=(await request('/tarefas',{method:'POST',cookie:a.cookie,expected:201,body:tarefaDados})).data.id;
      const semData=(await request('/tarefas',{method:'POST',cookie:a.cookie,expected:201,body:{...tarefaDados,data_entrega:null}})).data.id;
      const tarefas=(await request('/tarefas?situacao=VENCIDO',{cookie:a.cookie})).data;
      assert.ok(tarefas.some(item=>item.id===tarefa));assert.ok(!tarefas.some(item=>item.id===semData));
      const prazos=(await request('/prazos?situacao=VENCIDO',{cookie:colaboradores.ADVOGADO.cookie})).data;
      assert.ok(prazos.some(item=>item.id===aberto));
      assert.ok(!prazos.some(item=>[concluido,sigiloso].includes(item.id)));
      const painel=(await request('/dashboard',{cookie:colaboradores.ADVOGADO.cookie})).data;
      assert.equal(painel.prazosVencidos,prazos.length);assert.equal(painel.tarefasVencidas,tarefas.length);
      await request(`/tarefas/${tarefa}/status`,{method:'PATCH',cookie:a.cookie,body:{status:'CONCLUIDA'}});
      assert.ok(!(await request('/tarefas?situacao=VENCIDO',{cookie:a.cookie})).data.some(item=>item.id===tarefa));
    });
    await t.test('financeiro rejeita frações de centavo sem arredondamento silencioso',async()=>{
      const dados={descricao:'Honorários teste',tipo:'RECEITA',valor:12.345,vencimento:'2026-10-29',status:'PENDENTE',cliente_id:clienteA};
      await request('/financeiro',{method:'POST',cookie:a.cookie,body:dados,expected:400});
      for(const valor of [0.01,12.34,9999999999.99]){
        const id=(await request('/financeiro',{method:'POST',cookie:a.cookie,body:{...dados,valor},expected:201})).data.id;
        assert.equal(Number((await request(`/financeiro/${id}`,{cookie:a.cookie})).data.valor),valor);
      }
    });
    await t.test('upload, compartilhamento, portal e revogação de acesso',async()=>{
      const form=new FormData();form.append('processo_id',String(processoA));form.append('arquivo',new Blob(['%PDF-1.4\nDocumento de integração\n%%EOF'],{type:'application/pdf'}),'teste.pdf');
      documento=(await request('/documentos',{method:'POST',cookie:a.cookie,form,expected:201})).data.id;
      await request(`/documentos/${documento}/baixar`,{cookie:b.cookie,expected:404});
      await request(`/documentos/${documento}/compartilhar`,{method:'PATCH',cookie:a.cookie,body:{compartilhar:true}});
      const convite=await request('/portal/admin/convites',{method:'POST',cookie:a.cookie,expected:201,body:{clienteId:clienteA,email:'portal@teste.invalid'}});
      const linkPortal=new URL(convite.data.url);
      portal=await request('/portal/ativar',{method:'POST',expected:201,body:{token:new URLSearchParams(linkPortal.hash.slice(1)).get('token')||linkPortal.searchParams.get('token'),nome:'Cliente do portal',senha}});
      const resumo=await request('/portal/resumo',{cookie:portal.cookie});
      assert.ok(resumo.data.processos.some(p=>p.id===processoA));assert.ok(!resumo.data.processos.some(p=>p.id===processoSigiloso));
      assert.equal(resumo.data.documentos.length,1);
      await request('/clientes',{cookie:portal.cookie,expected:403});
      await request(`/portal/processos/${processoB}`,{cookie:portal.cookie,expected:404});
      const download=await request(`/portal/documentos/${documento}/baixar`,{cookie:portal.cookie});assert.match(download.data,/%PDF/);
      await request(`/documentos/${documento}/compartilhar`,{method:'PATCH',cookie:a.cookie,body:{compartilhar:false}});
      await request(`/portal/documentos/${documento}/baixar`,{cookie:portal.cookie,expected:404});
      await request(`/clientes/${clienteA}`,{method:'DELETE',cookie:a.cookie});
      await request('/portal/resumo',{cookie:portal.cookie,expected:401});
    });
    await t.test('cliente desativado pode ser recuperado com histórico, sem restaurar acesso ao portal',async()=>{
      const inativos=(await request('/clientes?situacao=INATIVO',{cookie:a.cookie})).data;
      assert.ok(inativos.some(cliente=>cliente.id===clienteA));
      assert.ok(!(await request('/clientes',{cookie:a.cookie})).data.some(cliente=>cliente.id===clienteA));
      assert.ok((await request('/clientes?situacao=TODOS',{cookie:a.cookie})).data.some(cliente=>cliente.id===clienteA));
      await request(`/clientes/${clienteA}`,{cookie:a.cookie,expected:404});
      await request(`/clientes/${clienteA}/reativar`,{method:'PATCH',cookie:b.cookie,expected:404});
      await request(`/clientes/${clienteA}/reativar`,{method:'PATCH',cookie:colaboradores.ESTAGIARIO.cookie,expected:403});
      await request(`/clientes/${clienteA}/reativar`,{method:'PATCH',cookie:colaboradores.SECRETARIA.cookie});
      assert.equal((await request(`/clientes/${clienteA}`,{cookie:a.cookie})).data.ativo,1);
      await request(`/clientes/${clienteA}/reativar`,{method:'PATCH',cookie:a.cookie,expected:404});
      await request('/portal/resumo',{cookie:portal.cookie,expected:401});
      const [[historico]]=await appPool.execute('SELECT COUNT(*) total FROM auditoria WHERE escritorio_id=? AND entidade=? AND entidade_id=? AND acao=?',[a.escritorioId,'clientes',clienteA,'REATIVAR']);
      assert.equal(historico.total,1);
      assert.equal((await request(`/processos/${processoA}`,{cookie:a.cookie})).data.cliente_id,clienteA);
    });
    await t.test('recuperação de senha invalida token e sessões antigas',async()=>{
      // A confirmação inicial também participa do cooldown por destinatário.
      await appPool.execute('UPDATE verificacoes_email SET criado_em=DATE_SUB(NOW(),INTERVAL 3 MINUTE) WHERE usuario_id=?',[b.id]);
      const recovery=await request('/auth/esqueci-senha',{method:'POST',body:{email:b.email}});
      assert.ok(recovery.data.linkDev);
      const token=new URL(recovery.data.linkDev).hash.slice('#token='.length);
      const novaSenha=senha+'-nova';
      await request('/auth/redefinir-senha',{method:'POST',body:{token,novaSenha}});
      await request('/auth/me',{cookie:b.cookie,expected:401});
      await request('/auth/redefinir-senha',{method:'POST',body:{token,novaSenha},expected:410});
      const login=await request('/auth/login',{method:'POST',body:{email:b.email,senha:novaSenha}});b.cookie=login.cookie;
    });
    await t.test('MFA, recuperação concorrente de uso único e revogação de sessões',async()=>{
      const iniciado=await request('/auth/mfa/iniciar',{method:'POST',cookie:a.cookie,body:{senha}});
      const confirmado=await request('/auth/mfa/confirmar',{method:'POST',cookie:a.cookie,body:{codigo:totp(iniciado.data.segredo)}});
      const codigos=confirmado.data.codigosRecuperacao;assert.equal(codigos.length,10);
      await request('/auth/me',{cookie:a.cookie,expected:401});
      const tentativas=await Promise.all([0,1].map(async()=>{
        const r=await fetch(base+'/api/v1/auth/login',{method:'POST',headers:{'X-Lex-Request':'1','Content-Type':'application/json'},body:JSON.stringify({email:a.email,senha,codigoRecuperacao:codigos[0]})});
        return {status:r.status,cookie:r.headers.getSetCookie()[0]?.split(';')[0]};
      }));
      assert.deepEqual(tentativas.map(r=>r.status).sort(),[200,401]);a.cookie=tentativas.find(r=>r.status===200).cookie;
      const status=await request('/auth/mfa/status',{cookie:a.cookie});assert.equal(status.data.codigosRestantes,9);
      const [hashes]=await admin.query(`SELECT codigo_hash FROM \`${banco}\`.mfa_codigos_recuperacao WHERE usuario_id=?`,[a.id]);
      assert.ok(!hashes.some(h=>codigos.includes(h.codigo_hash)));
      await request('/auth/mfa/desativar',{method:'POST',cookie:a.cookie,body:{senha,codigoRecuperacao:codigos[1]}});
      await request('/auth/me',{cookie:a.cookie,expected:401});
      a.cookie=(await request('/auth/login',{method:'POST',body:{email:a.email,senha}})).cookie;
      const events=Array.from({length:5001},(_,i)=>[a.escritorioId,a.id,'TESTE_EXPORTACAO','escritorios',a.escritorioId,JSON.stringify({indice:i,segredo:'SEGREDO_SINTETICO_NAO_EXPORTAR'})]);
      await admin.query(`INSERT INTO \`${banco}\`.auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES ?`,[events]);
      const exported=await request('/administracao/exportar',{cookie:a.cookie});
      assert.ok(!JSON.stringify(exported.data).includes('senha_hash'));assert.ok(!JSON.stringify(exported.data).includes('codigo_hash'));
      assert.ok(!JSON.stringify(exported.data).includes('SEGREDO_SINTETICO_NAO_EXPORTAR'));assert.ok(exported.data.auditoria.length>5000);
      assert.ok(exported.data.usuarios.every(user=>user.email!=='escritorio-b@teste.invalid'));
      const response=await fetch(base+'/api/v1/administracao/exportar-arquivos',{headers:{Cookie:a.cookie}});assert.equal(response.status,200);
      const tar=gunzipSync(Buffer.from(await response.arrayBuffer()));const entries=new Map();
      for(let offset=0;offset+512<=tar.length;){const h=tar.subarray(offset,offset+512);if(h.every(b=>b===0))break;const name=h.subarray(0,100).toString().replace(/\0.*$/s,'');const size=parseInt(h.subarray(124,136).toString().replace(/\0.*$/s,'').trim(),8);entries.set(name,tar.subarray(offset+512,offset+512+size));offset+=512+Math.ceil(size/512)*512;}
      assert.ok(entries.has('dados.json'));assert.match(entries.get(`documentos/${documento}.pdf`).toString(),/%PDF/);
      const data=JSON.parse(entries.get('dados.json').toString());assert.equal(data.manifestoArquivos.indisponiveis,0);assert.ok(data.auditoria.length>5000);
    });
    await t.test('cobrança usa período pago finito e não reativa por mensalidade antiga',async()=>{
      await admin.query(`UPDATE \`${banco}\`.planos SET preco_mensal=99.90 WHERE nome='Individual'`);
      const [[assinatura]]=await admin.query(`SELECT id FROM \`${banco}\`.assinaturas WHERE escritorio_id=?`,[a.escritorioId]);
      const [cobranca]=await admin.query(`INSERT INTO \`${banco}\`.cobrancas_assinaturas(escritorio_id,assinatura_id,referencia,preapproval_id,status_provider,valor_contratado,moeda) VALUES(?,?,'ref-e2e','mp-e2e','authorized',99.90,'BRL')`,[a.escritorioId,assinatura.id]);
      let estado='authorized',versao=1;
      let invoices=[
        {id:'101',debit_date:'2026-09-01T00:00:00Z',last_modified:'2026-09-01T01:00:00Z',payment:{status:'approved'}},
        {id:'102',debit_date:'2026-10-01T00:00:00Z',last_modified:'2026-10-28T01:00:00Z',payment:{status:'rejected'}}
      ];
      const api=async route=>{
        if(route==='/preapproval/mp-e2e')return {id:'mp-e2e',external_reference:'ref-e2e',status:estado,version:versao,last_modified:'2026-10-29T12:00:00Z',auto_recurring:{frequency:1,frequency_type:'months',transaction_amount:99.9,currency_id:'BRL',start_date:'2026-09-01T00:00:00Z'}};
        if(route.startsWith('/authorized_payments/search?'))return {paging:{total:invoices.length},results:invoices.map(item=>({...item,preapproval_id:'mp-e2e',external_reference:'ref-e2e',currency_id:'BRL',transaction_amount:'99.90',status:'processed'}))};
        throw Error('Chamada externa inesperada no teste.');
      };
      const service=criarServicoCobranca({pool:appPool,api,agora:()=>new Date('2026-10-29T15:00:00Z')});
      assert.equal((await service.sincronizar(a.escritorioId)).assinatura,'ATRASADA');
      assert.equal((await service.sincronizar(a.escritorioId)).assinatura,'ATRASADA');
      invoices[1]={...invoices[1],last_modified:'2026-10-29T13:00:00Z',payment:{status:'approved'}};
      assert.equal((await service.sincronizar(a.escritorioId)).assinatura,'ATIVA');
      const [[validade]]=await appPool.execute('SELECT data_fim FROM assinaturas WHERE id=?',[assinatura.id]);assert.ok(validade.data_fim);
      invoices[1]={...invoices[1],last_modified:'2026-10-29T14:00:00Z',payment:{status:'refunded'}};
      assert.equal((await service.sincronizar(a.escritorioId)).assinatura,'ATRASADA');
      invoices[1]={...invoices[1],last_modified:'2026-10-29T13:00:00Z',payment:{status:'approved'}};
      assert.equal((await service.sincronizar(a.escritorioId)).assinatura,'ATRASADA');
      const [[pagamento]]=await appPool.execute('SELECT status_provider FROM pagamentos_assinaturas WHERE cobranca_id=? AND referencia_provider=?',[cobranca.insertId,'102']);assert.equal(pagamento.status_provider,'refunded');
      const held=await appPool.getConnection();
      const lock='lex-billing:'+createHash('sha256').update(`${banco}:${a.escritorioId}`).digest('hex').slice(0,48);
      try{await held.execute('SELECT GET_LOCK(?,0)',[lock]);await assert.rejects(service.sincronizar(a.escritorioId),e=>e.status===503);}
      finally{await held.execute('SELECT RELEASE_LOCK(?)',[lock]);held.release();}
      estado='cancelled';versao=2;assert.equal((await service.sincronizar(a.escritorioId)).assinatura,'CANCELADA');
    });
  }finally{
    if(child&&child.exitCode===null){const closed=once(child,'close');child.kill('SIGTERM');await closed;}
    if(appPool)await appPool.end();
    if(criouUsuario)await admin.query(`DROP USER ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)}`);
    if(criouBanco&&/^lexmanager_teste_[a-f0-9]{12}$/.test(banco))await admin.query(`DROP DATABASE \`${banco}\``);
    await admin.end();await poolCompartilhado.end();
    const relative=path.relative(backendDir,privado);
    if(!relative.startsWith('..')&&!path.isAbsolute(relative)&&path.basename(privado).startsWith('.integracao-'))fs.rmSync(privado,{recursive:true,force:true});
  }
});
