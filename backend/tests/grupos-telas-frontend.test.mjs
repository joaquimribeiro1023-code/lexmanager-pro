import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
// Telas agrupadas no menu (GRUPOS_TELAS em frontend/js/layout.js), no padrão do OfficeManager.
const ler=arquivo=>readFileSync(new URL('../../frontend/js/'+arquivo,import.meta.url),'utf8');
// A tabela de permissões vem do próprio api.js, sem executar o restante do arquivo.
const fonteApi=ler('api.js');
const PERMISSOES_PAGINAS=vm.runInNewContext('('+fonteApi.slice(fonteApi.indexOf('{',fonteApi.indexOf('const PERMISSOES_PAGINAS')),fonteApi.indexOf('};',fonteApi.indexOf('const PERMISSOES_PAGINAS'))+1)+')');

function montar(papel,ativo,favoritos=null,apiFn=null){
 const no=()=>({innerHTML:'',classList:{toggle(){},contains:()=>false},addEventListener(){},querySelector:()=>null,prepend(){}});
 const sidebar=no(),topbar=no();let abas='';
 const conteudo={insertAdjacentHTML:(_onde,html)=>{abas=html;}};
 const guardado=new Map(favoritos?[['lex_favoritos_1',JSON.stringify(favoritos)]]:[]);
 const ctx=vm.createContext({console,setInterval(){},localStorage:{getItem:k=>guardado.get(k)??null,setItem:(k,v)=>guardado.set(k,v)},usuarioAtual:()=>({id:1,nome:'Pessoa',papel}),paginaInicialPorPapel:()=>'dashboard.html',sair(){},
  PERMISSOES_PAGINAS,api:apiFn||(async()=>({pendentes:0,qtdVencidos:0})),
  document:{querySelector:sel=>sel==='#sidebar-root'?sidebar:sel==='main .content'?conteudo:null,
   getElementById:id=>id==='topbar-root'?topbar:id==='grupo-abas'?null:no(),querySelectorAll:()=>[],createElement:no,
   body:{appendChild(){},dataset:{page:ativo}},activeElement:{tagName:'BODY'},addEventListener(){}}});
 vm.runInContext(ler('ui.js'),ctx);vm.runInContext(ler('layout.js'),ctx);
 ctx.montarSidebar(ativo);ctx.montarAbasGrupo(ativo);
 const links=[...sidebar.innerHTML.matchAll(/<a class="nav-item[^"]*"[^>]*href="([^"]+)"/g)].map(m=>m[1]);
 const abasLinks=[...abas.matchAll(/<a href="([^"]+)"( aria-current="page")?/g)].map(m=>m[1]+(m[2]?'*':''));
 return {menu:sidebar.innerHTML,links,abas:abasLinks,guardado};
}

test('Agenda junta Compromissos, Prazos e Tarefas num item só, ativo em qualquer aba',()=>{
 const r=montar('ADVOGADO','prazos');
 for(const separada of ['prazos.html','tarefas.html'])assert.ok(!r.links.includes(separada),separada+' não aparece solta no menu');
 assert.ok(r.links.includes('agenda.html'));
 assert.match(r.menu,/class="nav-item active" aria-current="page" href="agenda.html"/);
 assert.match(r.menu,/>Agenda</);
 assert.deepEqual(r.abas,['agenda.html','prazos.html*','tarefas.html']);
});

test('Pessoas junta Clientes, Equipe, Acesso ao portal e Solicitações, com o contador de pendências',()=>{
 const r=montar('ADMIN','aprovacoes');
 for(const separada of ['aprovacoes.html','portal-admin.html','usuarios.html'])assert.ok(!r.links.includes(separada),separada);
 assert.match(r.menu,/href="clientes.html" data-pendentes>.*Pessoas<span id="nav-pendentes"/);
 assert.deepEqual(r.abas,['clientes.html','usuarios.html','portal-admin.html','aprovacoes.html*']);
 assert.match(r.menu,/Financeiro/);
});

test('Pessoas para advogado e secretaria mostra só Clientes, sem abas da equipe',()=>{
 for(const papel of ['ADVOGADO','SECRETARIA']){
  const r=montar(papel,'clientes');
  assert.deepEqual(r.abas,[]);assert.match(r.menu,/href="clientes.html"[^>]*>.*Clientes</);
  assert.ok(!r.links.includes('usuarios.html'));
 }
});

test('Ferramentas jurídicas respeitam o perfil: estagiário não vê a Consulta CNJ',()=>{
 assert.deepEqual(montar('ADVOGADO','legislacao').abas,['assistente-prazos.html','consulta-tribunais.html','legislacao.html*']);
 assert.deepEqual(montar('ESTAGIARIO','legislacao').abas,['assistente-prazos.html','legislacao.html*']);
 // Secretaria só vê Legislação: o item usa o nome da tela e não mostra abas.
 const sec=montar('SECRETARIA','legislacao');
 assert.deepEqual(sec.abas,[]);assert.match(sec.menu,/href="legislacao.html"[^>]*>.*Legislação</);
});

test('o Financeiro não recebe Agenda, Ferramentas nem Pessoas; telas fora de grupo não ganham abas',()=>{
 const r=montar('FINANCEIRO','financeiro');
 for(const pagina of ['agenda.html','prazos.html','tarefas.html','usuarios.html','aprovacoes.html','legislacao.html'])assert.ok(!r.links.includes(pagina),pagina);
 assert.ok(r.links.includes('financeiro.html'));assert.deepEqual(r.abas,[]);
 assert.deepEqual(montar('ADMIN','dashboard').abas,[]);
});

// Seções do menu na ordem em que aparecem, com os links de cada uma.
function secoes(menu){
 return menu.split('<div class="nav-group">').slice(1).map(parte=>[parte.slice(0,parte.indexOf('<')),[...parte.matchAll(/<a class="nav-item[^"]*"[^>]*href="([^"]+)"/g)].map(m=>m[1])]);
}

test('favoritos sobem para PRINCIPAL depois dos fixos e saem da seção de origem',()=>{
 const r=montar('ADVOGADO','horas',['horas','@agenda']);
 const [principal,...resto]=secoes(r.menu);
 assert.equal(principal[0],'PRINCIPAL');
 assert.deepEqual(principal[1],['dashboard.html','processos.html','clientes.html','horas.html','agenda.html']);
 for(const [,links] of resto)for(const l of ['horas.html','agenda.html'])assert.ok(!links.includes(l),l+' não se repete');
 assert.match(r.menu,/data-fav="horas" aria-pressed="true"/);
 assert.match(r.menu,/data-fav="@agenda" aria-pressed="true"/);
 // A tela ativa favoritada continua marcada como atual.
 assert.match(r.menu,/class="nav-item active" aria-current="page" href="horas.html"/);
});

test('favorito de tela que o perfil não vê, item fixo ou valor inválido é ignorado',()=>{
 const r=montar('FINANCEIRO','financeiro',['usuarios','dashboard','<script>','auditoria','relatorios']);
 const principal=secoes(r.menu)[0];
 // O Financeiro não tem Dashboard: PRINCIPAL passa a existir só com o favorito dele.
 assert.deepEqual(principal,['PRINCIPAL',['relatorios.html']]);
 assert.ok(!r.links.includes('usuarios.html')&&!r.links.includes('auditoria.html'));
 assert.ok(!r.menu.includes('<script>'));
 // Itens fixos de PRINCIPAL não têm estrela; os demais têm.
 assert.ok(!r.menu.includes('data-fav="dashboard"'));
 assert.match(r.menu,/data-fav="financeiro" aria-pressed="false"/);
});

test('sem favoritos (ou sem armazenamento no navegador) o menu fica como antes',()=>{
 const r=montar('ADMIN','dashboard');
 assert.deepEqual(secoes(r.menu)[0][1],['dashboard.html','processos.html','clientes.html']);
});

test('favoritos da conta têm prioridade e os que só estavam no navegador sobem para a conta',async()=>{
 const espera=()=>new Promise(r=>setTimeout(r,10));
 // A conta já tem favoritos: o navegador passa a usar os da conta.
 const daConta=montar('ADVOGADO','dashboard',['documentos'],async rota=>rota==='/preferencias/favoritos'?{favoritos:['horas'],salvos:true}:{pendentes:0});
 await espera();
 assert.equal(daConta.guardado.get('lex_favoritos_1'),JSON.stringify(['horas']));
 // A conta nunca salvou: envia uma vez os favoritos que já estavam neste navegador.
 const chamadas=[];
 montar('ADVOGADO','dashboard',['documentos'],async(rota,op)=>{chamadas.push([rota,op?.method,op?.body]);return rota==='/preferencias/favoritos'&&!op?{favoritos:[],salvos:false}:{pendentes:0};});
 await espera();
 assert.equal(JSON.stringify(chamadas.filter(c=>c[1]==='PUT')),JSON.stringify([['/preferencias/favoritos','PUT',{favoritos:['documentos']}]]));
 // Servidor sem a migração (erro): o menu segue com os favoritos do navegador, sem quebrar.
 const semMigracao=montar('ADVOGADO','dashboard',['documentos'],async rota=>{if(rota==='/preferencias/favoritos'){const e=Error('banco');e.status=503;throw e;}return {pendentes:0};});
 await espera();
 assert.equal(semMigracao.guardado.get('lex_favoritos_1'),JSON.stringify(['documentos']));
 assert.match(semMigracao.menu,/data-fav="documentos" aria-pressed="true"/);
});
