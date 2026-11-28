import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm,link,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute} from 'node:path';
import {randomUUID} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import type {PoolConnection} from 'mysql2/promise';
import {prepararDocumento,prepararExportacao,gerarTar,cabecalhoTar,detalhesAuditaveis,entidadesExportacao} from '../src/services/exportacao.js';

async function temporario(t:TestContext){
  const base=tmpdir(),root=await mkdtemp(join(base,'lex-export-test-'));
  t.after(async()=>{const p=relative(base,root);if(!p.startsWith('..')&&!isAbsolute(p))await rm(root,{recursive:true,force:true});});
  return root;
}
test('documentos recusam traversal e hardlinks e identificam ausência',async t=>{
  const root=await temporario(t);await mkdir(join(root,'1'));
  const chave=randomUUID(),conteudo=Buffer.from('%PDF-1.4\narquivo de teste');
  await writeFile(join(root,'1',chave),conteudo);
  const doc={id:7,nome_original:'../../nome-do-cliente.pdf',arquivo_chave:chave,mime:'application/pdf',tamanho_bytes:conteudo.length};
  const ok=await prepararDocumento(root,1,doc);assert.equal(ok.manifesto.estado,'incluido');assert.equal(ok.arquivo?.nome,'documentos/7.pdf');
  assert.equal((await prepararDocumento(root,1,{...doc,arquivo_chave:'../segredo'})).manifesto.estado,'recusado');
  assert.equal((await prepararDocumento(root,1,{...doc,arquivo_chave:randomUUID()})).manifesto.estado,'ausente');
  assert.equal((await prepararDocumento(root,1,{...doc,tamanho_bytes:999})).manifesto.estado,'tamanho_divergente');
  await link(join(root,'1',chave),join(root,'outro-link'));
  assert.equal((await prepararDocumento(root,1,doc)).manifesto.estado,'recusado');
});
test('junction/symlink de escritório não permite exportar pasta externa',async t=>{
  const root=await temporario(t),outro=await temporario(t);const chave=randomUUID();
  await writeFile(join(outro,chave),'conteudo');
  try{await symlink(outro,join(root,'1'),process.platform==='win32'?'junction':'dir');}
  catch(error){if(['EPERM','EACCES'].includes((error as NodeJS.ErrnoException).code||'')){t.skip('Sistema não permite criar link no teste.');return;}throw error;}
  const result=await prepararDocumento(root,1,{id:1,nome_original:'teste',arquivo_chave:chave,tamanho_bytes:8,mime:'application/pdf'});
  assert.equal(result.manifesto.estado,'recusado');
});
test('snapshot JSON e tar gzip incluem apenas entidades e binários autorizados',async t=>{
  const root=await temporario(t);await mkdir(join(root,'3'));
  const chave=randomUUID(),bytes=Buffer.from('%PDF-1.4\ncorpo original');await writeFile(join(root,'3',chave),bytes);
  const calls:Array<{sql:string;params:unknown[]}>=[];let commit=false,released=false;
  const fake={query:async(sql:string,params:unknown[]=[])=>{
    calls.push({sql,params});
    if(sql.startsWith('SELECT id,nome,documento'))return [[{id:3,nome:'Escritório teste',documento:null,criado_em:'2026-10-30'}],[]];
    if(sql.includes('FROM documentos t'))return [[{id:9,processo_id:1,nome_original:'original.pdf',arquivo_chave:chave,mime:'application/pdf',tamanho_bytes:bytes.length}],[]];
    if(sql.includes('FROM auditoria t'))return [[{id:10,acao:'TESTE',detalhes:JSON.stringify({token:'NAO_EXPORTAR',dados:{senha:'NAO_EXPORTAR',texto:'permitido'}})}],[]];
    return [[],[]];
  },commit:async()=>{commit=true;},rollback:async()=>{},release:()=>{released=true;}} as unknown as PoolConnection;
  const prepared=await prepararExportacao(3,{raiz:root,comArquivos:true,conectar:async()=>fake});
  try{
    const json=JSON.parse(await readFile(prepared.json,'utf8'));assert.equal(json.escritorio.id,3);
    assert.equal(json.manifestoArquivos.documentos[0].arquivo,'documentos/9.pdf');assert.ok(!JSON.stringify(json).includes('NAO_EXPORTAR'));
    assert.ok(!JSON.stringify(json).includes('arquivo_chave'));assert.ok(commit&&released);
    for(const call of calls.filter(c=>c.sql.startsWith('SELECT')&&!c.sql.startsWith('SELECT id,nome,documento')))assert.equal(call.params[0],3);
    assert.ok(entidadesExportacao.some(e=>e.nome==='conferenciasPrazos'));assert.ok(entidadesExportacao.some(e=>e.nome==='diasSemExpediente'));
    const blocks:Buffer[]=[];for await(const block of gerarTar(prepared))blocks.push(block);
    const tar=gunzipSync(gzipSync(Buffer.concat(blocks))),entries=new Map<string,Buffer>();
    for(let offset=0;offset+512<=tar.length;){
      const head=tar.subarray(offset,offset+512);if(head.every(b=>b===0))break;
      const name=head.subarray(0,100).toString().replace(/\0.*$/s,'');
      const size=parseInt(head.subarray(124,136).toString().replace(/\0.*$/s,'').trim(),8);
      const expected=parseInt(head.subarray(148,156).toString().replace(/\0.*$/s,'').trim(),8);
      const checksum=head.reduce((sum,b,i)=>sum+(i>=148&&i<156?32:b),0);assert.equal(checksum,expected);
      assert.equal(head[156],48);entries.set(name,tar.subarray(offset+512,offset+512+size));offset+=512+Math.ceil(size/512)*512;
    }
    assert.deepEqual([...entries.keys()],['dados.json','documentos/9.pdf']);assert.deepEqual(entries.get('documentos/9.pdf'),bytes);
  }finally{await prepared.limpar();}
  assert.deepEqual(await readdir(join(root,'_temporarios')),[]);
});
test('exportação abortada limpa spool e não abre conexão',async t=>{
  const root=await temporario(t),controller=new AbortController();controller.abort();let connected=false;
  await assert.rejects(prepararExportacao(1,{raiz:root,signal:controller.signal,conectar:async()=>{connected=true;throw Error();}}));
  assert.equal(connected,false);assert.deepEqual(await readdir(join(root,'_temporarios')),[]);
});
test('tar recusa nomes fora da lista e auditoria remove credenciais recursivamente',()=>{
  for(const name of ['../segredo','documentos/../../env','dados.json/arquivo','/dados.json'])assert.throws(()=>cabecalhoTar(name,1,1));
  assert.throws(()=>cabecalhoTar('dados.json',-1,1));
  assert.deepEqual(detalhesAuditaveis({nome:'Teste',payload:{senha:'s'},dados:[{token:'s',codigo_hash:'s',ok:true}]}),{nome:'Teste',dados:[{ok:true}]});
});
