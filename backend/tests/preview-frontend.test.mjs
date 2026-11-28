import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const ler=arquivo=>readFileSync(new URL('../../frontend/'+arquivo,import.meta.url),'utf8');
function ambiente(){
 const elementos=new Map(),eventos=new Map(),eventosJanela=new Map();
 const no=()=>({innerHTML:'',textContent:'',hidden:false,dataset:{},title:'',appendChild(){},append(){},prepend(){},
  setAttribute(){},getAttribute(){return '';},addEventListener(){},querySelector:()=>({focus(){}}),querySelectorAll:()=>[],classList:{toggle(){},contains(){return false;}}});
 const el=id=>{if(!elementos.has(id))elementos.set(id,no());return elementos.get(id);};
 const ctx=vm.createContext({Date,Map,Set,Object,console,
  document:{body:{dataset:{page:'dashboard'},appendChild(){}},getElementById:el,createElement:no,
   querySelector:seletor=>seletor==='#sidebar-root'?el('sidebar-root'):null,querySelectorAll:()=>[],
   addEventListener:(nome,fn)=>{if(!eventos.has(nome))eventos.set(nome,[]);eventos.get(nome).push(fn);}},
  window:{addEventListener:(nome,fn)=>eventosJanela.set(nome,fn)},
  fetch(){throw Error('A prévia não deve usar rede.');},setInterval(){},setTimeout(){},
 });
 Object.defineProperty(ctx,'sessionStorage',{get(){throw Error('A prévia não pode acessar a sessão real.');}});
 Object.defineProperty(ctx,'localStorage',{get(){throw Error('A prévia não pode acessar armazenamento real.');}});
 for(const arquivo of ['ui','preview','layout','dashboard'])vm.runInContext(ler('js/'+arquivo+'.js'),ctx);
 return {ctx,el,eventos,eventosJanela};
}

test('prévia inicializa layout e dashboard com dados fictícios sem rede nem sessão real',async()=>{
 const html=ler('preview.html');
 assert.match(html,/Prévia visual — dados fictícios/);
 assert.doesNotMatch(html,/<script[^>]+(?:api|config)\.js/);
 assert.match(html,/id="dashboard-pendencias"/);
 const e=ambiente();for(const iniciar of e.eventos.get('DOMContentLoaded')||[])await iniciar();
 e.eventosJanela.get('load')();
 assert.match(e.el('sidebar-root').innerHTML,/Dashboard/);
 assert.match(e.el('sidebar-root').innerHTML,/Escritório Demonstração/);
 assert.match(e.el('kpis').innerHTML,/128/);assert.match(e.el('kpis').innerHTML,/73/);
 assert.match(e.el('chart-container').innerHTML,/<svg/);
 assert.match(e.el('chart-footnote').textContent,/Dados fictícios/);
 assert.match(e.el('ultimos-processos').innerHTML,/DEMO-001/);
 assert.match(e.el('dashboard-pendencias').innerHTML,/em atraso/);
 assert.equal((await e.ctx.api('/auth/mfa/status')).ativo,true);
 assert.equal((await e.ctx.api('/aprovacoes/contador')).pendentes,0);
 await assert.rejects(e.ctx.api('/clientes'),/não acessa serviços reais/);
});

test('links e busca da prévia interceptam navegação para páginas com dados reais',()=>{
 const e=ambiente();e.ctx.toast=()=>{};let linkBloqueado=false,buscaBloqueada=false,propagacaoBloqueada=false;
 e.eventos.get('click')[0]({target:{closest:()=>({href:'clientes.html'})},preventDefault(){linkBloqueado=true;}});
 e.eventos.get('submit')[0]({preventDefault(){buscaBloqueada=true;},stopImmediatePropagation(){propagacaoBloqueada=true;}});
 assert.equal(linkBloqueado,true);assert.equal(buscaBloqueada,true);assert.equal(propagacaoBloqueada,true);
});
