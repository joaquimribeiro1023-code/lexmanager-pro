import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {entradaCalculo,calcularPrevisao} from '../dist/services/calculoPrazos.js';
import {numeroCNJ,respostaDatajud} from '../dist/routes/tribunais.js';
import {verificarAssinaturaWebhook} from '../dist/services/mercadoPago.js';

test('prazos: não conta data inicial e fim de semana',()=>{
 const x=entradaCalculo.parse({inicio:'2026-10-23',quantidade:1,unidade:'UTEIS',excluirRecessoCpc:false,diasSemExpediente:[]});
 assert.equal(calcularPrevisao(x).previsao,'2026-10-26');
});
test('prazos: recusa datas inexistentes e quantidade inválida',()=>{
 assert.throws(()=>entradaCalculo.parse({inicio:'2026-02-30',quantidade:1,unidade:'UTEIS'}));
 assert.throws(()=>entradaCalculo.parse({inicio:'2026-10-20',quantidade:0,unidade:'UTEIS'}));
});
test('prazos: respeita dia sem expediente informado',()=>{
 const x=entradaCalculo.parse({inicio:'2026-10-23',quantidade:1,unidade:'UTEIS',diasSemExpediente:['2026-10-26']});
 assert.equal(calcularPrevisao(x).previsao,'2026-10-27');
});
test('prazos: recesso CPC configurável, não presumido',()=>{
 const x=entradaCalculo.parse({inicio:'2026-12-18',quantidade:1,unidade:'UTEIS',excluirRecessoCpc:true});
 assert.equal(calcularPrevisao(x).previsao,'2027-01-21');
});
test('DataJud: só aceita CNJ e resultado com número igual',()=>{
 assert.equal(numeroCNJ('0000832-35.2018.4.01.3202'),'00008323520184013202');
 assert.equal(numeroCNJ('abc'),null);
 const p={hits:{hits:[{_source:{numeroProcesso:'99999999999999999999',movimentos:[]}},{_source:{numeroProcesso:'00008323520184013202',tribunal:'TRF1',movimentos:[{nome:'Conclusão',dataHora:'2026-10-20'}]}}]}};
 assert.equal(respostaDatajud(p,'00008323520184013202').tribunal,'TRF1');
 assert.equal(respostaDatajud(p,'00008323520184013203'),null);
});
test('Webhooks: recusa falsificação, prazo expirado e aceita HMAC',()=>{
 const segredo='chave_de_teste', id='321',requestId='req1',ts='1793030400';
 const agora=Number(ts)*1000;
 const esperado=createHmac('sha256',segredo).update(`id:${id};request-id:${requestId};ts:${ts};`).digest('hex');
 assert.equal(verificarAssinaturaWebhook(`ts=${ts},v1=${esperado}`,requestId,id,segredo,agora),true);
 assert.equal(verificarAssinaturaWebhook(`ts=${ts},v1=${esperado}`,requestId,'322',segredo,agora),false);
 assert.equal(verificarAssinaturaWebhook(`ts=${ts},v1=${esperado}`,requestId,id,segredo,agora+600000),false);
});
