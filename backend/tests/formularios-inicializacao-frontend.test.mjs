import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const ler=arquivo=>readFileSync(new URL('../../frontend/js/'+arquivo,import.meta.url),'utf8');
function pendente(){let resolver;const promise=new Promise(resolve=>{resolver=resolve;});return {promise,resolver};}
const proximoTurno=()=>new Promise(setImmediate);

test('perfil impede envio nativo e alteração de senha enquanto sessão e preferências estão carregando',async()=>{
 const sessao=pendente(),conta=pendente(),preferencias=pendente(),chamadas=[],elementos=new Map();let iniciar;
 const botao={disabled:false};
 const campos={senhaAtual:{value:'senha-atual-sintetica'},novaSenha:{value:'senha-nova-sintetica'}};
 const form={querySelector:()=>botao,elements:{namedItem:nome=>campos[nome]},reset(){this.limpo=true;}};
 function elemento(id){if(id==='senha-form')return form;if(!elementos.has(id))elementos.set(id,{textContent:'',innerHTML:'',hidden:false});return elementos.get(id);}
 const contexto=vm.createContext({URLSearchParams,window:{addEventListener(){}},
  document:{getElementById:elemento,addEventListener:(_,fn)=>{iniciar=fn;}},
  iniciarPagina:()=>sessao.promise,usuarioAtual:()=>({papel:'ADMIN'}),esc:String,location:{search:''},
  api:async(rota,opcoes)=>{
   chamadas.push({rota,metodo:opcoes?.method});
   if(rota==='/auth/me')return conta.promise;
   if(rota==='/auth/preferencias')return preferencias.promise;
   if(rota==='/auth/mfa/status')return {ativo:false,codigosRestantes:0};
   if(rota==='/auth/senha')return {mensagem:'Senha alterada.'};
   throw Error('Rota inesperada');
  },toast(){},setTimeout(){},sair(){},console
 });
 vm.runInContext(ler('perfil.js'),contexto);const inicializacao=iniciar();
 async function tentarDuranteInicio(){
  let interceptado=false;await form.onsubmit({preventDefault(){interceptado=true;}});
  assert.equal(interceptado,true);assert.equal(botao.disabled,true);
  assert.ok(!chamadas.some(chamada=>chamada.metodo==='PATCH'));
 }
 assert.equal(typeof form.onsubmit,'function');await tentarDuranteInicio();
 sessao.resolver(true);await proximoTurno();await tentarDuranteInicio();
 conta.resolver({nome:'Conta de teste',email:'teste@example.invalid',papel:'ADMIN',escritorioId:1});await proximoTurno();await tentarDuranteInicio();
 preferencias.resolver({disponivel:false});await inicializacao;
 assert.equal(botao.disabled,false);
 assert.equal(elemento('mfa-orientacao-admin').hidden,false,'a orientação MFA do administrador permanece disponível');
 let interceptado=false;await form.onsubmit({preventDefault(){interceptado=true;}});
 assert.equal(interceptado,true);assert.equal(form.limpo,true);
 assert.equal(chamadas.filter(chamada=>chamada.rota==='/auth/senha'&&chamada.metodo==='PATCH').length,1);
});

test('confirmação lenta já intercepta o reenvio e preserva token apenas na requisição autorizada',async()=>{
 const verificacao=pendente(),chamadas=[],historico=[];let iniciar;
 const token='a'.repeat(64),botao={disabled:false};
 const form={querySelector:()=>botao,elements:{email:{value:'teste@example.invalid'}}};
 const ids={'reenviar-form':form,'reenviar-mensagem':{textContent:''},confirmacao:{textContent:''}};
 const contexto=vm.createContext({URLSearchParams,
  document:{getElementById:id=>ids[id],addEventListener:(_,fn)=>{iniciar=fn;}},
  location:{hash:'#token='+token,search:'',pathname:'/verificar-email.html'},history:{replaceState:(_,__,url)=>historico.push(url)},
  api:async(rota,opcoes)=>{chamadas.push({rota,opcoes});return rota==='/auth/verificar-email'?verificacao.promise:{mensagem:'Confira seu e-mail.'};}
 });
 vm.runInContext(ler('verificar-email.js'),contexto);const inicializacao=iniciar();
 assert.equal(typeof form.onsubmit,'function');assert.equal(botao.disabled,true);
 assert.deepEqual(historico,['verificar-email.html']);
 let interceptado=false;await form.onsubmit({preventDefault(){interceptado=true;}});
 assert.equal(interceptado,true);assert.equal(chamadas.length,1);
 assert.equal(chamadas[0].rota,'/auth/verificar-email');assert.equal(chamadas[0].opcoes.body.token,token);
 verificacao.resolver({mensagem:'E-mail confirmado.'});await inicializacao;assert.equal(botao.disabled,false);
 await form.onsubmit({preventDefault(){}});
 assert.equal(chamadas.length,2);assert.equal(chamadas[1].rota,'/auth/reenviar-confirmacao');
 assert.equal(chamadas[1].opcoes.body.token,undefined);assert.equal(ids['reenviar-mensagem'].textContent,'Confira seu e-mail.');
});
