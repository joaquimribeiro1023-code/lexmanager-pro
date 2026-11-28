import test, {mock} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';

process.env.JWT_SECRET = 'integracoes-juridicas-fixture-'.repeat(3);
process.env.NODE_ENV = 'test';
const {respostaDatajud} = await import('../src/routes/tribunais.js');
const {pool} = await import('../src/config/database.js');
const {sign} = await import('../src/middleware/security.js');
const {default: legislacao} = await import('../src/routes/legislacao.js');

test('DataJud limita as 15 movimentações recentes depois de ordenar, independente da ordem recebida', () => {
  const numero = '00008323520184013202';
  const movimentos = Array.from({length: 20}, (_, i) => ({
    nome: 'Movimento ' + (i + 1),
    dataHora: i % 2 ? `202610${String(i + 1).padStart(2, '0')}120000` : `2026-10-${String(i + 1).padStart(2, '0')}T12:00:00Z`
  }));
  const esperado = Array.from({length: 15}, (_, i) => 'Movimento ' + (20 - i));
  for (const lista of [movimentos, [...movimentos].reverse(), [...movimentos.filter((_, i) => i % 2), ...movimentos.filter((_, i) => !(i % 2))]]) {
    const antes = JSON.stringify(lista);
    const resultado = respostaDatajud({hits: {hits: [{_source: {numeroProcesso: numero, movimentos: lista}}]}}, numero)!;
    assert.deepEqual(resultado.movimentos.map((m: {nome: string}) => m.nome), esperado);
    assert.equal(JSON.stringify(lista), antes, 'normalização preserva o retorno original');
  }
});

test('normas por processo respeitam atribuição do estagiário, sigilo e escritório', async () => {
  const usuarios = [
    {id: 1, papel: 'ESTAGIARIO' as const}, {id: 2, papel: 'ADVOGADO' as const}, {id: 3, papel: 'ADMIN' as const}
  ];
  const vinculosLidos: number[] = [];
  const executar = mock.method(pool, 'execute', (async (sql: string, params: unknown[] = []) => {
    if (sql.startsWith('SELECT id,escritorio_id,nome,email,papel,sessao_versao')) {
      const u = usuarios.find(item => item.id === Number(params[0]));
      return [u ? [{...u, escritorio_id: 10, nome: 'Fixture', email: 'fixture@example.invalid', sessao_versao: 0, email_verificado_em: '2026-10-30'}] : [], []];
    }
    if (sql.startsWith('SELECT sigilo,responsavel_id FROM processos')) {
      assert.equal(params[0], 10);
      const processo = Number(params[1]);
      return [processo === 4 ? [] : [{sigilo: processo === 3 ? 1 : 0, responsavel_id: processo === 1 ? 1 : 8}], []];
    }
    if (sql.includes('FROM processos_normas pn')) {
      vinculosLidos.push(Number(params[1]));
      return [[{id: 9, norma_id: 7, urn: 'urn:lex:br:federal:lei:2015-03-16;13105', observacao: 'Anotação interna'}], []];
    }
    throw new Error('SQL inesperado no teste: ' + sql);
  }) as any);
  const app = express();
  app.use('/legislacao', legislacao);
  app.use((error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => res.status(500).json({erro: error.message}));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const endereco = server.address();
  if (!endereco || typeof endereco === 'string') throw new Error('Porta inválida');
  const get = (processo: number, usuario = usuarios[0]) => fetch(`http://127.0.0.1:${endereco.port}/legislacao/processos/${processo}/normas`, {
    headers: {Cookie: 'lex_sessao=' + sign({...usuario, escritorioId: 10, nome: 'Fixture', email: 'fixture@example.invalid'}, 0)}
  });
  try {
    assert.equal((await get(1)).status, 200, 'processo atribuído');
    for (const processo of [2, 3, 4]) assert.equal((await get(processo)).status, 404, 'processo não autorizado ' + processo);
    assert.deepEqual(vinculosLidos, [1], 'não consulta anotações de processos inacessíveis');
    assert.equal((await get(2, usuarios[1])).status, 200, 'advogado acessa processo não sigiloso');
    assert.equal((await get(3, usuarios[1])).status, 404, 'sigilo de outro advogado');
    assert.equal((await get(3, usuarios[2])).status, 200, 'administrador do escritório');
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    executar.mock.restore();
  }
});
