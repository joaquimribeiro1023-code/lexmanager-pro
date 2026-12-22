import test from 'node:test';
import assert from 'node:assert/strict';
import {buscarPorOab,decodificarEntidades,htmlParaTexto,janelaBusca,linkSeguro,normalizarComunicacao} from '../src/services/djen.js';

test('DJEN: HTML da intimação vira texto puro, com acentos e sem marcação',()=>{
 const html='<html><head><style>p{}</style></head><body><section><b>EXECU&Ccedil;&Atilde;O N&ordm; 0000682-89.2015.8.26.0240</b></section><p>Intime-se no prazo de <strong>5&nbsp;(cinco) dias</strong>.</p><table><tr><td>ADVOGADO(A)</td><td>: FULANO (OAB SP1)</td></tr></table><script>alert(1)</script></body></html>';
 const t=htmlParaTexto(html);
 assert.match(t,/EXECUÇÃO Nº 0000682-89\.2015\.8\.26\.0240/);
 assert.match(t,/Intime-se no prazo de 5 \(cinco\) dias\./);
 assert.ok(!/[<>]/.test(t),'nenhuma tag sobra');
 assert.ok(!t.includes('alert'),'script é descartado');
 assert.equal(decodificarEntidades('&eacute;&Eacute;&#231;&#xE3;&amp;&desconhecida;'),'éÉçã&&desconhecida;');
 assert.equal(decodificarEntidades('&#0;&#xD800;'),'','códigos inválidos somem');
});

test('DJEN: link do tribunal só é aceito em https e domínio .jus.br',()=>{
 assert.equal(linkSeguro('https://eproc1g.tjsp.jus.br/eproc/x?y=1'),'https://eproc1g.tjsp.jus.br/eproc/x?y=1');
 for(const ruim of ['http://eproc1g.tjsp.jus.br/x','javascript:alert(1)','https://jus.br.exemplo.com/x','https://exemplo.com/jus.br','',null])
  assert.equal(linkSeguro(ruim),null,String(ruim));
});

test('DJEN: primeira busca cobre 30 dias; as seguintes repetem 2 dias para não perder publicação',()=>{
 const hoje=new Date('2026-12-02T15:00:00Z');
 assert.deepEqual(janelaBusca(null,hoje),{de:'2026-11-02',ate:'2026-12-02'});
 assert.deepEqual(janelaBusca('2026-12-01',hoje),{de:'2026-11-29',ate:'2026-12-02'});
 assert.deepEqual(janelaBusca(new Date('2026-11-30T03:00:00Z'),hoje),{de:'2026-11-28',ate:'2026-12-02'});
});

test('DJEN: comunicação normalizada guarda número só com dígitos, partes, advogados e link seguro',()=>{
 const p=normalizarComunicacao({id:800483556,data_disponibilizacao:'2026-12-01',siglaTribunal:'TJSP',tipoComunicacao:'Intimação',nomeOrgao:'Vara Única',
  numero_processo:'00006828920158260240',numeroprocessocommascara:'0000682-89.2015.8.26.0240',texto:'<p>Teste</p>',link:'javascript:alert(1)',
  destinatarios:[{nome:'BANCO X',polo:'A'},{nome:'FULANO',polo:'P'}],destinatarioadvogados:[{advogado:{nome:'ADV',numero_oab:'264825',uf_oab:'SP'}}]});
 assert.equal(p.djen_id,800483556);assert.equal(p.numero_processo,'00006828920158260240');
 assert.equal(p.partes,'BANCO X (ativo); FULANO (passivo)');assert.equal(p.advogados,'ADV (OAB 264825/SP)');
 assert.equal(p.texto,'Teste');assert.equal(p.link,null);
});

test('DJEN: busca percorre as páginas até a última e manda OAB, UF e datas',async()=>{
 const urls:string[]=[];
 const pagina=(n:number,qtd:number)=>Array.from({length:qtd},(_,i)=>({id:n*1000+i,data_disponibilizacao:'2026-12-01'}));
 const buscar=async(url:string)=>{urls.push(url);const pg=Number(new URL(url).searchParams.get('pagina'));return {ok:true,status:200,json:async()=>({items:pg===1?pagina(1,100):pagina(2,7)})};};
 const r=await buscarPorOab({numeroOab:'123',ufOab:'SP',de:'2026-11-01',ate:'2026-12-01'},{buscar,pausa:0});
 assert.equal(r.itens.length,107);assert.equal(r.completo,true);assert.equal(urls.length,2);
 const q=new URL(urls[0]).searchParams;
 assert.equal(q.get('numeroOab'),'123');assert.equal(q.get('ufOab'),'SP');assert.equal(q.get('dataDisponibilizacaoInicio'),'2026-11-01');assert.equal(q.get('dataDisponibilizacaoFim'),'2026-12-01');
});

test('DJEN: itens malformados são descartados; limite de consultas e erro do servidor viram mensagem clara',async()=>{
 const r=await buscarPorOab({numeroOab:'1',ufOab:'SP',de:'2026-11-01',ate:'2026-12-01'},{buscar:async()=>({ok:true,status:200,json:async()=>({items:[{id:'x'},{id:5},{id:6,data_disponibilizacao:'2026-12-01'}]})}),pausa:0});
 assert.deepEqual(r.itens.map(i=>i.id),[6]);
 await assert.rejects(buscarPorOab({numeroOab:'1',ufOab:'SP',de:'a',ate:'b'},{buscar:async()=>({ok:false,status:429,json:async()=>({})}),pausa:0}),/limitou as consultas/);
 await assert.rejects(buscarPorOab({numeroOab:'1',ufOab:'SP',de:'a',ate:'b'},{buscar:async()=>({ok:false,status:500,json:async()=>({})}),pausa:0}),/erro 500/);
 await assert.rejects(buscarPorOab({numeroOab:'1',ufOab:'SP',de:'a',ate:'b'},{buscar:async()=>{throw Error('rede');},pausa:0}),/Não foi possível acessar o DJEN/);
});


test('DJEN: resumes at a saved page and checkpoints each full page',async()=>{
 const paginas:string[]=[],salvas:Array<{pagina:number;temProxima:boolean;quantidade:number}>=[];
 const criar=(base:number,total:number)=>Array.from({length:total},(_,i)=>({id:base+i,data_disponibilizacao:'2026-12-03'}));
 const r=await buscarPorOab({numeroOab:'123',ufOab:'SP',de:'2026-11-01',ate:'2026-12-03'},{paginaInicial:21,maxPaginas:2,pausa:0,
  buscar:async url=>{const pagina=new URL(url).searchParams.get('pagina')!;paginas.push(pagina);return {ok:true,status:200,json:async()=>({items:pagina==='21'?criar(21000,100):criar(22000,1)})};},
  aoReceberPagina:async(itens,pagina,temProxima)=>{salvas.push({pagina,temProxima,quantidade:itens.length});return itens.length;}
 });
 assert.deepEqual(paginas,['21','22']);assert.deepEqual(salvas,[{pagina:21,temProxima:true,quantidade:100},{pagina:22,temProxima:false,quantidade:1}]);
 assert.equal(r.completo,true);assert.equal(r.proximaPagina,22);assert.equal(r.novas,101);assert.equal(r.itens.length,0);
});

test('DJEN: returns the next cursor when the per-run page cap is reached',async()=>{
 const paginas:string[]=[];
 const r=await buscarPorOab({numeroOab:'1',ufOab:'SP',de:'2026-12-01',ate:'2026-12-03'},{paginaInicial:20,maxPaginas:1,pausa:0,
  buscar:async url=>{paginas.push(new URL(url).searchParams.get('pagina')!);return {ok:true,status:200,json:async()=>({items:Array.from({length:100},(_,i)=>({id:30000+i,data_disponibilizacao:'2026-12-03'}))})};}
 });
 assert.deepEqual(paginas,['20']);assert.equal(r.completo,false);assert.equal(r.proximaPagina,21);assert.equal(r.itens.length,100);
});
