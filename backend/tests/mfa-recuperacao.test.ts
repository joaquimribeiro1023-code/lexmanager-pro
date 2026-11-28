import test from 'node:test';
import assert from 'node:assert/strict';
import {gerarCodigosRecuperacao,hashCodigoRecuperacao,normalizarCodigoRecuperacao} from '../src/services/mfa.js';
import {consumirCodigoRecuperacao,substituirCodigosRecuperacao} from '../src/services/recuperacaoMfa.js';
import type {PoolConnection} from 'mysql2/promise';

test('códigos de recuperação são aleatórios, legíveis e vinculados ao usuário pelo hash',()=>{
 const codigos=gerarCodigosRecuperacao();
 assert.equal(codigos.length,10);assert.equal(new Set(codigos).size,10);
 for(const codigo of codigos){
  assert.match(codigo,/^[A-F0-9]{4}(?:-[A-F0-9]{4}){4}$/);
  assert.match(hashCodigoRecuperacao(1,codigo)!,/^[a-f0-9]{64}$/);
  assert.notEqual(hashCodigoRecuperacao(1,codigo),hashCodigoRecuperacao(2,codigo));
  assert.equal(hashCodigoRecuperacao(1,codigo),hashCodigoRecuperacao(1,codigo.toLowerCase().replace(/-/g,' ')));
 }
 assert.equal(normalizarCodigoRecuperacao('<script>'),null);
 assert.equal(hashCodigoRecuperacao(0,codigos[0]),null);
 assert.throws(()=>gerarCodigosRecuperacao(0));
});

test('somente uma tentativa simultânea consome o código de recuperação',async()=>{
 const codigo=gerarCodigosRecuperacao(1)[0];let usado=false,consultas=0;
 const conexao={execute:async(sql:string,params:unknown[])=>{
  consultas++;assert.match(sql,/UPDATE .* usado_em=NOW\(\).*usado_em IS NULL/);
  assert.deepEqual(params,[7,hashCodigoRecuperacao(7,codigo)]);
  const afetados=usado?0:1;usado=true;
  return [{affectedRows:afetados},[]];
 }} as unknown as Pick<PoolConnection,'execute'>;
 const resultados=await Promise.all(Array.from({length:20},()=>consumirCodigoRecuperacao(conexao,7,codigo)));
 assert.equal(resultados.filter(Boolean).length,1);assert.equal(consultas,20);
 assert.equal(await consumirCodigoRecuperacao(conexao,7,'inválido'),false);
 assert.equal(consultas,20,'entrada inválida não chega ao banco');
});

test('renovação grava apenas hashes e valida o lote antes de invalidar códigos antigos',async()=>{
 const operacoes:{sql:string;params:unknown[]}[]=[];
 const conexao={execute:async(sql:string,params:unknown[])=>{operacoes.push({sql,params});return [{affectedRows:1},[]];}} as unknown as Pick<PoolConnection,'execute'>;
 const codigos=gerarCodigosRecuperacao();
 await substituirCodigosRecuperacao(conexao,3,codigos);
 assert.match(operacoes[0].sql,/DELETE FROM mfa_codigos_recuperacao/);
 assert.match(operacoes[1].sql,/INSERT INTO mfa_codigos_recuperacao/);
 const parametros=JSON.stringify(operacoes[1].params);
 for(const codigo of codigos){assert.ok(!parametros.includes(codigo));assert.ok(parametros.includes(hashCodigoRecuperacao(3,codigo)!));}
 await assert.rejects(()=>substituirCodigosRecuperacao(conexao,3,[codigos[0],codigos[0]]));
 assert.equal(operacoes.length,2,'lote inválido não apaga o lote anterior');
});
