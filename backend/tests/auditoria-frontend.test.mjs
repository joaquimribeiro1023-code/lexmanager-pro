import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';
const fonte=readFileSync(new URL('../../frontend/js/auditoria.js',import.meta.url),'utf8');
const esc=valor=>String(valor??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const turno=()=>new Promise(resolve=>setImmediate(resolve));

async function tela(responder,permitido=true){
 let iniciar;const elementos=new Map(),chamadas=[];
 const obter=id=>{if(!elementos.has(id))elementos.set(id,{innerHTML:'',textContent:'',value:'',hidden:false,disabled:false,eventos:{},attrs:{},
  addEventListener(nome,fn){this.eventos[nome]=fn;},setAttribute(nome,valor){this.attrs[nome]=valor;},setCustomValidity(texto){this.validacao=texto;},reportValidity(){this.reportou=true;},reset(){for(const campo of elementos.values())campo.value='';}});return elementos.get(id);};
 const contexto=vm.createContext({URLSearchParams,Set,console,esc,dataBR:d=>String(d),placeholder:(_icone,titulo,sub)=>`<p>${esc(titulo)} ${esc(sub)}</p>`,
  document:{getElementById:obter,addEventListener:(_evento,fn)=>{iniciar=fn;}},
  iniciarPagina:async(pagina,papeis)=>{assert.equal(pagina,'auditoria');assert.deepEqual(Array.from(papeis),['ADMIN']);return permitido;},
  api:async rota=>{chamadas.push(rota);return responder(rota,chamadas.length);}});
 vm.runInContext(fonte,contexto);await iniciar();
 const evento=async(id,nome='click')=>{obter(id).eventos[nome]({preventDefault(){}});await turno();};
 return {elementos,obter,chamadas,evento,contexto};
}
const registro=(id,extra={})=>({id,acao:'CRIAR',entidade:'clientes',entidade_id:id,criado_em:'2026-11-10 12:00:00',autor:'Pessoa de teste',...extra});

test('filtros de ação usam exatamente os códigos realmente gravados pela API',async()=>{
 const gravadas=new Set();
 const literais=expressao=>{
  if(!expressao)return;
  if(ts.isStringLiteralLike(expressao)&&/^[A-Z][A-Z_]+$/.test(expressao.text))gravadas.add(expressao.text);
  else if(ts.isConditionalExpression(expressao)){literais(expressao.whenTrue);literais(expressao.whenFalse);}
 };
 const percorrerPasta=pasta=>{
  for(const arquivo of readdirSync(pasta,{withFileTypes:true})){
   const caminho=join(pasta,arquivo.name);if(arquivo.isDirectory()){percorrerPasta(caminho);continue;}if(!arquivo.name.endsWith('.ts'))continue;
   const arvore=ts.createSourceFile(caminho,readFileSync(caminho,'utf8'),ts.ScriptTarget.Latest,true);
   const visitar=no=>{
    if(ts.isCallExpression(no)){
     if(ts.isIdentifier(no.expression)&&no.expression.text==='auditar')literais(no.arguments[1]);
     if(ts.isIdentifier(no.expression)&&no.expression.text==='gravarAuditado')literais(no.arguments[3]);
     const sql=no.arguments[0];
     if(ts.isPropertyAccessExpression(no.expression)&&no.expression.name.text==='execute'&&sql&&ts.isStringLiteralLike(sql)&&/INSERT INTO auditoria\b/.test(sql.text)){
      const params=no.arguments[1];if(params&&ts.isArrayLiteralExpression(params)&&/\bVALUES\s*\(/.test(sql.text))literais(params.elements[2]);
      for(const codigo of sql.text.matchAll(/\bSELECT\s+[^,]+,[^,]+,'([A-Z_]+)'/g))gravadas.add(codigo[1]);
     }
    }
    ts.forEachChild(no,visitar);
   };
   visitar(arvore);
  }
 };
 percorrerPasta(fileURLToPath(new URL('../src/',import.meta.url)));
 const pagina=await tela(()=>({itens:[],proximoCursor:null}));
 const oferecidas=new Set([...pagina.obter('audit-action').innerHTML.matchAll(/value="([A-Z_]+)"/g)].map(m=>m[1]));
 assert.ok(gravadas.size>30,'a fixture reconheceu os produtores reais de auditoria');
 assert.deepEqual([...oferecidas].sort(),[...gravadas].sort(),'todo filtro corresponde a uma ação persistida e toda ação tem filtro');
 assert.ok(oferecidas.has('ENVIAR'));assert.ok(!oferecidas.has('UPLOAD'));
 pagina.obter('audit-action').value='ENVIAR';await pagina.evento('audit-filters','submit');
 assert.equal(new URL(pagina.chamadas.at(-1),'http://fixture.invalid').searchParams.get('acao'),'ENVIAR');
});

test('auditoria bloqueada não consulta API nem preenche histórico',async()=>{
 const pagina=await tela(()=>{throw Error('Não deveria chamar');},false);assert.equal(pagina.chamadas.length,0);
});

test('auditoria escapa ação, área, referência, data e autor antes de renderizar',async()=>{
 const malicioso='<img src=x onerror=alert(1)>';
 const pagina=await tela(()=>({itens:[registro(1,{acao:malicioso,entidade:malicioso,entidade_id:malicioso,criado_em:malicioso,autor:malicioso})],proximoCursor:null}));
 const html=pagina.obter('audit-list').innerHTML;assert.ok(!html.includes('<img'));assert.equal((html.match(/&lt;img/g)||[]).length,6);assert.equal(pagina.obter('audit-list').attrs['aria-busy'],'false');
});

test('filtros e cursor são preservados ao carregar mais e reiniciados ao limpar',async()=>{
 const pagina=await tela(rota=>({itens:[registro(rota.includes('antes=50')?49:50)],proximoCursor:rota.includes('antes=50')?null:50}));
 pagina.obter('audit-action').value='CRIAR';pagina.obter('audit-entity').value='clientes';pagina.obter('audit-start').value='2026-11-01';pagina.obter('audit-end').value='2026-11-10';
 await pagina.evento('audit-filters','submit');await pagina.evento('audit-more');
 const url=new URL(pagina.chamadas.at(-1),'http://fixture.invalid');assert.equal(url.searchParams.get('antes'),'50');assert.equal(url.searchParams.get('acao'),'CRIAR');assert.equal(url.searchParams.get('entidade'),'clientes');assert.equal(url.searchParams.get('dataInicio'),'2026-11-01');assert.equal(url.searchParams.get('dataFim'),'2026-11-10');
 assert.match(pagina.obter('audit-count').textContent,/2 registro/);assert.equal(pagina.obter('audit-pagination').hidden,true);
 await pagina.evento('audit-clear');assert.equal(pagina.chamadas.at(-1),'/administracao/auditoria');assert.match(pagina.obter('audit-count').textContent,/1 registro/);
});

test('período invertido é apontado no campo sem nova consulta',async()=>{
 const pagina=await tela(()=>({itens:[],proximoCursor:null}));pagina.obter('audit-start').value='2026-11-10';pagina.obter('audit-end').value='2026-11-01';
 await pagina.evento('audit-filters','submit');assert.equal(pagina.chamadas.length,1);assert.equal(pagina.obter('audit-end').reportou,true);assert.match(pagina.obter('audit-end').validacao,/posterior/);
});

test('falha ao carregar mais preserva registros e repete o mesmo cursor ao tentar novamente',async()=>{
 const pagina=await tela((_rota,numero)=>{if(numero===2)throw Error('Serviço indisponível');return {itens:[registro(numero===1?50:49)],proximoCursor:numero===1?50:null};});
 await pagina.evento('audit-more');assert.equal(pagina.obter('audit-error').hidden,false);assert.ok(pagina.obter('audit-list').innerHTML.includes('Registro #50'));
 await pagina.evento('audit-retry');assert.equal(pagina.chamadas[1],pagina.chamadas[2]);assert.equal(pagina.obter('audit-error').hidden,true);assert.match(pagina.obter('audit-count').textContent,/2 registro/);
});

test('resposta antiga não substitui filtros aplicados durante consulta',async()=>{
 let resolver;const pagina=await tela((_rota,numero)=>numero===2?new Promise(resolve=>{resolver=resolve;}):({itens:[registro(numero)],proximoCursor:null}));
 await pagina.evento('audit-refresh');pagina.obter('audit-action').value='CRIAR';await pagina.evento('audit-filters','submit');
 resolver({itens:[registro(999)],proximoCursor:null});await turno();
 assert.ok(pagina.obter('audit-list').innerHTML.includes('Registro #3'));assert.ok(!pagina.obter('audit-list').innerHTML.includes('Registro #999'));
});
