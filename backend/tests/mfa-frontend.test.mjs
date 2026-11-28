import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const read=caminho=>readFileSync(new URL('../../'+caminho,import.meta.url),'utf8');

test('códigos aparecem uma vez, exigem confirmação de guarda e saem da memória da página ao continuar',()=>{
 const elementos=new Map();
 const elemento=id=>{
  if(!elementos.has(id))elementos.set(id,{hidden:true,disabled:false,value:'',checked:false,textContent:'',scrollIntoView(){},focus(){}});
  return elementos.get(id);
 };
 const acoes=[{disabled:false},{disabled:false}];
 const eventos=new Map(),removidos=[];
 const location={replace(destino){this.destino=destino;}};
 const contexto=vm.createContext({
  document:{getElementById:elemento,querySelectorAll:()=>acoes,addEventListener(){}},
  window:{addEventListener:(evento,fn)=>eventos.set(evento,fn)},
  sessionStorage:{removeItem:chave=>removidos.push(chave)},STORAGE_USER:'lex-user',location,
  // Qualquer tentativa de persistir códigos falha o teste.
  localStorage:{setItem(){throw Error('Códigos não podem ser persistidos');}},console
 });
 vm.runInContext(read('frontend/js/perfil.js'),contexto);
 contexto.resultado={mensagem:'MFA ativado.',codigosRecuperacao:Array.from({length:10},(_,i)=>'ABCD-1234-EF00-5678-'+String(i).padStart(4,'0'))};
 vm.runInContext('mostrarCodigosRecuperacao(resultado)',contexto);
 assert.equal(elemento('codigos-recuperacao-painel').hidden,false);
 assert.equal(elemento('codigos-recuperacao').value.split('\n').length,10);
 assert.equal(elemento('concluir-codigos-mfa').disabled,true);
 assert.ok(acoes.every(botao=>botao.disabled));
 let bloqueouSaida=false;eventos.get('beforeunload')({preventDefault(){bloqueouSaida=true;}});assert.equal(bloqueouSaida,true);
 elemento('concluir-codigos-mfa').onclick();assert.equal(location.destino,undefined);
 elemento('codigos-mfa-guardados').checked=true;elemento('codigos-mfa-guardados').onchange();
 assert.equal(elemento('concluir-codigos-mfa').disabled,false);
 elemento('concluir-codigos-mfa').onclick();
 assert.equal(elemento('codigos-recuperacao').value,'');assert.equal(location.destino,'login.html');assert.deepEqual(removidos,['lex-user']);
 bloqueouSaida=false;eventos.get('beforeunload')({preventDefault(){bloqueouSaida=true;}});assert.equal(bloqueouSaida,false);
});

test('login oferece recovery code sem remover a exigência de senha',()=>{
 const html=read('frontend/login.html');
 assert.match(html,/id="senha"[^>]*required/);
 assert.match(html,/name="codigoRecuperacao"[^>]*autocomplete="off"/);
 assert.match(html,/Cada código funciona uma vez; sua senha continua obrigatória/);
 assert.match(read('frontend/js/login.js'),/codigoMfa:codigoRecuperacao\?undefined/);
});

test('interface da equipe oferece reset de MFA apenas para outro usuário',()=>{
 const contexto=vm.createContext({document:{body:{dataset:{page:'usuarios'}},addEventListener(){}},location:{search:''},URLSearchParams,
  localStorage:{getItem(){return null;}},usuarioAtual:()=>({id:1,papel:'ADMIN'})});
 vm.runInContext(read('frontend/js/modulos.js'),contexto);
 assert.ok(!vm.runInContext('botoesAcao({id:1})',contexto).includes('data-resetar-mfa'));
 assert.ok(vm.runInContext('botoesAcao({id:2})',contexto).includes('data-resetar-mfa="2"'));
});
