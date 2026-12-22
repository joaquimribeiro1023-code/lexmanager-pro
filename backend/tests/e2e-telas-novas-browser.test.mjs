import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {iniciarNavegador,navegadoresDisponiveis} from './helpers/browser-cdp.mjs';

// Apenas arquivos públicos e respostas fictícias: este teste não importa a
// aplicação, ambiente, credenciais ou MySQL e não se conecta ao servidor real.
const raiz=fileURLToPath(new URL('../../',import.meta.url));
const navegadores=navegadoresDisponiveis();
const cliente={id:7,tipo:'PF',nome:'Marina Almeida (demonstração)',documento:'52998224725',email:'marina@exemplo.invalid',telefone:'(11) 99999-0000',observacoes:'Dados fictícios para conferir a apresentação da ficha.\nAtendimento por e-mail.',criado_em:'2026-11-01 10:30:00',ativo:1};
const processo={id:3,cliente_id:7,numero:'0000003-00.2026.8.00.0000',titulo:'Revisão contratual · dados fictícios',cliente_nome:cliente.nome,responsavel_id:1,responsavel_nome:'Ana Demonstração',tribunal:'Tribunal de demonstração',area:'Direito civil',situacao:'ATIVO',sigilo:0,descricao:'Análise de cláusulas contratuais e organização dos documentos recebidos.\nDados fictícios utilizados exclusivamente na validação da interface.',criado_em:'2026-11-01 10:45:00',atualizado_em:'2026-11-10 09:10:00'};
const prazos=[{id:12,processo_id:3,titulo:'Conferir minuta de manifestação',responsavel_nome:'Ana Demonstração',situacao:'ABERTO',origem:'Conferência da equipe',data_final:'2030-11-20 17:00:00'},{id:11,processo_id:3,titulo:'Organizar documentos iniciais',responsavel_nome:'Ana Demonstração',situacao:'CONCLUIDO',origem:'Solicitação interna',data_final:'2026-11-01 12:00:00'}];
const agenda=[{id:10,processo_id:3,titulo:'Reunião de acompanhamento',tipo:'REUNIAO',inicio:'2030-11-18 14:30:00',fim:'2030-11-18 15:30:00',local:'Sala de reunião · demonstração'}];
const documentos=Array.from({length:50},(_,i)=>({id:100-i,nome_original:i?'Anexo de demonstração '+(100-i)+'.pdf':'Minuta contratual (demonstração).pdf',mime:'application/pdf',tamanho_bytes:32768+i*1024,criado_em:'2026-11-10 09:30:00',compartilhar_cliente:i===0?1:0}));
const cobrancas=Array.from({length:50},(_,i)=>({id:200-i,descricao:i?'Parcela de demonstração '+(i+1):'Honorários de acompanhamento (demonstração)',valor:i?'150.00':'450.00',status:i%3===0?'PAGO':'PENDENTE',vencimento:i%2===0?'2030-11-20':'2020-11-10'}));
const audit=[{id:30,acao:'ATUALIZAR',entidade:'processos',entidade_id:3,autor:'Ana Demonstração',criado_em:'2026-11-10 09:40:00'},{id:29,acao:'CRIAR',entidade:'clientes',entidade_id:7,autor:'Ana Demonstração',criado_em:'2026-11-09 15:20:00'},{id:28,acao:'ENVIAR',entidade:'documentos',entidade_id:100,autor:'Ana Demonstração',criado_em:'2026-11-09 14:10:00'}];

test('quatro telas novas: navegação, filtros e layout desktop/celular com API fictícia',
 {timeout:150000,skip:navegadores.length?false:'Chrome/Edge indisponível.'},async t=>{
 const app=express(),requisicoes=[];let processoForaDaPrimeiraPagina=false;
 app.use('/api/v1',(req,res)=>{
  requisicoes.push(req.originalUrl);
  const papel=req.headers.cookie?.includes('fixture_papel=CLIENTE')?'CLIENTE':'ADMIN';
  if(req.path==='/auth/me')return res.json({id:1,nome:papel==='CLIENTE'?cliente.nome:'Ana Demonstração',papel,escritorioNome:'Escritório de demonstração',escritorioId:1});
  if(req.path==='/auth/mfa/status')return res.json({ativo:true});
  if(req.path==='/aprovacoes/contador')return res.json({pendentes:0});
  if(req.path==='/preferencias/favoritos')return res.json({favoritos:[],salvos:true});
  if(req.path==='/publicacoes/contador')return res.json({naoLidas:0});
  if(req.path==='/avisos/contador')return res.json({naoLidos:0});
  if(req.path==='/processos/3')return res.json(processo);
  if(req.path==='/clientes/7')return res.json(cliente);
  if(req.path==='/processos')return res.json([processoForaDaPrimeiraPagina?{...processo,id:4,titulo:'Outro processo de demonstração'}:processo]);
  if(req.path==='/clientes')return res.json([cliente]);
  if(req.path==='/usuarios')return res.json([{id:1,nome:'Ana Demonstração',papel:'ADMIN',ativo:1}]);
  if(req.path==='/prazos')return res.json(prazos);
  if(req.path==='/agenda')return res.json(agenda);
  if(req.path==='/documentos')return res.json(req.query.antes?[{id:50,nome_original:'Arquivo anterior de demonstração.pdf',tamanho_bytes:2048,criado_em:'2026-11-01 10:00:00'}]:documentos);
  if(req.path==='/administracao/auditoria'){
   let itens=req.query.antes?[{...audit[0],id:27,acao:'CRIAR',criado_em:'2026-11-08 09:00:00'}]:audit;
   if(req.query.acao)itens=itens.filter(i=>i.acao===req.query.acao);
   if(req.query.entidade)itens=itens.filter(i=>i.entidade===req.query.entidade);
   return res.json({itens,proximoCursor:req.query.antes||req.query.acao||req.query.entidade?null:28});
  }
  if(req.path==='/portal/cobrancas'){
   const itens=req.query.antes?[{id:150,descricao:'Parcela anterior de demonstração',valor:'200.00',status:'PENDENTE',vencimento:'2020-11-10'}]:cobrancas;
   return res.json(itens.filter(i=>{
    if(!req.query.situacao)return true;
    if(req.query.situacao==='VENCIDO')return i.status==='PENDENTE'&&i.vencimento<'2026-11-10';
    return i.status===req.query.situacao;
   }));
  }
  if(req.path==='/portal/resumo')return res.json({processos:[processo],agenda,documentos:[],cobrancas:cobrancas.slice(0,2)});
  res.status(404).json({erro:'Rota não prevista na fixture: '+req.path});
 });
 app.use(express.static(path.join(raiz,'frontend')));
 const servidor=app.listen(0,'127.0.0.1');await once(servidor,'listening');
 const base='http://127.0.0.1:'+servidor.address().port;
 const privado=fs.mkdtempSync(path.join(os.tmpdir(),'lexmanager-telas-browser-'));
 let navegador,admin,portal;
 try{
  const [nome,executavel]=navegadores.find(([nome])=>nome==='chrome')||navegadores[0];
  navegador=await iniciarNavegador(executavel,path.join(privado,'perfil'));admin=await navegador.pagina();portal=await navegador.pagina();
  await portal.enviar('Network.setCookie',{name:'fixture_papel',value:'CLIENTE',url:base,path:'/'});
  const layout=async(pagina,nome)=>{const d=await pagina.layout();assert.ok(d.pagina<=d.largura+1&&d.corpo<=d.largura+1,nome+': '+JSON.stringify(d));};
  const viewport=async(pagina,movel=false)=>{
   await pagina.viewport(movel);
   if(movel)await pagina.aguardar("!document.querySelector('#sidebar-root')||document.querySelector('#sidebar-root').getBoundingClientRect().right<=1",'Transição do menu móvel não concluiu');
  };
  const acentos=async(pagina)=>{const texto=await pagina.avaliar('document.body.innerText');assert.doesNotMatch(texto,/Ã§|Ã£|Ã³|\ufffd/);};
  const capturar=async(pagina,nome)=>{if(process.env.E2E_BROWSER_EVIDENCIAS==='1')await pagina.captura(path.join(raiz,'docs/evidencias/telas-'+nome+'.png'));};

  await t.test('processo: dados, paginação de documentos e navegação para cliente e novo prazo',async()=>{
   await admin.navegar(base+'/processo.html?id=3');
   await admin.aguardar("document.querySelector('#processo-conteudo')&&!document.querySelector('#processo-conteudo').hidden&&document.querySelector('#processo-documentos-lista').textContent.includes('Minuta contratual')",'Ficha de processo não carregou');
   await layout(admin,'Processo desktop');await acentos(admin);await capturar(admin,'processo-desktop');
   await viewport(admin,true);await layout(admin,'Processo 390px');
   await admin.clicar('#menu-btn');await admin.aguardar("document.querySelector('#sidebar-root').classList.contains('show')",'Menu móvel não abriu');
   await admin.avaliar("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
   await admin.aguardar("!document.querySelector('#sidebar-root').classList.contains('show')",'Menu móvel não fechou');
   await admin.clicar('[data-processo-mais="documentos"]');
   await admin.aguardar("document.querySelector('#processo-documentos-lista').textContent.includes('51 registro(s) carregado(s)')",'Paginação de documentos não concluiu');
   assert.ok(requisicoes.some(r=>r==='/api/v1/documentos?processo=3&antes=51'));
   await admin.clicar('#processo-novo-prazo');
   await admin.aguardar("location.pathname==='/prazos.html'&&document.querySelector('#dialog-form select[name=processo_id]')?.value==='3'",'Novo prazo não preservou processo selecionado');
   await admin.navegar(base+'/processo.html?id=3');
   await admin.aguardar("document.querySelector('#processo-resumo a[href=\"cliente.html?id=7\"]')",'Link da ficha cliente não apareceu');
   await admin.clicar('#processo-resumo a[href="cliente.html?id=7"]');
   await admin.aguardar("location.pathname==='/cliente.html'&&document.querySelector('#cliente-nome')?.textContent.includes('Marina')",'Navegação do processo para cliente falhou');
  });

  await t.test('cliente: layout, contato e navegação de volta ao processo',async()=>{
   await admin.navegar(base+'/cliente.html?id=7');
   await admin.aguardar("document.querySelector('#cliente-nome')?.textContent.includes('Marina')",'Ficha cliente não carregou');
   await viewport(admin);await layout(admin,'Cliente desktop');await acentos(admin);
   await viewport(admin,true);await layout(admin,'Cliente 390px');await capturar(admin,'cliente-mobile');
   assert.match(await admin.avaliar("document.querySelector('#cliente-dados').textContent"),/marina@exemplo.invalid/);
   await admin.clicar('#cliente-processos a[href="processo.html?id=3"]');
   await admin.aguardar("location.pathname==='/processo.html'&&document.querySelector('#processo-titulo')?.textContent.includes('Revisão contratual')",'Navegação do cliente para processo falhou');
  });

  await t.test('integração: editar registro fora da primeira página e abrir documentos filtrados',async()=>{
   await viewport(admin);processoForaDaPrimeiraPagina=true;
   try{
    await admin.navegar(base+'/processos.html?editar=3');
    await admin.aguardar("document.querySelector('#dialog-form input[name=titulo]')?.value==='Revisão contratual · dados fictícios'&&document.querySelector('#table-box')?.textContent.includes('Outro processo de demonstração')",'Edição por ID fora da primeira página não abriu os dados corretos');
    assert.equal(await admin.avaliar("document.querySelector('#dialog-form select[name=cliente_id]').value"),'7');
    assert.equal(await admin.avaliar("document.querySelector('#dialog-form select[name=responsavel_id]').value"),'1');
    await admin.clicar('#dialog-root .close');
   }finally{processoForaDaPrimeiraPagina=false;}
   await admin.navegar(base+'/documentos.html?processo=3');
   await admin.aguardar("document.querySelector('#doc-processo')?.value==='3'&&document.querySelector('#doc-list')?.textContent.includes('Minuta contratual')&&!document.querySelector('#doc-form button').disabled",'Documentos não preservaram filtro e seleção do processo');
   assert.match(await admin.avaliar("document.querySelector('.content').textContent"),/Exibindo os documentos vinculados ao processo selecionado/);
   assert.equal(await admin.avaliar("document.querySelector('.content a[href=\"processo.html?id=3\"]')?.textContent"),'Voltar ao processo');
  });

  await t.test('auditoria: paginação e filtros da consulta no desktop e celular',async()=>{
   await viewport(admin);await admin.navegar(base+'/auditoria.html');
   await admin.aguardar("document.querySelector('#audit-list')?.textContent.includes('Ana Demonstração')",'Auditoria não carregou');
   await layout(admin,'Auditoria desktop');await acentos(admin);await capturar(admin,'auditoria-desktop');
   await admin.clicar('#audit-more');
   await admin.aguardar("document.querySelector('#audit-count')?.textContent.includes('4 registro(s)')",'Paginação da auditoria falhou');
   await admin.preencher('#audit-filters',{acao:'ATUALIZAR',entidade:'processos',dataInicio:'2026-11-01',dataFim:'2026-11-10'});
   await admin.clicar('#audit-filters button[type=submit]');
   await admin.aguardar("document.querySelector('#audit-count')?.textContent==='1 registro(s) carregado(s)'",'Filtros da auditoria não foram aplicados');
   assert.ok(requisicoes.some(r=>r.includes('/administracao/auditoria?acao=ATUALIZAR&entidade=processos&dataInicio=2026-11-01&dataFim=2026-11-10')));
   await viewport(admin,true);await layout(admin,'Auditoria 390px');
   await admin.clicar('#audit-clear');
   await admin.aguardar("document.querySelector('#audit-count')?.textContent.includes('3 registro(s)')",'Limpar filtros não atualizou histórico');
  });

  await t.test('cobranças do cliente: resumo, paginação, filtro e volta ao portal',async()=>{
   await portal.navegar(base+'/portal-cobrancas.html');
   await portal.aguardar("document.querySelector('#cobrancas-contagem')?.textContent.includes('50 cobrança(s)')",'Cobranças não carregaram');
   await layout(portal,'Cobranças desktop');await acentos(portal);
   await viewport(portal,true);await layout(portal,'Cobranças 390px');await capturar(portal,'portal-cobrancas-mobile');
   await portal.clicar('#cobrancas-mais');
   await portal.aguardar("document.querySelector('#cobrancas-contagem')?.textContent.includes('51 cobrança(s)')",'Paginação de cobranças falhou');
   await portal.preencher('#cobrancas-filtros',{situacao:'VENCIDO'});
   await portal.clicar('#cobrancas-filtros button[type=submit]');
   await portal.aguardar("document.querySelector('#cobrancas-contagem')?.textContent.includes('17 cobrança(s)')",'Filtro de vencidas falhou');
   const situacoes=await portal.avaliar("[...document.querySelectorAll('#cobrancas-lista .leg-selo')].map(el=>el.textContent)");
   assert.ok(situacoes.length&&situacoes.every(s=>s==='Vencido'));
   assert.ok(requisicoes.some(r=>r==='/api/v1/portal/cobrancas?situacao=VENCIDO'));
   await portal.clicar('.portal-back');await portal.aguardar("location.pathname==='/portal.html'&&document.querySelector('#portal-cobrancas')?.textContent.includes('Honorários')",'Voltar ao portal falhou');
   await portal.clicar('a[href="portal-cobrancas.html"]');
   await portal.aguardar("location.pathname==='/portal-cobrancas.html'&&document.querySelector('#cobrancas-lista')?.textContent.includes('Honorários')",'Acesso às cobranças pelo portal falhou');
  });
  assert.deepEqual(admin.erros,[],'Exceções JavaScript administrativas');assert.deepEqual(portal.erros,[],'Exceções JavaScript do portal');
  assert.deepEqual(admin.falhasHttp,[],'Falhas HTTP administrativas');assert.deepEqual(portal.falhasHttp,[],'Falhas HTTP no portal');
  t.diagnostic(`${nome}: quatro telas em 1440 e 390px, filtros e navegação por cliques; respostas exclusivamente fictícias.`);
 }finally{
  admin?.fechar();portal?.fechar();if(navegador)await navegador.fechar();
  await new Promise(resolve=>servidor.close(resolve));
  const relativo=path.relative(os.tmpdir(),privado);
  if(relativo&&!relativo.startsWith('..')&&!path.isAbsolute(relativo)&&path.basename(privado).startsWith('lexmanager-telas-browser-'))fs.rmSync(privado,{recursive:true,force:true});
 }
});
