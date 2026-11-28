import test from 'node:test';
import assert from 'node:assert/strict';
import {documentoValido,normalizarDocumento,senhaSegura,data,dataDia} from '../src/utils/common.js';

test('valida CPF com dígitos verificadores e rejeita números repetidos',()=>{
 assert.equal(documentoValido('PF','529.982.247-25'),true);
 assert.equal(documentoValido('PF','529.982.247-24'),false);
 assert.equal(documentoValido('PF','111.111.111-11'),false);
 assert.equal(documentoValido('PF','A529.982.247-25'),false);
});

test('valida CNPJ numérico legado',()=>{
 assert.equal(documentoValido('PJ','11.222.333/0001-81'),true);
 assert.equal(documentoValido('PJ','11.222.333/0001-80'),false);
});

test('valida CNPJ alfanumérico conforme o exemplo técnico oficial',()=>{
 assert.equal(normalizarDocumento('PJ','12.ABC.345/01DE-35'),'12ABC34501DE35');
 assert.equal(documentoValido('PJ','12.ABC.345/01DE-35'),true);
 assert.equal(documentoValido('PJ','12.ABC.345/01DE-36'),false);
});

test('limita senha nova ao espaço útil do bcrypt em bytes UTF-8',()=>{
 assert.equal(senhaSegura.safeParse('senha-forte-123').success,true);
 assert.equal(senhaSegura.safeParse('curta').success,false);
 assert.equal(senhaSegura.safeParse('😀'.repeat(19)).success,false);
});

test('rejeita datas de calendário impossíveis antes de gravar no MySQL',()=>{
 assert.equal(data.safeParse('2024-02-29 12:30').success,true);
 assert.equal(data.safeParse('2026-02-30 12:30').success,false);
 assert.equal(dataDia.safeParse('2024-02-29').success,true);
 assert.equal(dataDia.safeParse('2026-02-29').success,false);
});
