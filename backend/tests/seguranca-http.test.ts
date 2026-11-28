import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {segurancaHttp} from '../src/config/segurancaHttp.js';

for(const ambiente of ['development','test','production',undefined])test(`cabeçalhos de segurança no ambiente ${ambiente||'não informado'}`,async()=>{
 const app=express();app.use(segurancaHttp({NODE_ENV:ambiente}));
 app.get('/',(_req,res)=>res.send('LexManager'));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');
 try{
  const address=server.address();if(!address||typeof address==='string')throw Error('Porta de teste inválida.');
  const response=await fetch(`http://127.0.0.1:${address.port}/`);
  assert.equal(response.status,200);
  const csp=response.headers.get('content-security-policy')||'';
  for(const regra of ["script-src 'self'","connect-src 'self'","frame-ancestors 'none'","object-src 'none'"])assert.ok(csp.includes(regra));
  assert.equal(response.headers.get('x-content-type-options'),'nosniff');
  assert.equal(response.headers.get('x-powered-by'),null);
  if(ambiente==='development'||ambiente==='test'){
   assert.ok(!csp.includes('upgrade-insecure-requests'));
   assert.equal(response.headers.get('strict-transport-security'),null);
  }else{
   assert.ok(csp.includes('upgrade-insecure-requests'));
   assert.match(response.headers.get('strict-transport-security')||'',/max-age=31536000/);
  }
 }finally{await new Promise<void>((resolve,reject)=>server.close(erro=>erro?reject(erro):resolve()));}
});
