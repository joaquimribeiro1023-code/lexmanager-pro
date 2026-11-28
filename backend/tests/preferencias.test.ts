import test from 'node:test';
import assert from 'node:assert/strict';
import {favoritosSchema,lerGuardado,MAX_FAVORITOS} from '../src/routes/preferencias.js';

test('favoritos: aceita telas e grupos válidos e remove repetidos',()=>{
 assert.deepEqual(favoritosSchema.parse({favoritos:['horas','@agenda','horas','portal-admin']}).favoritos,['horas','@agenda','portal-admin']);
});
test('favoritos: recusa nomes inválidos, campos extras e mais que o limite',()=>{
 for(const corpo of [{favoritos:['<b>']},{favoritos:['Horas']},{favoritos:['a'.repeat(41)]},{favoritos:[],extra:1},{favoritos:'horas'},
  {favoritos:Array.from({length:MAX_FAVORITOS+1},(_,i)=>'t'+'abcdefghijklmnop'[i])}])
  assert.equal(favoritosSchema.safeParse(corpo).success,false,JSON.stringify(corpo));
});
test('favoritos: valor guardado corrompido ou alterado no banco não quebra o menu',()=>{
 assert.equal(lerGuardado(null),null);
 assert.deepEqual(lerGuardado('[]'),[]);
 assert.deepEqual(lerGuardado('nao-e-json'),[]);
 assert.deepEqual(lerGuardado('{"a":1}'),[]);
 assert.deepEqual(lerGuardado('["horas","<x>",5,"horas","@agenda"]'),['horas','@agenda']);
});
