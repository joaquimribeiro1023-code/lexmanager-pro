import test from 'node:test';
import assert from 'node:assert/strict';
import {
  avaliarAcessoCobranca, competenciaMensal, inteiroConfiguracao, normalizarFatura,
  snapshotMaisNovo, type PeriodoPago
} from '../src/services/cobrancaRegras.js';
import { rotaMercadoPagoValida } from '../src/services/mercadoPago.js';
import { agendarConciliacaoCobranca } from '../src/services/conciliacaoCobranca.js';
import { setTimeout as esperar } from 'node:timers/promises';

const dia = (v: string) => new Date(v + 'T12:00:00.000Z');
const ancora = dia('2026-01-01');
const raw = (id: string, debito: string, status = 'approved', alterado = '2026-11-02') => ({
  id, preapproval_id: 'recorrencia1', external_reference: 'escritorio1', currency_id: 'BRL',
  transaction_amount: '99.90', debit_date: dia(debito).toISOString(), last_modified: dia(alterado).toISOString(),
  status: 'processed', payment: { status }
});
const fatura = (id: string, debito: string, status = 'approved') => normalizarFatura(raw(id, debito, status), {
  preapprovalId: 'recorrencia1', referencia: 'escritorio1', ancora
})!;
function acesso(faturas: PeriodoPago[], hoje = '2026-11-20', estado = 'authorized') {
  return avaliarAcessoCobranca({ estado, valorContratado: 99.9, moeda: 'BRL', faturas, agora: dia(hoje) });
}

test('pagamento antigo não restaura acesso a mensalidade vencida', () => {
  const resultado = acesso([fatura('1', '2026-09-01')]);
  assert.equal(resultado.status, 'ATRASADA');
  assert.equal(resultado.fim.toISOString(), dia('2026-10-01').toISOString());
});
test('pagamento atual concede um período finito; repetir evento não adiciona outro mês', () => {
  const evento = fatura('2', '2026-11-01');
  const a = acesso([evento]), b = acesso([evento, evento]);
  assert.equal(a.status, 'ATIVA');
  assert.equal(a.fim.toISOString(), dia('2026-12-01').toISOString());
  assert.deepEqual(a, b);
});
test('rejeição de renovação tem carência fixa pela competência, sem rolar por reentrega', () => {
  const eventos = [fatura('1', '2026-10-01'), fatura('2', '2026-11-01', 'rejected')];
  const dentro = acesso(eventos, '2026-11-03'), fora = acesso(eventos, '2026-11-07');
  assert.equal(dentro.status, 'ATIVA');
  assert.equal(fora.status, 'ATRASADA');
  assert.equal(dentro.fim.toISOString(), dia('2026-11-06').toISOString());
  assert.equal(fora.fim.toISOString(), dentro.fim.toISOString());
});
test('reentrega de pagamento antigo não apaga inadimplência da renovação', () => {
  const antiga = fatura('1', '2026-10-01'), recusada = fatura('2', '2026-11-01', 'rejected');
  assert.equal(acesso([recusada, antiga, antiga]).status, 'ATRASADA');
  assert.equal(acesso([antiga, recusada]).fim.toISOString(), acesso([recusada, antiga]).fim.toISOString());
});
test('mensalidade atual aprovada prevalece sobre rejeição de competência antiga', () => {
  const resultado = acesso([fatura('1', '2026-10-01', 'rejected'), fatura('2', '2026-11-01')]);
  assert.equal(resultado.status, 'ATIVA');
  assert.equal(resultado.fim.toISOString(), dia('2026-12-01').toISOString());
});
test('estorno ou contestação da mensalidade atual deixa de comprovar período pago', () => {
  for (const status of ['refunded', 'charged_back', 'cancelled']) {
    assert.equal(acesso([fatura('1', '2026-10-01'), fatura('2', '2026-11-01', status)]).status, 'ATRASADA');
  }
});
test('aprovação de mês futuro não preenche lacuna atual sem pagamento', () => {
  const resultado = acesso([fatura('1', '2026-09-01'), fatura('2', '2026-12-01')]);
  assert.equal(resultado.status, 'ATRASADA');
});
test('períodos pagos antecipadamente estendem somente cobertura contínua', () => {
  const resultado = acesso([fatura('1', '2026-11-01'), fatura('2', '2026-12-01')]);
  assert.equal(resultado.status, 'ATIVA');
  assert.equal(resultado.fim.toISOString(), dia('2027-01-01').toISOString());
});
test('autorização sozinha não comprova pagamento; trial legítimo mantém sua validade', () => {
  assert.equal(acesso([]).status, 'ATRASADA');
  const resultado = avaliarAcessoCobranca({ estado: 'authorized', valorContratado: 99.9, moeda: 'BRL', faturas: [], agora: dia('2026-11-20'), trialFim: dia('2026-11-25') });
  assert.equal(resultado.status, 'TRIAL');
  assert.equal(resultado.fim.toISOString(), dia('2026-11-25').toISOString());
});
test('cancelamento e pausa bloqueiam alterações mesmo com mensalidade paga', () => {
  assert.equal(acesso([fatura('1', '2026-11-01')], '2026-11-20', 'cancelled').status, 'CANCELADA');
  assert.equal(acesso([fatura('1', '2026-11-01')], '2026-11-20', 'paused').status, 'SUSPENSA');
});
test('valor ou moeda divergentes não liberam assinatura', () => {
  const p = fatura('1', '2026-11-01');
  assert.equal(acesso([{ ...p, valor: 9.99 }]).status, 'ATRASADA');
  assert.equal(acesso([{ ...p, moeda: 'USD' }]).status, 'ATRASADA');
});
test('fatura precisa corresponder à referência e recorrência do escritório', () => {
  assert.equal(normalizarFatura(raw('1', '2026-11-01'), { preapprovalId: 'outra', referencia: 'escritorio1', ancora }), null);
  assert.equal(normalizarFatura(raw('1', '2026-11-01'), { preapprovalId: 'recorrencia1', referencia: 'outro', ancora }), null);
});
test('status da fatura/summarized não substitui aprovação do pagamento', () => {
  const r: any = raw('1', '2026-11-01');
  delete r.payment; r.status = 'approved'; r.summarized = 'approved';
  const p = normalizarFatura(r, { preapprovalId: 'recorrencia1', referencia: 'escritorio1', ancora })!;
  assert.notEqual(p.estado, 'approved');
  assert.equal(acesso([p]).status, 'ATRASADA');
});
test('vencimento no dia 31 usa fim de fevereiro e recupera dia original em março', () => {
  const resultado = competenciaMensal(dia('2026-03-05'), dia('2026-01-31'))!;
  assert.equal(resultado.inicio.toISOString(), dia('2026-02-28').toISOString());
  assert.equal(resultado.fim.toISOString(), dia('2026-03-31').toISOString());
});
test('retentativa depois do fim do mês permanece na competência ancorada', () => {
  const a = competenciaMensal(dia('2026-02-28'), dia('2026-01-31'))!;
  const b = competenciaMensal(dia('2026-03-10'), dia('2026-01-31'))!;
  assert.deepEqual(a, b);
});
test('versão antiga da recorrência não sobrepõe cancelamento mais novo', () => {
  assert.equal(snapshotMaisNovo(dia('2026-11-20'), dia('2026-11-01'), 2, 3), false);
  assert.equal(snapshotMaisNovo(dia('2026-11-01'), dia('2026-11-20'), 4, 3), true);
  assert.equal(snapshotMaisNovo(dia('2026-11-01'), dia('2026-11-20')), false);
});
test('período sem timestamp válido não é aproveitado', () => {
  assert.equal(normalizarFatura({ ...raw('1', '2026-11-01'), last_modified: 'ontem' }, { preapprovalId: 'recorrencia1', referencia: 'escritorio1', ancora }), null);
});
test('rotas do provedor permitem paginação e impedem hosts/parâmetros arbitrários', () => {
  assert.equal(rotaMercadoPagoValida('/authorized_payments/search?preapproval_id=abc&offset=20&limit=20'), true);
  assert.equal(rotaMercadoPagoValida('/preapproval/search?payer_email=teste%40example.com&offset=0&limit=20'), true);
  for (const path of ['https://evil.invalid/preapproval', '//evil.invalid/preapproval', '/preapproval/../../users', '/authorized_payments/search?preapproval_id=abc&url=https://evil.invalid', '/preapproval/search?payer_email=a&limit=20&limit=100', '/preapproval/search?payer_email=a&offset=-1']) {
    assert.equal(rotaMercadoPagoValida(path), false, path);
  }
});
test('configuração do job recusa intervalo fora do limite e valores fracionários', () => {
  assert.equal(inteiroConfiguracao(undefined, 30, 5, 1440, 'INTERVALO'), 30);
  assert.equal(inteiroConfiguracao('5', 30, 5, 1440, 'INTERVALO'), 5);
  for (const valor of ['0', '-1', '4', '1441', '5.5', 'abc']) assert.throws(() => inteiroConfiguracao(valor, 30, 5, 1440, 'INTERVALO'));
});
test('encerramento do job aguarda ciclo ativo e impede novos ciclos sobrepostos', async () => {
  let concluir!: () => void, execucoes = 0, encerrado = false;
  const trabalho = new Promise<void>(resolve => { concluir = resolve; });
  const parar = agendarConciliacaoCobranca(async () => { execucoes++; await trabalho; }, 5, 1);
  try {
    await esperar(25);
    assert.equal(execucoes, 1);
    const encerramento = parar().then(() => { encerrado = true; });
    await Promise.resolve();
    assert.equal(encerrado, false, 'o pool não pode ser fechado enquanto há conciliação');
    concluir();
    await encerramento;
    assert.equal(encerrado, true);
    await esperar(15);
    assert.equal(execucoes, 1);
  } finally { concluir(); await parar(); }
});
