import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const ler=arquivo=>readFileSync(new URL('../../frontend/js/'+arquivo,import.meta.url),'utf8');
const pendente={id:12,cliente_id:4,cliente_nome:'Cliente <script>',email:'cliente@example.invalid',status:'PENDENTE',criado_em:'2026-10-01 12:00:00',expira_em:'2099-10-03 12:00:00'};
function ambiente(arquivo,api,{page='portal-admin',search='',confirmar=true}={}){
 const elementos=new Map(),avisos=[],eventos=new Map();let iniciar;
 function elemento(id){
  if(!elementos.has(id))elementos.set(id,{id,innerHTML:'',textContent:'',value:'',hidden:false,disabled:false,checked:false,
   closest:()=>({}),addEventListener:(evento,fn)=>eventos.set(id+':'+evento,fn),querySelector:()=>elemento(id+'-botao'),select(){}});
  return elementos.get(id);
 }
 const contexto=vm.createContext({
  document:{body:{dataset:{page}},getElementById:elemento,addEventListener:(evento,fn)=>{if(evento==='DOMContentLoaded')iniciar=fn;}},
  location:{search,href:'http://localhost:3001/portal-admin.html'},URL,URLSearchParams,Date,console,
  localStorage:{getItem:()=>null},usuarioAtual:()=>({id:1,papel:'ADMIN'}),
  iniciarPagina:async()=>true,api,confirm:()=>confirmar,prompt(){},
  avisar:(...args)=>avisos.push(args),navigator:{clipboard:{writeText:async()=>{}}}
 });
 vm.runInContext(ler('ui.js'),contexto);vm.runInContext('toast=(...args)=>avisar(...args)',contexto);
 vm.runInContext(ler(arquivo),contexto);
 return {contexto,elemento,avisos,eventos,iniciar:async()=>{await iniciar?.();await new Promise(setImmediate);}};
}
const clicar=botao=>({target:{closest:()=>botao}});

test('portal mostra status do servidor, escapa identidade e não oferece reenvio de convite aceito ou cancelado',async()=>{
 const convites=[pendente,{...pendente,id:13,status:'EXPIRADO'},{...pendente,id:14,status:'ACEITO'},{...pendente,id:15,status:'REVOGADO'}];
 const e=ambiente('portal-admin.js',async rota=>rota==='/clientes'?[]:convites);
 await e.iniciar();const tabela=e.elemento('convites-tabela').innerHTML;
 assert.match(tabela,/Convite pendente/);assert.match(tabela,/Convite expirado/);assert.match(tabela,/Acesso ativado/);assert.match(tabela,/Convite cancelado/);
 assert.ok(tabela.includes('Cliente &lt;script&gt;'));assert.ok(!tabela.includes('Cliente <script>'));
 assert.ok(tabela.includes('data-reenviar="12"'));assert.ok(tabela.includes('data-reenviar="13"'));
 assert.ok(!tabela.includes('data-reenviar="14"'));assert.ok(!tabela.includes('data-cancelar="15"'));
});

test('reenviar convite pelo portal chama a API certa, atualiza a lista e distingue link local de envio por e-mail',async()=>{
 const chamadas=[];let versao=0;
 const e=ambiente('portal-admin.js',async(rota,opcoes)=>{
  chamadas.push([rota,opcoes?.method]);
  if(rota==='/clientes')return [];
  if(rota.endsWith('/reenviar')){versao++;return {mensagem:'Novo convite gerado.',url:'/ativar-cliente.html#token=teste-local'};}
  return [{...pendente,status:versao?'PENDENTE':'EXPIRADO'}];
 });
 await e.iniciar();const botao={dataset:{reenviar:'12'},disabled:false};
 await e.elemento('convites-tabela').onclick(clicar(botao));
 assert.ok(chamadas.some(([rota,metodo])=>rota==='/portal/admin/convites/12/reenviar'&&metodo==='POST'));
 assert.equal(chamadas.filter(([rota])=>rota==='/portal/admin/convites').length,2);
 assert.equal(botao.disabled,false);assert.equal(e.elemento('convite-link').hidden,false);
 assert.equal(e.elemento('link-copiavel').value,'http://localhost:3001/ativar-cliente.html#token=teste-local');
 assert.match(e.elemento('convites-tabela').innerHTML,/Convite pendente/);
 // Um envio posterior aceito pelo serviço remove o link de teste anterior.
 e.elemento('email').value='cliente@example.invalid';e.elemento('cliente').value='4';
 e.contexto.api=async(rota,opcoes)=>opcoes?.method==='POST'?{mensagem:'Convite aceito pelo serviço de e-mail.'}:[pendente];
 await e.elemento('convite-form').onsubmit({preventDefault(){}});
 assert.equal(e.elemento('convite-link').hidden,true);assert.equal(e.elemento('link-copiavel').value,'');
});

test('cancelar convite exige confirmação e falha de envio fica visível sem anunciar sucesso',async()=>{
 const chamadas=[];
 const e=ambiente('portal-admin.js',async(rota,opcoes)=>{
  chamadas.push([rota,opcoes?.method]);
  if(rota==='/clientes')return [];
  if(opcoes?.method)throw Error('O provedor recusou a autenticação.');
  return [pendente];
 },{confirmar:false});
 await e.iniciar();
 await e.elemento('convites-tabela').onclick(clicar({dataset:{cancelar:'12'}}));
 assert.ok(!chamadas.some(([,metodo])=>metodo==='DELETE'));
 const botao={dataset:{reenviar:'12'},disabled:false};
 await e.elemento('convites-tabela').onclick(clicar(botao));
 assert.deepEqual(e.avisos,[['O provedor recusou a autenticação.','error']]);
 assert.equal(botao.disabled,false);assert.equal(e.elemento('link-copiavel').value,'');
 e.contexto.confirm=()=>true;e.contexto.api=async(rota,opcoes)=>{chamadas.push([rota,opcoes?.method]);return opcoes?.method==='DELETE'?{mensagem:'Convite cancelado.'}:[{...pendente,status:'REVOGADO'}];};
 await e.elemento('convites-tabela').onclick(clicar({dataset:{cancelar:'12'}}));
 assert.ok(chamadas.some(([rota,metodo])=>rota==='/portal/admin/convites/12'&&metodo==='DELETE'));
 assert.match(e.elemento('convites-tabela').innerHTML,/Convite cancelado/);
});

test('equipe usa convite como padrão e separa contas de clientes sem perder sua gestão',async()=>{
 const chamadas=[];let colaborador={id:2,nome:'Pessoa convidada',email:'pessoa@example.invalid',papel:'ADVOGADO',ativo:1,convite_status:'EXPIRADO',convite_expira_em:'2026-10-01 12:00:00'};
 const e=ambiente('modulos.js',async(rota,opcoes)=>{
  chamadas.push([rota,opcoes?.method]);
  if(opcoes?.method==='POST'){colaborador={...colaborador,convite_status:'PENDENTE'};return {mensagem:'Convite reenviado.'};}
  if(opcoes?.method==='DELETE'){colaborador={...colaborador,ativo:0,convite_status:'INATIVO'};return {mensagem:'Convite cancelado.'};}
  return [colaborador];
 },{page:'usuarios'});
 await e.iniciar();assert.equal(chamadas[0][0],'/usuarios?');assert.match(e.elemento('table-box').innerHTML,/Convite expirado/);
 // Admin cadastra cliente ou colaborador pelo mesmo botão (Pessoas); a escolha leva ao formulário certo.
 assert.equal(e.elemento('new-label').textContent,'+ Cadastrar pessoa');
 assert.deepEqual([...vm.runInContext('tiposPessoaPermitidos()',e.contexto)],['clientes','usuarios']);
 await e.elemento('table-box').onclick(clicar({dataset:{reenviarConvite:'2'},disabled:false}));
 assert.match(e.elemento('table-box').innerHTML,/Convite pendente/);
 await e.elemento('table-box').onclick(clicar({dataset:{cancelarConvite:'2'},disabled:false}));
 assert.match(e.elemento('table-box').innerHTML,/Desativado/);
 assert.ok(!e.elemento('table-box').innerHTML.includes('data-reenviar-convite'));
 e.elemento('mostrar-clientes').checked=true;await e.eventos.get('mostrar-clientes:change')();
 assert.ok(chamadas.some(([rota])=>rota==='/usuarios?incluirClientes=1'));
 const clientes=ambiente('modulos.js',async rota=>{assert.equal(rota,'/usuarios?incluirClientes=1');return [];},{page:'usuarios',search:'?clientes=1'});
 await clientes.iniciar();assert.equal(clientes.elemento('mostrar-clientes').checked,true);
});

test('solicitação aprovada só oferece reenvio enquanto a confirmação está pendente',()=>{
 const e=ambiente('aprovacoes.js',async()=>[]);
 e.contexto.pedido={id:4,status:'APROVADO',ativo:1,email_verificado_em:null};
 assert.match(vm.runInContext('estadoPedido(pedido)',e.contexto),/Confirmação de e-mail pendente/);
 assert.match(vm.runInContext('acoesPedido(pedido)',e.contexto),/Reenviar confirmação/);
 e.contexto.pedido.email_verificado_em='2026-10-30 12:00:00';
 assert.match(vm.runInContext('estadoPedido(pedido)',e.contexto),/Acesso ativo/);
 assert.equal(vm.runInContext('acoesPedido(pedido)',e.contexto),'—');
 e.contexto.pedido.ativo=0;
 assert.match(vm.runInContext('estadoPedido(pedido)',e.contexto),/Acesso desativado/);
 assert.equal(vm.runInContext('acoesPedido(pedido)',e.contexto),'—');
});
