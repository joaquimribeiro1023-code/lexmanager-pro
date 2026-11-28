import test from 'node:test';
import assert from 'node:assert/strict';
import {pascoa,feriadosDoAno,urnLexValida,linkLexml} from '../src/services/legislacao.js';
import {entradaCalculo,calcularPrevisao} from '../src/services/calculoPrazos.js';

const ymd=(d:Date)=>d.toISOString().slice(0,10);

test('Páscoa conferida com datas conhecidas',()=>{
 assert.equal(ymd(pascoa(2024)),'2024-03-31');
 assert.equal(ymd(pascoa(2025)),'2025-04-20');
 assert.equal(ymd(pascoa(2026)),'2026-04-05');
 assert.equal(ymd(pascoa(2027)),'2027-03-28');
});

test('feriados nacionais com fundamento e 20 de novembro só a partir de 2024',()=>{
 const f2026=feriadosDoAno(2026);
 const datas=f2026.map(f=>f.data);
 for(const d of ['2026-01-01','2026-04-21','2026-05-01','2026-09-07','2026-10-12','2026-11-02','2026-11-15','2026-11-20','2026-12-25'])assert.ok(datas.includes(d),d);
 assert.ok(f2026.every(f=>f.fundamento.length>5));
 assert.ok(!feriadosDoAno(2023).some(f=>f.data==='2023-11-20'));
 assert.deepEqual(datas,[...datas].sort(),'ordenado por data');
});

test('Sexta-feira da Paixão exige confirmação, salvo na Justiça Federal',()=>{
 const comum=feriadosDoAno(2026).find(f=>f.data==='2026-04-03');
 assert.equal(comum?.confirmar,true);
 const jf=feriadosDoAno(2026,true).find(f=>f.data==='2026-04-03');
 assert.equal(jf?.confirmar,false);
});

test('Justiça Federal: carnaval, recesso e uma linha por data',()=>{
 const jf=feriadosDoAno(2026,true),datas=jf.map(f=>f.data);
 assert.ok(datas.includes('2026-02-16')&&datas.includes('2026-02-17'),'carnaval');
 assert.ok(datas.includes('2026-12-20')&&datas.includes('2026-01-06'),'recesso');
 assert.ok(datas.includes('2026-08-11')&&datas.includes('2026-12-08'));
 assert.equal(new Set(datas).size,datas.length);
 assert.ok(!feriadosDoAno(2026).some(f=>f.data==='2026-02-16'),'carnaval não é feriado nacional');
});

test('URN LEX: aceita federal e estadual, recusa texto qualquer',()=>{
 assert.equal(urnLexValida('urn:lex:br:federal:lei:2015-03-16;13105'),true);
 assert.equal(urnLexValida('urn:lex:br;parana:estadual:lei:2010-01-01;12345'),true);
 assert.equal(urnLexValida('https://www.planalto.gov.br/x'),false);
 assert.equal(urnLexValida('urn:lex:br:federal lei <script>'),false);
 assert.equal(linkLexml('urn:lex:br:federal:lei:2015-03-16;13105'),'https://www.lexml.gov.br/urn/urn:lex:br:federal:lei:2015-03-16;13105');
});

test('feriados calculados alimentam o assistente de prazos',()=>{
 const dias=feriadosDoAno(2026).filter(f=>!f.confirmar).map(f=>f.data);
 // 19/11/2026 (quinta) + 1 dia útil: 20/11 é feriado e 21-22 fim de semana, vence 23/11.
 const x=entradaCalculo.parse({inicio:'2026-11-19',quantidade:1,unidade:'UTEIS',diasSemExpediente:dias});
 assert.equal(calcularPrevisao(x).previsao,'2026-11-23');
});
