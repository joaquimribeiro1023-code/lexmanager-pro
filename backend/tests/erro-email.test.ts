import test from 'node:test';
import assert from 'node:assert/strict';
import {diagnosticarErroEmail} from '../src/services/erroEmail.js';

test('diagnóstico de autenticação identifica motivo sem expor credenciais, destinatário ou token',()=>{
  const segredo='SEGREDO_SINTETICO',token='TOKEN_SINTETICO';
  const erro={code:'EAUTH',responseCode:535,command:`AUTH PLAIN ${segredo}`,message:`senha ${segredo}`,response:`${token} pessoa@example.invalid`};
  const d=diagnosticarErroEmail(erro);
  assert.match(d.mensagem,/recusou a autenticação/);
  assert.deepEqual(d.registro,{codigo:'EAUTH',resposta:535,etapa:'AUTH'});
  assert.ok(!JSON.stringify(d).includes(segredo));assert.ok(!JSON.stringify(d).includes(token));assert.ok(!JSON.stringify(d).includes('pessoa@example.invalid'));
});
test('falhas SMTP de rede, envelope e conteúdo têm mensagens próprias e dados limitados',()=>{
  assert.match(diagnosticarErroEmail({code:'EDNS'}).mensagem,/localizar/);
  assert.match(diagnosticarErroEmail({code:'ETIMEDOUT'}).mensagem,/demorou/);
  assert.match(diagnosticarErroEmail({code:'EENVELOPE',responseCode:550,command:'RCPT TO:<pessoa@example.invalid>'}).mensagem,/destinatário/);
  assert.deepEqual(diagnosticarErroEmail({code:'EMESSAGE',responseCode:554,command:'DATA'}).registro,{codigo:'EMESSAGE',resposta:554,etapa:'DATA'});
  const desconhecido=diagnosticarErroEmail({code:'senha=segredo',responseCode:'535',command:'senha-secreta',message:'token-secreto'});
  assert.deepEqual(desconhecido.registro,{codigo:'EMAIL_ENVIO_FALHOU'});
});
