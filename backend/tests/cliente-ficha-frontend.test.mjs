import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const ler=nome=>readFileSync(new URL('../../frontend/js/'+nome,import.meta.url),'utf8');
const cadastro={id:7,nome:'Cliente <img src=x onerror=alert(1)>',tipo:'PF',documento:'52998224725',email:'cliente@example.invalid',telefone:'11999999999',observacoes:'<script>teste</script>',criado_em:'2026-11-10 09:00:00'};
function ambiente({busca='?id=7',papel='ADMIN',responder}={}){
 const elementos=new Map(),consultas=[];let iniciar;
 const obter=id=>{if(!elementos.has(id))elementos.set(id,{innerHTML:'',textContent:'',hidden:false,disabled:false,href:''});return elementos.get(id);};
 const sandbox={document:{title:'',getElementById:obter,addEventListener:(tipo,fn)=>{if(tipo==='DOMContentLoaded')iniciar=fn;}},
  location:{search:busca},URLSearchParams,console,Set,Number,Date,
  iniciarPagina:async()=>true,usuarioAtual:()=>({papel}),
  api:async rota=>{consultas.push(rota);return responder?responder(rota,consultas):rota==='/clientes/7'?cadastro:[];}
 };
 const contexto=vm.createContext(sandbox);vm.runInContext(ler('ui.js'),contexto);vm.runInContext(ler('cliente.js'),contexto);
 return {elementos,obter,consultas,iniciar:()=>iniciar(),contexto};
}
test('ficha de cliente rejeita URL inválida antes de consultar cadastro ou relacionados',async()=>{
 for(const busca of ['', '?id=0','?id=7&id=8','?id=1.5','?id=1%20OR%201=1','?id=9007199254740993']){
  const e=ambiente({busca});await e.iniciar();assert.deepEqual(e.consultas,[]);assert.match(e.obter('cliente-estado').innerHTML,/Selecione um cliente/);
 }
});
test('ficha renderiza dados como texto e só oferece convite ao administrador',async()=>{
 const e=ambiente();await e.iniciar();
 assert.equal(e.obter('cliente-nome').textContent,cadastro.nome);assert.equal(e.obter('cliente-observacoes').textContent,cadastro.observacoes);
 assert.match(e.obter('cliente-acoes').innerHTML,/portal-admin\.html\?cliente=7/);assert.match(e.obter('cliente-acoes').innerHTML,/clientes\.html\?editar=7/);
 const secretaria=ambiente({papel:'SECRETARIA'});await secretaria.iniciar();assert.doesNotMatch(secretaria.obter('cliente-acoes').innerHTML,/portal-admin/);
 e.contexto.processos=[{id:3,numero:'1 <script>',titulo:'<img src=x>',situacao:'ATIVO',responsavel_nome:'A&B',area:'Cível',sigilo:0}];
 const html=vm.runInContext('renderProcessosCliente(processos)',e.contexto);assert.doesNotMatch(html,/<img|<script>/);assert.match(html,/&lt;img/);assert.match(html,/processo\.html\?id=3/);
});
test('cliente indisponível não dispara consultas de processos nem mantém ficha visível',async()=>{
 const e=ambiente({responder:()=>{const erro=Error('Não encontrado');erro.status=404;throw erro;}});await e.iniciar();
 assert.deepEqual(e.consultas,['/clientes/7']);assert.equal(e.obter('cliente-conteudo').hidden,true);assert.match(e.obter('cliente-estado').innerHTML,/Cliente não encontrado/);
});
test('falha de processos preserva cadastro e permite repetir apenas a lista',async()=>{
 let falhar=true;const e=ambiente({responder:rota=>{
  if(rota==='/clientes/7')return cadastro;if(falhar){falhar=false;throw Error('Rede indisponível');}return [{id:3,numero:'0001',titulo:'Processo do cliente',situacao:'ATIVO'}];
 }});await e.iniciar();
 assert.equal(e.obter('cliente-conteudo').hidden,false);assert.equal(e.obter('cliente-processos-mais').textContent,'Tentar novamente');
 await e.obter('cliente-processos-mais').onclick();assert.equal(e.consultas.filter(r=>r==='/clientes/7').length,1);assert.match(e.obter('cliente-processos').innerHTML,/Processo do cliente/);
});
test('paginação mantém vínculo do cliente e registros anteriores depois de falha',async()=>{
 const pagina=Array.from({length:50},(_,i)=>({id:100-i,titulo:'Processo '+(100-i),numero:String(100-i),situacao:'ATIVO'}));let falhar=true;
 const e=ambiente({responder:rota=>{
  if(rota==='/clientes/7')return cadastro;if(rota==='/processos?cliente=7')return pagina;
  assert.equal(rota,'/processos?cliente=7&antes=51');if(falhar){falhar=false;throw Error('Rede indisponível');}return [{id:50,titulo:'Processo anterior',numero:'50',situacao:'ATIVO'}];
 }});await e.iniciar();await e.obter('cliente-processos-mais').onclick();assert.match(e.obter('cliente-processos').innerHTML,/Processo 100/);
 await e.obter('cliente-processos-mais').onclick();assert.match(e.obter('cliente-processos').innerHTML,/Processo anterior/);assert.equal(e.obter('cliente-processos-mais').hidden,true);assert.equal(e.obter('cliente-processos-contador').textContent,'51 processo(s) carregado(s)');
});
