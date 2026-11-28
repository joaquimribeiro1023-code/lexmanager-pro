import test from 'node:test';
import assert from 'node:assert/strict';
import {calcularPrevisao,entradaCalculo} from '../src/services/calculoPrazos.js';
import {escapeLike} from '../src/utils/common.js';
import {cifrar,segredoNovo,contadorMfa,totp} from '../src/services/mfa.js';

// 2026-10-22 é quinta; 2026-10-23 sexta; 2026-10-26 segunda.
const base={inicio:'2026-10-22',quantidade:3,unidade:'UTEIS' as const,excluirRecessoCpc:false,diasSemExpediente:[] as string[],prorrogarNaoExpediente:true};

test('dias úteis contam somente segunda a sexta',()=>{
 const r=calcularPrevisao(base);
 // sex 23 (1), seg 26 (2), ter 27 (3)
 assert.equal(r.previsao,'2026-10-27');
 assert.equal(r.prorrogado,null);
});

test('feriado informado é pulado na contagem de dias úteis',()=>{
 const r=calcularPrevisao({...base,diasSemExpediente:['2026-10-27']});
 // sex 23 (1), seg 26 (2), qua 28 (3)
 assert.equal(r.previsao,'2026-10-28');
});

test('dias corridos que terminam em sábado são prorrogados ao próximo dia útil (CPC 224 §1º)',()=>{
 const r=calcularPrevisao({...base,unidade:'CORRIDOS',quantidade:1,inicio:'2026-10-23'});
 assert.equal(r.previsao,'2026-10-26');
 assert.deepEqual(r.prorrogado,{de:'2026-10-24',para:'2026-10-26'});
});

test('prorrogação pode ser desligada explicitamente',()=>{
 const r=calcularPrevisao({...base,unidade:'CORRIDOS',quantidade:1,inicio:'2026-10-23',prorrogarNaoExpediente:false});
 assert.equal(r.previsao,'2026-10-24');
 assert.equal(r.prorrogado,null);
});

test('recesso forense (20/12 a 20/01, CPC art. 220) suspende a contagem quando habilitado',()=>{
 // início 2026-12-18: 19/12 conta (1); de 20/12 a 20/01 não há expediente; 21/01/2027 conta (2)
 const r=calcularPrevisao({...base,unidade:'CORRIDOS',quantidade:2,inicio:'2026-12-18',excluirRecessoCpc:true});
 assert.equal(r.previsao,'2027-01-21');
});

test('prorrogação é ativada por padrão no esquema de entrada',()=>{
 const parsed=entradaCalculo.parse({inicio:'2026-10-23',quantidade:1,unidade:'CORRIDOS'});
 assert.equal(parsed.prorrogarNaoExpediente,true);
});

test('datas inexistentes são recusadas pelo esquema de entrada',()=>{
 assert.equal(entradaCalculo.safeParse({inicio:'2026-02-30',quantidade:1,unidade:'UTEIS'}).success,false);
});

test('escape de LIKE neutraliza curingas digitados pelo usuário',()=>{
 assert.equal(escapeLike('50%_x\\'),'50\\%\\_x\\\\');
 assert.equal(escapeLike('Silva'),'Silva');
});

test('contadorMfa aceita código atual, devolve o passo e rejeita código errado',()=>{
 process.env.MFA_ENCRYPTION_KEY='a'.repeat(64);
 const segredo=segredoNovo();
 const cifrado=cifrar(segredo);
 const agora=Date.now();
 const codigo=totp(segredo,agora);
 const contador=contadorMfa(cifrado,codigo);
 assert.notEqual(contador,null);
 assert.equal(contador,Math.floor(agora/30000));
 assert.equal(contadorMfa(cifrado,'12345'),null);
});
