import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const addressparser = require('nodemailer/lib/addressparser');
const enderecos = lista => lista.flatMap(item => item.group ? enderecos(item.group) : [item.address]);

test('Nodemailer preserva destinatário quando comentário aninhado contém outro endereço', () => {
  assert.deepEqual(enderecos(addressparser('Victim (x(y) <evil@example.invalid>) <v@victim.invalid>')), ['v@victim.invalid']);
});

test('Nodemailer não transforma ponto e vírgula no comentário de grupo em destinatário', () => {
  assert.deepEqual(enderecos(addressparser('G: (a; <evil@example.invalid>) <v@victim.invalid>;')), ['v@victim.invalid']);
});
