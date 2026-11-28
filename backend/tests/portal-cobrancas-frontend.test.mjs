import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const root=new URL('../../frontend/js/',import.meta.url);
const read=name=>readFileSync(new URL(name,root),'utf8');

function ambiente(responder){
 const elements=new Map(),calls=[];
 const element=id=>{if(!elements.has(id))elements.set(id,{innerHTML:'',textContent:'',hidden:false,disabled:false,value:'',setAttribute(){},addEventListener(){}});return elements.get(id);};
 const context=vm.createContext({document:{getElementById:element,addEventListener(){}},console,location:{search:''},URLSearchParams,Number,Date,Intl,Set,
  api:async rota=>{calls.push(rota);return responder(rota,calls.length);}});
 vm.runInContext(read('ui.js'),context);vm.runInContext(read('portal-comum.js'),context);vm.runInContext(read('portal-cobrancas.js'),context);
 return {context,element,calls,run:code=>vm.runInContext(code,context)};
}
test('cobranças escapam descrição e resumo usa centavos somente dos itens carregados',()=>{
 const e=ambiente(()=>[]);
 const html=e.run(`portalCobranca({descricao:'<img src=x onerror=alert(1)>',valor:'12.34',vencimento:'2000-01-01',status:'PENDENTE'})`);
 assert.ok(html.includes('&lt;img'));assert.ok(!html.includes('<img'));assert.match(html,/Vencido/);
 const resumo=e.run(`resumoCobrancasPortal([{valor:'0.10',status:'PENDENTE',vencimento:'2000-01-01'},{valor:'0.20',status:'PENDENTE',vencimento:'2099-01-01'},{valor:'5.30',status:'PAGO',vencimento:'2000-01-01'}])`);
 assert.deepEqual(JSON.parse(JSON.stringify(resumo)),{pendente:30,vencido:10,pago:530});
});
test('paginação aplica filtro e preserva cobranças já carregadas quando a próxima página falha',async()=>{
 let fail=true;
 const first=Array.from({length:50},(_,i)=>({id:100-i,descricao:'Cobrança',valor:'1.00',vencimento:'2099-01-01',status:'PENDENTE'}));
 const e=ambiente((_rota,num)=>{if(num===1)return first;if(fail)throw Error('Sem conexão');return [{id:50,descricao:'Próxima',valor:'2.00',vencimento:'2099-01-01',status:'PENDENTE'}];});
 e.element('cobrancas-situacao').value='PENDENTE';
 await e.run('carregarCobrancasPortal()');assert.equal(e.calls[0],'/portal/cobrancas?situacao=PENDENTE');
 await e.run('carregarCobrancasPortal(true)');assert.equal(e.calls[1],'/portal/cobrancas?situacao=PENDENTE&antes=51');
 assert.equal(e.run('cobrancasPortal.length'),50);assert.equal(e.element('cobrancas-tentar').hidden,false);assert.equal(e.element('cobrancas-erro').textContent,'Sem conexão');
 fail=false;await e.run('carregarCobrancasPortal(falhaCobrancasMais)');assert.equal(e.run('cobrancasPortal.length'),51);assert.equal(e.element('cobrancas-mais').hidden,true);
});
test('filtro novo descarta resposta atrasada da consulta anterior',async()=>{
 let resolver;
 const e=ambiente((_rota,num)=>num===1?new Promise(resolve=>{resolver=resolve;}):[{id:2,descricao:'Paga',valor:'3.00',vencimento:'2099-01-01',status:'PAGO'}]);
 const anterior=e.run('carregarCobrancasPortal()');e.element('cobrancas-situacao').value='PAGO';await e.run('carregarCobrancasPortal()');
 resolver([{id:1,descricao:'Resposta antiga',valor:'1.00',vencimento:'2099-01-01',status:'PENDENTE'}]);await anterior;
 assert.equal(e.run('cobrancasPortal.length'),1);assert.equal(e.run('cobrancasPortal[0].id'),2);assert.equal(e.element('cobrancas-resumo').hidden,false);
});
