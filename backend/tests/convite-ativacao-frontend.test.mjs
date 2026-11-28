import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=name=>readFileSync(new URL('../../frontend/js/'+name,import.meta.url),'utf8');
const token='a'.repeat(64),senha='Senha-somente-fixture-123';
function ambiente(nome,{convite=true,legado=false,verificacao,ativacao}={}){
 let iniciar;
 const chamadas=[],historico=[],destinos=[],cache=new Map();
 const elementos=new Map();
 const elemento=id=>{
  if(!elementos.has(id))elementos.set(id,{hidden:true,disabled:false,textContent:'',value:'',style:{},setAttribute(){},append(){}});
  return elementos.get(id);
 };
 const botao={disabled:false,textContent:''};
 const form=elemento(nome==='ativar-cliente.js'?'ativacao':'redefinir-form');
 form.elements={novaSenha:{value:senha},confirma:{value:senha}};
 form.querySelector=()=>botao;form.reset=()=>{form.limpo=true;};
 elemento('nome').value='Cliente da fixture';elemento('senha').value=senha;elemento('confirmar').value=senha;
 const location={hash:legado?'':`#token=${token}${convite?'&convite=1':''}`,search:legado?'?token='+token:'',replace:destino=>destinos.push(destino)};
 const ctx=vm.createContext({URLSearchParams,document:{addEventListener:(_n,fn)=>{iniciar=fn;},getElementById:elemento,title:''},
  history:{replaceState:(_a,_b,url)=>historico.push(url)},location,
  sessionStorage:{setItem:(k,v)=>cache.set(k,v)},STORAGE_USER:'usuario',
  api:async(rota,opcoes)=>{
   chamadas.push({rota,body:opcoes.body});
   if(rota.endsWith('/verificar'))return verificacao?verificacao(chamadas.length):{expiraEm:'2026-11-01 12:00:00'};
   return ativacao?ativacao():{mensagem:'Senha criada e e-mail confirmado.',usuario:{id:9,papel:'CLIENTE'}};
  }});
 vm.runInContext(source(nome),ctx);
 return {iniciar,form,botao,elemento,chamadas,historico,destinos,cache};
}

test('funcionário verifica convite antes de criar senha e envia somente token e senha escolhida',async()=>{
 const e=ambiente('redefinir-senha.js');await e.iniciar();
 assert.equal(e.historico[0],'redefinir-senha.html');assert.equal(e.form.hidden,false);
 assert.equal(e.chamadas[0].rota,'/auth/convite/verificar');assert.deepEqual(Object.keys(e.chamadas[0].body),['token']);
 await e.form.onsubmit({preventDefault(){}});
 assert.equal(e.chamadas[1].rota,'/auth/redefinir-senha');
 assert.deepEqual({...e.chamadas[1].body},{token,novaSenha:senha});
 assert.equal(e.form.hidden,true);assert.equal(e.botao.disabled,false);
 assert.match(e.elemento('redefinir-mensagem').textContent,/Senha criada/);
});

for(const nome of ['redefinir-senha.js','ativar-cliente.js'])test(`${nome}: convite indisponível não pede senha nem oferece nova ativação`,async()=>{
 const e=ambiente(nome,{verificacao:()=>{throw Object.assign(Error('Convite expirado ou cancelado.'),{status:410});}});
 await e.iniciar();assert.equal(e.form.hidden,true);assert.equal(e.chamadas.length,1);
 const id=nome==='ativar-cliente.js'?'ativacao-aviso':'redefinir-aviso';
 assert.match(e.elemento(id).textContent,/expirado ou cancelado/);
 assert.equal(e.elemento(nome==='ativar-cliente.js'?'ativacao-tentar-novamente':'convite-tentar-novamente').hidden,true);
});

test('falha de rede na verificação pode ser repetida sem perder o convite privado',async()=>{
 const e=ambiente('ativar-cliente.js',{verificacao:vez=>{if(vez===1)throw Error('Conexão indisponível.');return {};}});
 await e.iniciar();assert.equal(e.form.hidden,true);
 const repetir=e.elemento('ativacao-tentar-novamente');assert.equal(repetir.hidden,false);
 await repetir.onclick();assert.equal(e.form.hidden,false);assert.equal(repetir.hidden,true);
 assert.equal(e.chamadas[1].body.token,token);
});

for(const legado of [false,true])test(`cliente ativa pelo convite ${legado?'legado':'novo'} sem escolher perfil ou outro cadastro`,async()=>{
 const e=ambiente('ativar-cliente.js',{legado});await e.iniciar();
 assert.deepEqual(e.historico,['ativar-cliente.html']);assert.equal(e.form.hidden,false);
 assert.equal(e.chamadas[0].rota,'/portal/convite/verificar');
 await e.form.onsubmit({preventDefault(){}});
 assert.equal(e.chamadas[1].rota,'/portal/ativar');
 assert.deepEqual({...e.chamadas[1].body},{token,nome:'Cliente da fixture',senha});
 assert.deepEqual(e.destinos,['portal.html']);assert.equal(JSON.parse(e.cache.get('usuario')).papel,'CLIENTE');
 assert.equal(e.form.limpo,true);
});

test('convite cancelado depois da verificação continua bloqueando o envio final',async()=>{
 const e=ambiente('ativar-cliente.js',{ativacao:()=>{throw Object.assign(Error('Convite já utilizado.'),{status:410});}});
 await e.iniciar();await e.form.onsubmit({preventDefault(){}});
 assert.equal(e.form.hidden,true);assert.deepEqual(e.destinos,[]);assert.equal(e.cache.size,0);
 assert.match(e.elemento('ativacao-aviso').textContent,/novo/);
});

test('recuperação de senha comum preserva seu próprio fluxo sem exigir convite',async()=>{
 const e=ambiente('redefinir-senha.js',{convite:false});await e.iniciar();
 assert.equal(e.chamadas.length,0);assert.equal(e.form.hidden,false);
 await e.form.onsubmit({preventDefault(){}});assert.equal(e.chamadas[0].rota,'/auth/redefinir-senha');
});

test('confirmação de e-mail aceita fragmento e links antigos e remove o token antes de chamar API',async()=>{
 for(const legado of [false,true]){
  let iniciar;const eventos=[];
  const form={elements:{email:{value:''}},querySelector:()=>({disabled:false})};const ids={confirmacao:{textContent:''},'reenviar-form':form,'reenviar-mensagem':{textContent:''}};
  const ctx=vm.createContext({URLSearchParams,document:{addEventListener:(_n,fn)=>{iniciar=fn;},getElementById:id=>ids[id]},
   location:{hash:legado?'':'#token='+token,search:legado?'?token='+token:'',pathname:'/verificar-email.html'},
   history:{replaceState:()=>eventos.push('limpou')},api:async(rota,options)=>{assert.equal(eventos[0],'limpou');eventos.push(rota);assert.equal(options.body.token,token);return {mensagem:'Confirmado.'};}});
  vm.runInContext(source('verificar-email.js'),ctx);await iniciar();
  assert.equal(ids.confirmacao.textContent,'Confirmado.');assert.ok(eventos.includes('/auth/verificar-email'));
 }
});

test('orientação de MFA aparece para administrador sem segundo fator e aponta à configuração',async()=>{
 for(const [papel,ativo,esperado] of [['ADMIN',false,true],['ADMIN',true,false],['ADVOGADO',false,false]]){
  const avisos=[],consultas=[];
  const ctx=vm.createContext({usuarioAtual:()=>({papel}),document:{body:{dataset:{page:'dashboard'}},
   querySelector:()=>({prepend:aviso=>avisos.push(aviso)}),getElementById:()=>null,
   createElement:tipo=>({tipo,filhos:[],setAttribute(){},append(...filhos){this.filhos.push(...filhos);}})},
   api:async rota=>{consultas.push(rota);return {ativo};}});
  vm.runInContext(source('layout.js'),ctx);await vm.runInContext('orientarSegurancaAdmin()',ctx);
  assert.equal(avisos.length,esperado?1:0);
  if(esperado){assert.equal(avisos[0].filhos[1].href,'perfil.html#seguranca');assert.match(avisos[0].filhos[0].textContent,/códigos de recuperação/);}
  if(papel!=='ADMIN')assert.equal(consultas.length,0);
 }
});
