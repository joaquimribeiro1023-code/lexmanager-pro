import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const ler=arquivo=>readFileSync(new URL('../../frontend/js/'+arquivo,import.meta.url),'utf8');
const turno=()=>new Promise(setImmediate);
function pendente(){let resolve,reject;const promise=new Promise((ok,erro)=>{resolve=ok;reject=erro;});return {promise,resolve,reject};}
function pagina(page,{papel='ADMIN',search=''}={}){
 const elementos=new Map(),avisos=[],dialogs=[];let iniciar;
 const no=()=>({innerHTML:'',textContent:'',value:'',hidden:false,disabled:false,checked:false,
  addEventListener(){},setAttribute(){},querySelectorAll:()=>[],prepend(){},after(){},closest:()=>no(),querySelector:()=>no()});
 const el=id=>{if(!elementos.has(id))elementos.set(id,no());return elementos.get(id);};
 const ctx=vm.createContext({URLSearchParams,Set,Date,console,
  document:{body:{dataset:{page}},createElement:no,getElementById:el,addEventListener:(nome,fn)=>{if(nome==='DOMContentLoaded')iniciar=fn;}},
  location:{search},localStorage:{getItem:()=>null,setItem(){}},usuarioAtual:()=>({id:7,papel}),
  iniciarPagina:async()=>true,confirm:()=>true,api:async()=>[],setTimeout,clearTimeout});
 vm.runInContext(ler('ui.js'),ctx);
 ctx.toast=(...args)=>avisos.push(args);
 ctx.dialog=(titulo,html,submit)=>{const box={querySelector:()=>({focus(){}})};dialogs.push({titulo,html,submit,box});return box;};
 return {ctx,el,avisos,dialogs,iniciar:()=>iniciar()};
}

test('seletores percorrem todas as páginas de clientes/processos/equipe e preservam filtros',async()=>{
 const e=pagina('processos'),chamadas=[];
 e.ctx.api=async rota=>{
  chamadas.push(rota);
  const cursor=new URLSearchParams(rota.split('?')[1]||'').get('antes');
  const inicio=cursor?Number(cursor)-1:101;
  return Array.from({length:Math.min(inicio,50)},(_,i)=>({id:inicio-i,nome:'Registro '+(inicio-i)}));
 };
 const itens=await e.ctx.listarOpcoes('/clientes?filtro=carteira');
 assert.equal(itens.length,101);assert.equal(itens.at(-1).id,1);
 assert.deepEqual(chamadas,['/clientes?filtro=carteira','/clientes?filtro=carteira&antes=52','/clientes?filtro=carteira&antes=2']);
});

test('seletor interrompe paginação incompatível em vez de prender a tela em loop',async()=>{
 const e=pagina('processos');let chamadas=0;
 e.ctx.api=async()=>{chamadas++;return Array.from({length:50},(_,i)=>({id:100-i}));};
 await assert.rejects(e.ctx.listarOpcoes('/processos'),/carregar todas as opções/);
 assert.equal(chamadas,2);
});

test('busca ignora resposta antiga e mantém apenas os resultados do filtro atual',async()=>{
 const e=pagina('clientes'),antigo=pendente(),novo=pendente();let chamadas=0;
 vm.runInContext(ler('modulos.js'),e.ctx);
 e.ctx.api=()=>++chamadas===1?antigo.promise:novo.promise;
 const primeira=e.ctx.carregar();
 vm.runInContext("filtrosBusca='Nova'",e.ctx);
 const segunda=e.ctx.carregar();
 novo.resolve([{id:2,nome:'Nova cliente',tipo:'PF',ativo:1}]);await segunda;
 antigo.resolve([{id:1,nome:'Resultado antigo',tipo:'PF',ativo:1}]);await primeira;
 assert.match(e.el('table-box').innerHTML,/Nova cliente/);
 assert.doesNotMatch(e.el('table-box').innerHTML,/Resultado antigo/);
 assert.equal(e.el('result-count').textContent,'1 registro(s) carregado(s)');
});

test('cliques repetidos em carregar mais fazem apenas uma consulta e não duplicam registros',async()=>{
 const e=pagina('clientes'),mais=pendente();let chamadas=0;
 vm.runInContext(ler('modulos.js'),e.ctx);
 e.ctx.api=async()=>{chamadas++;return chamadas===1?Array.from({length:50},(_,i)=>({id:100-i,nome:'Cliente '+(100-i),tipo:'PF',ativo:1})):mais.promise;};
 await e.ctx.carregar();const carga=e.ctx.carregar(true);await e.ctx.carregar(true);
 assert.equal(chamadas,2);
 mais.resolve([{id:50,nome:'Cliente antigo',tipo:'PF',ativo:1}]);await carga;
 assert.equal(e.el('result-count').textContent,'51 registro(s) carregado(s)');
});

test('edição de prazo preserva segundos, exige justificativa ao mudar data e envia o motivo',async()=>{
 const e=pagina('prazos'),chamadas=[];
 e.ctx.api=async(rota,opcoes)=>{chamadas.push({rota,opcoes});return rota==='/processos'?[{id:5,numero:'123',titulo:'Processo'}]:rota==='/usuarios'?[{id:7,nome:'Responsável',papel:'ADMIN',ativo:1}]:[];};
 vm.runInContext(ler('modulos.js'),e.ctx);
 const item={id:3,titulo:'Prazo',processo_id:5,responsavel_id:7,origem:'Intimação',criterio:null,data_final:'2026-11-05 18:00:37',situacao:'ABERTO'};
 await e.ctx.formulario(item);const dialog=e.dialogs[0];
 assert.match(dialog.html,/2026-11-05T18:00:37/);assert.match(dialog.html,/name="justificativa"/);
 const valores={...item,data_final:'2026-11-06T18:00:37',justificativa:''};
 await assert.rejects(dialog.submit({get:chave=>valores[chave]??''}),/justificativa/);
 assert.equal(chamadas.some(x=>x.opcoes?.method==='PUT'),false);
 valores.justificativa='Suspensão confirmada no calendário oficial.';
 await dialog.submit({get:chave=>valores[chave]??''});
 const gravacao=chamadas.find(x=>x.opcoes?.method==='PUT');
 assert.equal(gravacao.rota,'/prazos/3');assert.equal(gravacao.opcoes.body.justificativa,valores.justificativa);
 assert.equal(gravacao.opcoes.body.data_final,'2026-11-06T18:00:37');
});

test('cliente desativado oferece reativação com confirmação e sem restaurar acesso ao portal',async()=>{
 const e=pagina('clientes',{search:'?situacao=INATIVO'}),chamadas=[];
 e.ctx.api=async(rota,opcoes)=>{chamadas.push({rota,opcoes});return opcoes?{mensagem:'Cliente reativado'}:[{id:4,nome:'Cliente de teste',tipo:'PF',ativo:0}];};
 vm.runInContext(ler('modulos.js'),e.ctx);await e.iniciar();await turno();
 assert.ok(chamadas[0].rota.includes('situacao=INATIVO'));
 const html=e.el('table-box').innerHTML;
 assert.match(html,/Reativar cliente/);assert.doesNotMatch(html,/data-editar|data-apagar/);
 const botao={dataset:{reativar:'4'},disabled:false},evento={target:{closest:()=>botao}};
 e.ctx.confirm=()=>false;await e.el('table-box').onclick(evento);
 assert.equal(chamadas.some(x=>x.opcoes?.method==='PATCH'),false);
 let confirmacao='';e.ctx.confirm=mensagem=>{confirmacao=mensagem;return true;};
 await e.el('table-box').onclick(evento);
 assert.match(confirmacao,/portal precisa ser autorizado novamente/);
 assert.equal(chamadas.filter(x=>x.rota==='/clientes/4/reativar'&&x.opcoes?.method==='PATCH').length,1);
 assert.equal(botao.disabled,false);
});

test('exclusão documental aparece apenas para ADMIN e só chama API após confirmação',async()=>{
 for(const papel of ['ADMIN','ADVOGADO','ESTAGIARIO']){
  const e=pagina('documentos',{papel}),chamadas=[];e.ctx.window={};
  e.ctx.api=async(rota,opcoes)=>{chamadas.push({rota,opcoes});return opcoes?{}:[{id:9,nome_original:'Contrato.pdf',tamanho_bytes:1024,processo_numero:'123'}];};
  vm.runInContext(ler('documentos.js'),e.ctx);await e.iniciar();await turno();
  assert.equal(e.el('doc-list').innerHTML.includes('data-excluir="9"'),papel==='ADMIN');
  assert.equal(e.el('doc-processo').required,papel==='ESTAGIARIO');
  if(papel==='ADMIN'){
   const botao={dataset:{excluir:'9'},disabled:false},evento={target:{closest:()=>botao}};
   e.ctx.confirm=()=>false;await e.el('doc-list').onclick(evento);
   assert.equal(chamadas.some(x=>x.opcoes?.method==='DELETE'),false);
   e.ctx.confirm=()=>true;await e.el('doc-list').onclick(evento);
   assert.equal(chamadas.filter(x=>x.rota==='/documentos/9'&&x.opcoes?.method==='DELETE').length,1);
  }
 }
});

test('assistente vincula a prévia ao cálculo correspondente e exige recalcular ao editar os dados',async()=>{
 const e=pagina('assistente-prazos',{papel:'ESTAGIARIO'}),respostas=[pendente(),pendente()],registrados=[];let consultas=0;
 const eventos=new Map();e.el('form-prazo').addEventListener=(nome,fn)=>eventos.set(nome,fn);
 e.el('inicio').value='2026-11-03';e.el('quantidade').value='1';e.el('unidade').value='UTEIS';
 e.ctx.api=async(rota,opcoes)=>{if(rota.endsWith('/simular'))return respostas[consultas++].promise;registrados.push(opcoes.body);return {};};
 vm.runInContext(ler('assistente-prazos.js'),e.ctx);await e.iniciar();
 const primeira=e.el('form-prazo').onsubmit({preventDefault(){}});
 e.el('quantidade').value='2';const segunda=e.el('form-prazo').onsubmit({preventDefault(){}});
 respostas[1].resolve({previsao:'2026-11-05',quantidade:2,diasIgnorados:0,descricao:'Último cálculo'});await segunda;
 respostas[0].resolve({previsao:'2026-11-04',quantidade:1,diasIgnorados:0,descricao:'Cálculo antigo'});await primeira;
 assert.match(e.el('resultado-prazo').innerHTML,/Último cálculo/);assert.doesNotMatch(e.el('resultado-prazo').innerHTML,/Cálculo antigo/);
 eventos.get('input')();await e.el('form-conferencia').onsubmit({preventDefault(){}});
 assert.equal(registrados.length,0);assert.match(e.avisos.at(-1)[0],/Calcule novamente/);
});

test('prazos e tarefas abrem a aba de atrasados quando o dashboard fornece o filtro VENCIDO',async()=>{
 for(const page of ['prazos','tarefas']){
  const e=pagina(page,{search:'?situacao=VENCIDO'}),chamadas=[];
  e.ctx.api=async rota=>{chamadas.push(rota);return [];};
  vm.runInContext(ler('modulos.js'),e.ctx);await e.iniciar();await turno();
  assert.ok(chamadas.includes('/'+page+'?situacao=VENCIDO'));
  assert.match(e.el('table-box').innerHTML,/Nenhum registro em “Atrasad[oa]s”/);
 }
});

test('dashboard destaca atrasos com links acionáveis e cartões abrem a etapa correta da tarefa',()=>{
 const e=pagina('dashboard');vm.runInContext(ler('dashboard.js'),e.ctx);
 e.ctx.montarPendencias({prazosVencidos:3,tarefasVencidas:2});
 const alvo=e.el('dashboard-pendencias');assert.equal(alvo.hidden,false);
 assert.match(alvo.innerHTML,/3 prazo\(s\) em atraso/);assert.match(alvo.innerHTML,/prazos\.html\?situacao=VENCIDO/);
 assert.match(alvo.innerHTML,/2 tarefa\(s\) em atraso/);assert.match(alvo.innerHTML,/tarefas\.html\?situacao=VENCIDO/);
 e.ctx.montarPendencias({prazosVencidos:0,tarefasVencidas:0});assert.equal(alvo.hidden,true);assert.equal(alvo.innerHTML,'');
 e.ctx.ico=()=>'';
 e.ctx.montarBoard({workflow:[{titulo:'Conferir <protocolo>',situacao:'EM_ANDAMENTO',responsavel_nome:'Advogado',prioridade:'ALTA'}]});
 const html=e.el('workflow-board').innerHTML;
 assert.match(html,/tarefas\.html\?situacao=EM_ANDAMENTO&amp;q=Conferir%20%3Cprotocolo%3E/);
 assert.match(html,/Conferir &lt;protocolo&gt;/);
});

test('convites e documentos interceptam envio nativo durante consulta inicial da sessão',async()=>{
 for(const [page,arquivo,formId] of [['portal-admin','portal-admin.js','convite-form'],['documentos','documentos.js','doc-form']]){
  const e=pagina(page),sessao=pendente(),botao={disabled:false};e.el(formId).querySelector=()=>botao;
  e.ctx.iniciarPagina=()=>sessao.promise;
  vm.runInContext(ler(arquivo),e.ctx);const inicio=e.iniciar();
  assert.equal(botao.disabled,true);let interceptado=false;
  e.el(formId).onsubmit({preventDefault(){interceptado=true;}});assert.equal(interceptado,true);
  sessao.resolve(false);await inicio;
 }
});
