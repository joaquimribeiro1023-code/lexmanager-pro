import test from 'node:test';
import assert from 'node:assert/strict';
import {segredoNovo,cifrar,totp,validarMfa} from '../src/services/mfa.js';
process.env.MFA_ENCRYPTION_KEY='a'.repeat(64);
test('TOTP RFC 6238: segredo SHA1 20 bytes, 59 segundos, 6 digitos',()=>{
 assert.equal(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',59000),'287082');
});
test('Segredo criptografado nao armazena a chave em texto puro',()=>{
 const segredo=segredoNovo(),enc=cifrar(segredo);
 assert.ok(!enc.includes(segredo));assert.equal(enc.split(':').length,3);
 assert.equal(validarMfa(enc,totp(segredo)),true);
 assert.equal(validarMfa(enc,'abc123'),false);
});
