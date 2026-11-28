import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join,dirname} from 'node:path';
const frontend=join(dirname(fileURLToPath(import.meta.url)),'../../frontend/js');
const apiCode=readFileSync(join(frontend,'api.js'),'utf8');
const uiCode=readFileSync(join(frontend,'ui.js'),'utf8');
const portalCode=readFileSync(join(frontend,'portal-comum.js'),'utf8');
function environment(papel,pagina){
 const changes=[];
 const cache=new Map();
 const sandbox={
  window:{LEX_API_BASE:'/api/v1'},
  location:{pathname:`/${pagina}`,replace:(x)=>changes.push(x),href:null},
  sessionStorage:{removeItem:k=>cache.delete(k),setItem:(k,v)=>cache.set(k,v),getItem:k=>cache.get(k)||null},
  fetch:async()=>({ok:true,status:200,json:async()=>({id:7,nome:'Conta Teste',papel,escritorioId:1,email:'teste@example.com'})}),
  console,URL,Number,Date,Intl,Set,setTimeout
 };
 const context=vm.createContext(sandbox);
 vm.runInContext(apiCode,context);
 return {context,changes};
}
for(const pagina of ['portal.html','portal-processo.html','portal-compromissos.html','portal-documentos.html','portal-cobrancas.html']){
 test(`CLIENTE consegue acessar ${pagina}`,async()=>{
  const e=environment('CLIENTE',pagina);
  assert.equal(await vm.runInContext('protegerPagina()',e.context),true);
  assert.deepEqual(e.changes,[]);
 });
 test(`ADMIN não acessa ${pagina}`,async()=>{
  const e=environment('ADMIN',pagina);
  assert.equal(await vm.runInContext('protegerPagina()',e.context),false);
  assert.deepEqual(e.changes,['dashboard.html']);
 });
}
test('CLIENTE não acessa o painel administrativo',async()=>{
 const e=environment('CLIENTE','clientes.html');
 assert.equal(await vm.runInContext('protegerPagina()',e.context),false);
 assert.deepEqual(e.changes,['portal.html']);
});
test('URLs de processos não aceitam IDs inválidos e escapam dados textuais',()=>{
 const e=environment('CLIENTE','portal.html');
 vm.runInContext(uiCode,e.context);
 vm.runInContext(portalCode,e.context);
 assert.equal(vm.runInContext('portalProcessoLink(12)',e.context),'portal-processo.html?id=12');
 assert.equal(vm.runInContext('portalProcessoLink(-1)',e.context),'portal.html');
 const html=vm.runInContext("portalDocumento({id:9, nome_original:'<img src=x onerror=alert(1)>',processo_numero:'A&B',processo_id:12})",e.context);
 assert.ok(html.includes('&lt;img'));
 assert.ok(!html.includes('<img'));
 assert.ok(html.includes('portal-processo.html?id=12'));
});
