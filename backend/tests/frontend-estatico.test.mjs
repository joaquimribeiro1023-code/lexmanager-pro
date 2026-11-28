import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {once} from 'node:events';
import {gunzipSync,inflateSync,brotliDecompressSync} from 'node:zlib';
import {frontendEstatico} from '../dist/config/frontendEstatico.js';

test('frontend público comprime texto e preserva cache, negociação e isolamento',async t=>{
 const temporario=await fs.mkdtemp(path.join(os.tmpdir(),'lexmanager-static-'));
 const publico=path.join(temporario,'publico');await fs.mkdir(publico);
 const css=await fs.readFile(new URL('../../frontend/css/style.css',import.meta.url));
 const fonte=await fs.readFile(new URL('../../frontend/fonts/dmsans-latin-400.woff2',import.meta.url));
 await Promise.all([
  fs.writeFile(path.join(publico,'style.css'),css),
  fs.writeFile(path.join(publico,'familia.woff2'),fonte),
  fs.writeFile(path.join(publico,'pequeno.css'),'body{color:#123}'),
  fs.writeFile(path.join(publico,'login.html'),'<html><body>LexManager</body></html>'),
  fs.writeFile(path.join(publico,'app.js'),'console.log("LexManager");\n'.repeat(100)),
  fs.writeFile(path.join(publico,'.interno'),'fixture de arquivo oculto'),
  fs.writeFile(path.join(temporario,'fora.txt'),'FIXTURE_FORA_DA_PASTA_PUBLICA')
 ]);
 const app=express();
 const privado='Dados autenticados de fixture.\n'.repeat(200);
 // A montagem reproduz a ordem do servidor: API e documentos dinâmicos são
 // respondidos antes do middleware reservado aos arquivos públicos.
 app.get('/api/v1/privado',(_req,res)=>res.set('Cache-Control','no-store').json({dados:privado}));
 app.get('/termos.html',(_req,res)=>res.set('Cache-Control','no-store').type('html').send(privado));
 app.get('/documentos/privado',(_req,res)=>res.set('Cache-Control','no-store').type('text/plain').send(privado));
 app.use(frontendEstatico(publico));
 app.use((_req,res)=>res.status(404).end());
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');
 const endereco=server.address();assert.ok(endereco&&typeof endereco!=='string');
 const raw=(rota,{headers={},method='GET'}={})=>new Promise((resolve,reject)=>{
  const request=http.request({hostname:'127.0.0.1',port:endereco.port,path:rota,method,headers,agent:false},res=>{
   const partes=[];res.on('data',parte=>partes.push(parte));res.once('error',reject);
   res.once('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(partes)}));
  });
  request.once('error',reject);request.end();
 });
 try{
  await t.test('gzip reduz bytes de CSS e mantém o conteúdo original',async()=>{
   const original=await raw('/style.css',{headers:{'Accept-Encoding':'identity'}});
   const compactado=await raw('/style.css',{headers:{'Accept-Encoding':'gzip'}});
   assert.equal(original.status,200);assert.equal(compactado.status,200);
   assert.equal(original.headers['content-encoding'],undefined);assert.deepEqual(original.body,css);
   assert.equal(compactado.headers['content-encoding'],'gzip');assert.deepEqual(gunzipSync(compactado.body),css);
   assert.ok(compactado.body.length<original.body.length/2,'A transferência de CSS deve cair pelo menos pela metade.');
   assert.match(compactado.headers.vary||'',/\bAccept-Encoding\b/i);
   assert.equal(compactado.headers.etag,original.headers.etag);
   t.diagnostic(`style.css: ${original.body.length} bytes → ${compactado.body.length} bytes com gzip.`);
  });
  await t.test('Brotli e deflate são negociados sem alterar os bytes descompactados',async()=>{
   for(const [encoding,descompactar] of [['br',brotliDecompressSync],['deflate',inflateSync]]){
    const resposta=await raw('/style.css',{headers:{'Accept-Encoding':encoding}});
    assert.equal(resposta.headers['content-encoding'],encoding);assert.deepEqual(descompactar(resposta.body),css);
    assert.ok(resposta.body.length<css.length);
   }
   const semNegociacao=await raw('/style.css');assert.equal(semNegociacao.headers['content-encoding'],undefined);assert.deepEqual(semNegociacao.body,css);
  });
  await t.test('HEAD e revalidação 304 preservam ETag e Vary sem enviar corpo',async()=>{
   const primeira=await raw('/style.css',{headers:{'Accept-Encoding':'gzip'}});
   const head=await raw('/style.css',{method:'HEAD',headers:{'Accept-Encoding':'gzip'}});
   assert.equal(head.status,200);assert.equal(head.body.length,0);assert.equal(head.headers.etag,primeira.headers.etag);
   assert.match(head.headers.vary||'',/\bAccept-Encoding\b/i);
   const revalidada=await raw('/style.css',{headers:{'Accept-Encoding':'gzip','If-None-Match':primeira.headers.etag}});
   assert.equal(revalidada.status,304);assert.equal(revalidada.body.length,0);assert.equal(revalidada.headers.etag,primeira.headers.etag);
   assert.match(revalidada.headers.vary||'',/\bAccept-Encoding\b/i);
  });
  await t.test('fontes WOFF2 usam cache de um dia e não são recomprimidas',async()=>{
   const resposta=await raw('/familia.woff2',{headers:{'Accept-Encoding':'br,gzip,deflate'}});
   assert.equal(resposta.status,200);assert.deepEqual(resposta.body,fonte);assert.equal(resposta.headers['content-encoding'],undefined);
   assert.equal(resposta.headers['cache-control'],'public, max-age=86400');assert.doesNotMatch(resposta.headers['cache-control'],/immutable/i);
   const revalidada=await raw('/familia.woff2',{headers:{'If-None-Match':resposta.headers.etag}});assert.equal(revalidada.status,304);assert.equal(revalidada.body.length,0);
  });
  await t.test('HTML, CSS e JavaScript continuam revalidando e textos pequenos não são comprimidos',async()=>{
   for(const rota of ['/login.html','/style.css','/app.js']){
    const resposta=await raw(rota,{headers:{'Accept-Encoding':'identity'}});
    assert.match(resposta.headers['cache-control']||'',/max-age=0(?:,|$)/);assert.doesNotMatch(resposta.headers['cache-control'],/immutable/i);
   }
   const pequeno=await raw('/pequeno.css',{headers:{'Accept-Encoding':'gzip'}});assert.equal(pequeno.headers['content-encoding'],undefined);assert.equal(pequeno.body.toString(),'body{color:#123}');
  });
  await t.test('API, documentos privados e termos dinâmicos não passam pela compressão estática',async()=>{
   for(const rota of ['/api/v1/privado','/documentos/privado','/termos.html']){
    const resposta=await raw(rota,{headers:{'Accept-Encoding':'gzip,br'}});
    assert.equal(resposta.status,200);assert.equal(resposta.headers['content-encoding'],undefined);assert.equal(resposta.headers['cache-control'],'no-store');
    assert.ok(resposta.body.toString().includes('Dados autenticados de fixture.'));
   }
  });
  await t.test('arquivos ocultos e traversal continuam indisponíveis',async()=>{
   for(const rota of ['/.interno','/../fora.txt','/%2e%2e/fora.txt','/%2e%2e%2ffora.txt','/..%5cfora.txt']){
    const resposta=await raw(rota,{headers:{'Accept-Encoding':'identity'}});
    assert.ok([400,403,404].includes(resposta.status));assert.ok(!resposta.body.toString().includes('FIXTURE_FORA_DA_PASTA_PUBLICA'));
   }
  });
 }finally{
  await new Promise((resolve,reject)=>server.close(erro=>erro?reject(erro):resolve()));
  const relativo=path.relative(os.tmpdir(),temporario);
  if(!relativo.startsWith('..')&&!path.isAbsolute(relativo)&&path.basename(temporario).startsWith('lexmanager-static-'))await fs.rm(temporario,{recursive:true,force:true});
 }
});
