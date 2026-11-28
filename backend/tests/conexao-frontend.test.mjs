import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=nome=>readFileSync(new URL('../../frontend/js/'+nome,import.meta.url),'utf8');

function apiContext(fetch){
 const context=vm.createContext({fetch,AbortController,setTimeout,clearTimeout,window:{LEX_API_BASE:'/api/v1'},
  sessionStorage:{removeItem(){}},location:{}});
 vm.runInContext(read('api.js'),context);return context;
}

for(const corpoPendente of [false,true])test(`consulta de sessão lenta termina com aviso, inclusive ${corpoPendente?'durante o corpo':'antes dos cabeçalhos'}`,async()=>{
 const context=apiContext(async(_url,{signal})=>{
  const pendente=()=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('Abortado')),{once:true}));
  if(corpoPendente)return {status:200,ok:true,json:pendente};
  return pendente();
 });
 await assert.rejects(vm.runInContext("api('/auth/me',{timeoutMs:10})",context),erro=>erro.codigo==='CONEXAO_LENTA');
});

test('requisições normais preservam cookies e erro HTTP sem cancelamento automático',async()=>{
 let options;
 const context=apiContext(async(_url,recebido)=>{options=recebido;return {status:410,ok:false,json:async()=>({erro:'Convite expirado',codigo:'CONVITE_EXPIRADO'})};});
 await assert.rejects(vm.runInContext("api('/portal/ativar',{method:'POST',body:{token:'fixture'}})",context),erro=>erro.status===410&&erro.codigo==='CONVITE_EXPIRADO');
 assert.equal(options.credentials,'same-origin');assert.equal(options.headers['X-Lex-Request'],'1');assert.equal(options.signal,undefined);
});

test('login libera o formulário após demora da consulta de sessão e mantém o aviso visível',async()=>{
 let iniciar;const botao={disabled:false},msg={style:{},textContent:''};
 const campos={email:{value:'fixture@example.invalid'},senha:{value:'senha-sintetica'},namedItem:()=>null};
 const form={elements:campos,querySelector:()=>botao};const ids={'form-login':form,'login-erro':msg};
 const context=vm.createContext({document:{addEventListener:(_n,fn)=>{iniciar=fn;},getElementById:id=>ids[id]||null},
  sessionStorage:{removeItem(){},setItem(){}},STORAGE_USER:'usuario',location:{replace(){}},
  api:async(rota,opcoes)=>{assert.equal(rota,'/auth/me');assert.equal(opcoes.timeoutMs,5000);throw Object.assign(Error('Conexão lenta'),{codigo:'CONEXAO_LENTA'});}});
 vm.runInContext(read('login.js'),context);await iniciar();
 assert.equal(botao.disabled,false);assert.equal(typeof form.onsubmit,'function');assert.match(msg.textContent,/sessão demorou/);
});
