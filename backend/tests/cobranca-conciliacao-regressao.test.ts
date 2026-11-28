import test from 'node:test';
import assert from 'node:assert/strict';
import type { Pool, PoolConnection } from 'mysql2/promise';
import { buscarPaginasCobranca } from '../src/services/paginacaoCobranca.js';
import { dataProvider, normalizarFatura } from '../src/services/cobrancaRegras.js';
import { criarServicoCobranca } from '../src/services/conciliacaoCobranca.js';

test('conciliação lê as páginas restantes quando o provedor entrega menos que o limite pedido', async () => {
  const consultados: number[] = [];
  const historico = [{ id: '1', status: 'approved' }, { id: '2', status: 'refunded' }, { id: '3', status: 'rejected' }];
  const resultado = await buscarPaginasCobranca('/authorized_payments/search?preapproval_id=rec1', async path => {
    const offset = Number(new URL(path, 'https://fixture.invalid').searchParams.get('offset'));
    consultados.push(offset);
    return { paging: { total: 3, offset }, results: historico.slice(offset, offset + 1) };
  });
  assert.deepEqual(resultado, historico);
  assert.deepEqual(consultados, [0, 1, 2]);
});

test('histórico vazio antes do total, offsets repetidos e registros duplicados não confirmam conciliação', async () => {
  await assert.rejects(buscarPaginasCobranca('/preapproval/search?payer_email=fixture', async () => ({
    paging: { total: 2 }, results: []
  })), /incompleta/);
  await assert.rejects(buscarPaginasCobranca('/preapproval/search?payer_email=fixture', async () => ({
    paging: { total: 2, offset: 0 }, results: [{ id: '1' }]
  })), /Paginação/);
  await assert.rejects(buscarPaginasCobranca('/preapproval/search?payer_email=fixture', async () => ({
    paging: { total: 2 }, results: [{ id: '1' }]
  })), /repetiu registros/);
});

test('total contraditório, alteração durante a leitura e histórico excessivo exigem nova conferência', async () => {
  await assert.rejects(buscarPaginasCobranca('/preapproval/search?payer_email=fixture', async () => ({
    paging: { total: 0 }, results: [{ id: '1' }]
  })), /Paginação/);
  let chamada = 0;
  await assert.rejects(buscarPaginasCobranca('/preapproval/search?payer_email=fixture', async () => ({
    paging: { total: ++chamada === 1 ? 2 : 3 }, results: [{ id: String(chamada) }]
  })), /Paginação/);
  await assert.rejects(buscarPaginasCobranca('/preapproval/search?payer_email=fixture', async () => ({
    paging: { total: 1001 }, results: []
  })), /excede o limite/);
});

test('datas impossíveis não são normalizadas silenciosamente para comprovar pagamento', () => {
  for (const valor of ['2026-02-30T12:00:00Z', '2026-02-29T12:00:00Z', '2026-11-31T12:00:00-03:00', '2026-10-01T24:00:00Z'])
    assert.equal(dataProvider(valor), null, valor);
  assert.equal(dataProvider('2028-02-29T12:00:00-03:00')?.toISOString(), '2028-02-29T15:00:00.000Z');
  assert.equal(normalizarFatura({ id: '1', preapproval_id: 'rec1', external_reference: 'ref1', currency_id: 'BRL',
    transaction_amount: '99.90', debit_date: '2026-02-30T12:00:00Z', last_modified: '2026-03-01T12:00:00Z',
    payment: { status: 'approved' } }, { preapprovalId: 'rec1', referencia: 'ref1', ancora: new Date('2026-01-01T12:00:00Z') }), null);
});

test('retentativa da mesma fatura atualiza pagamento sem transferir a competência para outro mês', async () => {
  const eventos: string[] = [];
  let pagamentoSalvo: unknown[] | undefined;
  let acessoSalvo: unknown[] | undefined;
  const cobranca = { id: 20, escritorio_id: 10, assinatura_id: 30, preapproval_id: 'rec1', referencia: 'ref1',
    valor_contratado: '99.90', preco_mensal: '99.90', status_provider: 'authorized', provider_version: 1,
    provider_atualizado_em: '2026-10-01 12:00:00.000', inicio_recorrencia_em: '2026-01-01 12:00:00.000',
    assinatura_status: 'ATRASADA', assinatura_fim: '2026-11-01 12:00:00' };
  const c = {
    async execute(sql: string, params: unknown[] = []) {
      if (sql === 'SELECT DATABASE() AS banco') return [[{ banco: 'fixture' }], []];
      if (sql.startsWith('SELECT GET_LOCK')) return [[{ obtido: 1 }], []];
      if (sql.startsWith('SELECT RELEASE_LOCK')) return [[{}], []];
      if (sql.startsWith('SELECT b.*')) return [[cobranca], []];
      if (sql.startsWith('SELECT id FROM escritorios')) return [[{ id: 10 }], []];
      if (sql.startsWith('SELECT escritorio_id,cobranca_id')) return [[{ escritorio_id: 10, cobranca_id: 20,
        provider_atualizado_em: '2026-10-20 12:00:00.000', competencia_inicio: '2026-10-01 12:00:00.000',
        competencia_fim: '2026-11-01 12:00:00.000' }], []];
      if (sql.startsWith('INSERT INTO pagamentos_assinaturas')) { pagamentoSalvo = params; return [{ affectedRows: 1 }, []]; }
      if (sql.startsWith('SELECT referencia_provider,status_provider')) {
        assert.ok(pagamentoSalvo);
        return [[{ referencia_provider: pagamentoSalvo[2], status_provider: pagamentoSalvo[3], valor: pagamentoSalvo[4],
          moeda: pagamentoSalvo[7], competencia_inicio: pagamentoSalvo[8], competencia_fim: pagamentoSalvo[9],
          provider_atualizado_em: pagamentoSalvo[10] }], []];
      }
      if (sql.startsWith('UPDATE assinaturas')) acessoSalvo = params;
      else if (!sql.startsWith('UPDATE cobrancas_assinaturas')) throw new Error('SQL inesperado: ' + sql);
      return [{ affectedRows: 1 }, []];
    },
    async beginTransaction() { eventos.push('begin'); }, async commit() { eventos.push('commit'); },
    async rollback() { eventos.push('rollback'); }, release() { eventos.push('release'); }, destroy() {}
  } as unknown as PoolConnection;
  const service = criarServicoCobranca({
    pool: { getConnection: async () => c } as Pick<Pool, 'getConnection'>,
    agora: () => new Date('2026-11-20T12:00:00Z'),
    api: async path => {
      if (path === '/preapproval/rec1') return { id: 'rec1', external_reference: 'ref1', status: 'authorized', version: 2,
        last_modified: '2026-11-20T12:00:00Z', auto_recurring: { frequency: 1, frequency_type: 'months',
          currency_id: 'BRL', transaction_amount: '99.90', start_date: '2026-01-01T12:00:00Z' } };
      if (path.startsWith('/authorized_payments/search?')) return { paging: { total: 1 }, results: [{ id: '5',
        preapproval_id: 'rec1', external_reference: 'ref1', currency_id: 'BRL', transaction_amount: '99.90',
        debit_date: '2026-11-01T12:00:00Z', last_modified: '2026-11-20T12:00:00Z', payment: { status: 'approved' } }] };
      throw new Error('Rota inesperada: ' + path);
    }
  });
  const resultado = await service.sincronizar(10);
  assert.equal(resultado.assinatura, 'ATRASADA', 'a fatura de outubro não paga a mensalidade de novembro');
  assert.equal(resultado.validoAte, '2026-11-01T12:00:00.000Z');
  assert.equal(pagamentoSalvo?.[8], '2026-10-01 12:00:00.000');
  assert.equal(pagamentoSalvo?.[9], '2026-11-01 12:00:00.000');
  assert.equal(acessoSalvo?.[0], 'ATRASADA');
  assert.deepEqual(eventos, ['begin', 'commit', 'release']);
});
