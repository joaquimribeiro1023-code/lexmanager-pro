import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const ler=arquivo=>readFileSync(new URL('../../frontend/js/'+arquivo,import.meta.url),'utf8');
function classes(){
 const valores=new Set();
 return {contains:nome=>valores.has(nome),toggle(nome,forcar){
  const incluir=arguments.length===1?!valores.has(nome):Boolean(forcar);
  if(incluir)valores.add(nome);else valores.delete(nome);return incluir;
 }};
}
function ambiente(){
 const elementos=new Map(),eventos=new Map(),adicionados=[];
 const no=()=>({innerHTML:'',className:'',classList:classes(),listeners:new Map(),
  addEventListener(nome,fn){this.listeners.set(nome,fn);},querySelector:()=>({focus(){}})});
 const el=id=>{if(!elementos.has(id))elementos.set(id,no());return elementos.get(id);};
 const ctx=vm.createContext({
  document:{querySelector:()=>el('sidebar-root'),getElementById:el,createElement:no,
   body:{appendChild:elemento=>adicionados.push(elemento)},activeElement:{tagName:'BODY'},
   addEventListener:(nome,fn)=>{if(!eventos.has(nome))eventos.set(nome,[]);eventos.get(nome).push(fn);}},
  usuarioAtual:()=>({nome:'Pessoa de teste',papel:'ADVOGADO'}),PERMISSOES_PAGINAS:{'dashboard.html':['ADVOGADO']},
  paginaInicialPorPapel:()=> 'dashboard.html',sair(){},
 });
 vm.runInContext(ler('ui.js'),ctx);vm.runInContext(ler('layout.js'),ctx);ctx.montarSidebar('dashboard');
 return {el,eventos,fundo:adicionados[0]};
}

test('menu mobile alterna pelo botão e fecha pelo fundo, por link e por Escape',()=>{
 const e=ambiente(),sidebar=e.el('sidebar-root'),botao=e.el('menu-btn');
 const aberto=esperado=>{assert.equal(sidebar.classList.contains('show'),esperado);assert.equal(e.fundo.classList.contains('show'),esperado);};
 aberto(false);botao.onclick();aberto(true);botao.onclick();aberto(false);
 botao.onclick();aberto(true);e.fundo.onclick();aberto(false);
 botao.onclick();sidebar.listeners.get('click')({target:{closest:()=>({href:'tarefas.html'})}});aberto(false);
 botao.onclick();for(const onKey of e.eventos.get('keydown'))onKey({key:'Escape'});aberto(false);
});
