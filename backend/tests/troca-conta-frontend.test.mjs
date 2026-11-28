import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../../frontend/js/login.js',import.meta.url),'utf8');
const apiSource=readFileSync(new URL('../../frontend/js/api.js',import.meta.url),'utf8');

async function login({usuario={id:1,nome:'Admin <teste>',email:'admin@example.invalid',papel:'ADMIN'},falhaLogout=false,esperarSessao}={}){
 let iniciar,atual=usuario;const chamadas=[],navegacoes=[],storage=new Map(),botao={disabled:false};
 const campos={email:{value:'',focus(){this.focado=true;}},senha:{value:''},codigoMfa:{value:''},codigoRecuperacao:null};
 campos.namedItem=nome=>campos[nome];
 const form={elements:campos,hidden:false,resets:0,querySelector:()=>botao,reset(){this.resets++;campos.email.value='';campos.senha.value='';}};
 const ids={'form-login':form,'login-erro':{textContent:'',style:{}},'login-sessao-atual':{hidden:true},'login-sessao-descricao':{textContent:''},'login-sessao-erro':{textContent:''},'login-continuar':{disabled:false},'login-outra-conta':{disabled:false}};
 const contexto=vm.createContext({document:{addEventListener:(_,cb)=>{iniciar=cb;},getElementById:id=>ids[id]||null},
  sessionStorage:{setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},STORAGE_USER:'usuario',
  location:{replace:destino=>navegacoes.push(destino)},paginaInicialPorPapel:papel=>papel==='SECRETARIA'?'clientes.html':papel==='FINANCEIRO'?'financeiro.html':'dashboard.html',
  api:async(rota,opcoes)=>{
   chamadas.push({rota,opcoes});
   if(rota==='/auth/me'){if(esperarSessao)await esperarSessao;if(!atual)throw Error('Sem sessão');return atual;}
   if(rota==='/auth/logout'){if(falhaLogout)throw Error('Sem conexão');atual=null;return {};}
   if(rota==='/auth/login'){atual={id:2,nome:'Funcionário',email:opcoes.body.email,papel:'SECRETARIA'};return {usuario:atual};}
   throw Error('Rota inesperada');
  }});
 vm.runInContext(source,contexto);const pronto=iniciar();
 return {ids,form,campos,botao,chamadas,navegacoes,storage,pronto};
}

test('sessão administrativa oferece escolha em vez de impedir a troca com redirecionamento automático',async()=>{
 const t=await login();await t.pronto;
 assert.deepEqual(t.navegacoes,[]);assert.equal(t.ids['login-sessao-atual'].hidden,false);assert.equal(t.form.hidden,true);
 assert.match(t.ids['login-sessao-descricao'].textContent,/Admin <teste>/);
 assert.equal(t.ids['login-sessao-descricao'].innerHTML,undefined);
 t.ids['login-continuar'].onclick();assert.deepEqual(t.navegacoes,['dashboard.html']);
});
test('troca encerra sessão e permite autenticar funcionário com identidade própria',async()=>{
 const t=await login();await t.pronto;await t.ids['login-outra-conta'].onclick();
 assert.equal(t.chamadas[1].rota,'/auth/logout');assert.equal(t.chamadas[1].opcoes.method,'POST');
 assert.equal(t.storage.has('usuario'),false);assert.equal(t.form.hidden,false);assert.equal(t.ids['login-sessao-atual'].hidden,true);assert.equal(t.form.resets,1);
 t.campos.email.value='funcionario@example.invalid';t.campos.senha.value='senha-sintetica';
 await t.form.onsubmit({preventDefault(){}});
 assert.equal(t.chamadas.at(-1).rota,'/auth/login');assert.equal(t.chamadas.at(-1).opcoes.body.email,'funcionario@example.invalid');
 assert.equal(JSON.parse(t.storage.get('usuario')).id,2);assert.deepEqual(t.navegacoes,['clientes.html']);
});
test('falha ao sair mantém sessão e mostra erro visível no seletor de conta',async()=>{
 const t=await login({falhaLogout:true});await t.pronto;await t.ids['login-outra-conta'].onclick();
 assert.equal(t.form.hidden,true);assert.equal(t.ids['login-sessao-atual'].hidden,false);assert.match(t.ids['login-sessao-erro'].textContent,/Não foi possível encerrar/);
 assert.equal(JSON.parse(t.storage.get('usuario')).id,1);assert.deepEqual(t.navegacoes,[]);
 assert.equal(t.ids['login-outra-conta'].disabled,false);
});
test('formulário impede envio durante consulta da sessão e fica disponível para usuário desconectado',async()=>{
 let liberar;const consulta=new Promise(resolve=>{liberar=resolve;});const t=await login({usuario:null,esperarSessao:consulta});
 let preveniu=false;await t.form.onsubmit({preventDefault(){preveniu=true;}});
 assert.equal(preveniu,true);assert.equal(t.chamadas.some(c=>c.rota==='/auth/login'),false);
 liberar();await t.pronto;assert.equal(t.form.hidden,false);assert.equal(t.botao.disabled,false);
 const html=readFileSync(new URL('../../frontend/login.html',import.meta.url),'utf8');assert.match(html,/<form id="form-login" method="post">/);
});
for(const falha of [false,true])test(`sair pela navegação ${falha?'preserva sessão se servidor recusar':'só redireciona depois de confirmar logout'}`,async()=>{
 const storage=new Map([['lex_usuario','admin']]),avisos=[];
 const ctx=vm.createContext({sessionStorage:{getItem:k=>storage.get(k),removeItem:k=>storage.delete(k)},window:{LEX_API_BASE:'/api/v1'},location:{href:'dashboard.html'},toast:(msg)=>avisos.push(msg),fetch:async()=>({ok:!falha})});
 vm.runInContext(apiSource,ctx);const ok=await vm.runInContext('sair()',ctx);
 assert.equal(ok,!falha);assert.equal(storage.has('lex_usuario'),falha);assert.equal(ctx.location.href,falha?'dashboard.html':'login.html');assert.equal(avisos.length,falha?1:0);
});
