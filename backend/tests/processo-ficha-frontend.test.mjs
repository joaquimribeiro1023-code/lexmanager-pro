import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const ler=arquivo=>readFileSync(new URL('../../frontend/'+arquivo,import.meta.url),'utf8');
function pagina({busca='?id=7',papel='ADMIN',autorizado=true,responder}={}){
 const elementos=new Map(),chamadas=[];let iniciar;
 const elemento=id=>{
  if(!elementos.has(id))elementos.set(id,{innerHTML:'',textContent:'',hidden:false,disabled:false,href:'',setAttribute(nome,valor){this[nome]=valor;},addEventListener(){}});
  return elementos.get(id);
 };
 const processo={id:7,cliente_id:3,numero:'0000000-00.2026.8.00.0000',titulo:'Processo de teste',cliente_nome:'Cliente de teste',responsavel_nome:'Advogada de teste',situacao:'ATIVO',descricao:'Descrição interna',criado_em:'2026-11-10'};
 const contexto=vm.createContext({console,URLSearchParams,Set,location:{search:busca},
  document:{title:'',getElementById:elemento,querySelector:()=>elemento('conteudo'),addEventListener(nome,callback){if(nome==='DOMContentLoaded')iniciar=callback;}},
  usuarioAtual:()=>({id:2,papel}),iniciarPagina:async()=>autorizado,
  api:async rota=>{chamadas.push(rota);if(responder)return responder(rota,processo);return rota==='/processos/7'?processo:[];},
  baixarDocumento:async()=>{},toast(){}});
 vm.runInContext(ler('js/ui.js'),contexto);vm.runInContext(ler('js/processo.js'),contexto);
 return {contexto,elemento,chamadas,iniciar:()=>iniciar()};
}

test('ficha de processo rejeita IDs ambíguos ou inválidos antes de consultar dados',async()=>{
 for(const busca of ['', '?id=0','?id=-7','?id=7.0','?id=7e0','?id=7x','?id=7&id=8','?id=9007199254740992']){
  const p=pagina({busca});await p.iniciar();assert.equal(p.chamadas.length,0,busca);assert.match(p.elemento('processo-estado').textContent,/Processo inválido/);
 }
 const p=pagina({autorizado:false});await p.iniciar();assert.equal(p.chamadas.length,0);
});

test('ficha de processo escapa dados internos e respeita as ações do perfil',()=>{
 const p=pagina(),processo={id:7,cliente_id:3,numero:'<img src=x>',cliente_nome:'<svg onload=x>',descricao:'<script>alert(1)</script>',situacao:'<style>',sigilo:1};
 const admin=p.contexto.renderResumoProcesso(processo,{papel:'ADMIN'});
 assert.doesNotMatch(admin,/<img|<svg|<script|<style/);assert.match(admin,/&lt;script&gt;/);
 assert.match(admin,/href="cliente\.html\?id=3"/);assert.match(admin,/href="processos\.html\?editar=7"/);
 const estagiario=p.contexto.renderResumoProcesso(processo,{papel:'ESTAGIARIO'});
 assert.doesNotMatch(estagiario,/cliente\.html|editar=/);assert.match(estagiario,/&lt;svg/);
 p.contexto.configurarAcoesProcesso(7,{papel:'ESTAGIARIO'});
 assert.equal(p.elemento('processo-novo-prazo').hidden,false);assert.equal(p.elemento('processo-novo-compromisso').hidden,true);
 assert.equal(p.elemento('processo-novo-prazo').href,'prazos.html?novo=1&processo=7');
 p.contexto.configurarAcoesProcesso(7,{papel:'SECRETARIA'});
 assert.equal(p.elemento('processo-novo-prazo').hidden,true);assert.equal(p.elemento('processo-novo-compromisso').hidden,false);
});

test('processo indisponível não consulta registros relacionados',async()=>{
 const p=pagina({responder:async()=>{throw Object.assign(Error('Sem acesso'),{status:404});}});
 await p.iniciar();assert.deepEqual(p.chamadas,['/processos/7']);
 assert.equal(p.elemento('processo-resumo').hidden,true);assert.equal(p.elemento('processo-conteudo').hidden,true);
 assert.match(p.elemento('processo-estado').innerHTML,/Processo não encontrado ou indisponível/);
});

test('falha em uma seção preserva resumo e demais seções e permite nova tentativa',async()=>{
 let falhar=true;
 const p=pagina({responder:async(rota,processo)=>{
  if(rota==='/processos/7')return processo;
  if(rota.startsWith('/prazos')){if(falhar)throw Error('Conexão indisponível');return [{id:8,titulo:'Prazo recuperado',situacao:'ABERTO',data_final:'2026-11-20 12:00:00'}];}
  if(rota.startsWith('/agenda'))return [{id:9,titulo:'Audiência autorizada',tipo:'AUDIENCIA',inicio:'2026-11-21 12:00:00'}];
  return [];
 }});
 await p.iniciar();assert.equal(p.elemento('processo-conteudo').hidden,false);
 assert.match(p.elemento('processo-resumo').innerHTML,/Descrição interna/);
 assert.match(p.elemento('processo-prazos-lista').innerHTML,/data-processo-repetir="prazos"/);
 assert.match(p.elemento('processo-agenda-lista').innerHTML,/Audiência autorizada/);
 assert.match(p.elemento('processo-documentos-lista').innerHTML,/Nenhum documento vinculado/);
 falhar=false;await p.contexto.carregarSecaoProcesso('prazos');
 assert.match(p.elemento('processo-prazos-lista').innerHTML,/Prazo recuperado/);
 assert.doesNotMatch(p.elemento('processo-prazos-lista').innerHTML,/data-processo-repetir/);
});

test('paginação mantém filtro do processo e preserva documentos carregados quando a próxima página falha',async()=>{
 let falhar=true;
 const primeira=Array.from({length:50},(_,i)=>({id:100-i,nome_original:`Documento ${100-i}`,tamanho_bytes:1024}));
 const p=pagina({responder:async(rota,processo)=>{
  if(rota==='/processos/7')return processo;
  if(rota==='/documentos?processo=7')return primeira;
  if(rota==='/documentos?processo=7&antes=51'){if(falhar)throw Error('Falha temporária');return [{id:50,nome_original:'Documento mais antigo',tamanho_bytes:2048}];}
  return [];
 }});
 await p.iniciar();assert.match(p.elemento('processo-documentos-lista').innerHTML,/data-processo-mais="documentos"/);
 await p.contexto.carregarSecaoProcesso('documentos',true);
 assert.match(p.elemento('processo-documentos-lista').innerHTML,/Documento 100/);
 assert.match(p.elemento('processo-documentos-lista').innerHTML,/data-processo-repetir="documentos"/);
 falhar=false;await p.contexto.carregarSecaoProcesso('documentos',true);
 assert.match(p.elemento('processo-documentos-lista').innerHTML,/Documento mais antigo/);
 assert.match(p.elemento('processo-documentos-lista').innerHTML,/51 registro\(s\) carregado/);
 assert.doesNotMatch(p.elemento('processo-documentos-lista').innerHTML,/data-processo-mais/);
});
