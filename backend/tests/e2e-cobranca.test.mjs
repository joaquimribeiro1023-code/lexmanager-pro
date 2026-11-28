import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHmac, randomBytes } from 'node:crypto';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import express from 'express';
import { criarWebhookCobranca } from '../dist/routes/cobranca.js';
import { backendDir, conexaoBanco } from '../scripts/lib/ambiente.mjs';
import { aplicarMigracoes } from '../scripts/migrar.mjs';
import { criarServicoCobranca } from '../dist/services/conciliacaoCobranca.js';
import { pool as poolCompartilhado } from '../dist/config/database.js';
import { hostContaTeste } from './helpers/mysql-fixture.mjs';

function promessaControlada() {
  let liberar;
  const promise = new Promise(resolve => { liberar = resolve; });
  return { promise, liberar };
}
async function aguardarSinal(promise) {
  let timer;
  try {
    await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('A criação simulada não iniciou dentro do limite.')), 5000);
    })]);
  } finally { clearTimeout(timer); }
}

test('criação, recuperação de timeout e cancelamento com MySQL isolado e provedor simulado', { timeout: 120000 }, async t => {
  const hostUsuario = hostContaTeste();
  const sufixo = randomBytes(6).toString('hex');
  const banco = `lexmanager_teste_${sufixo}`, usuario = `lex_bc_${sufixo}`;
  const bancoSeguro = /^lexmanager_teste_[a-f0-9]{12}$/;
  const usuarioSeguro = /^lex_bc_[a-f0-9]{12}$/;
  assert.match(banco, bancoSeguro);
  assert.match(usuario, usuarioSeguro);
  const migrationFile = join(backendDir, '.env.migracao');
  const adminEnv = existsSync(migrationFile) ? dotenv.parse(readFileSync(migrationFile)) : {};
  const config = { ...conexaoBanco(), ...(adminEnv.DB_USER ? { user: adminEnv.DB_USER, password: adminEnv.DB_PASSWORD } : {}), database: banco };
  let admin, appPool, criouBanco = false, criouUsuario = false;
  const agora = () => new Date('2026-10-29T15:00:00.000Z');
  // api é sempre injetada: nenhuma função deste arquivo faz fetch ou checkout.
  const urlPublica = 'https://lexmanager.example.invalid';
  const sqlAdmin = async (sql, values = []) => {
    try { return await admin.query(sql, values); }
    catch (error) { throw Error(`Operação administrativa no ambiente de teste falhou (${error.code || 'MYSQL_ERROR'}).`); }
  };
  try {
    admin = await mysql.createConnection({ ...config, database: undefined });
    const [existente] = await admin.execute('SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?', [banco]);
    assert.equal(existente.length, 0, 'O banco dedicado precisa ser novo.');
    await sqlAdmin(`CREATE DATABASE \`${banco}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    criouBanco = true;
    await aplicarMigracoes({ instalar: true, config, log: () => {} });
    const password = randomBytes(32).toString('hex');
    await sqlAdmin(`CREATE USER ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)} IDENTIFIED BY ${mysql.escape(password)}`);
    criouUsuario = true;
    await sqlAdmin(`GRANT SELECT,INSERT,UPDATE,DELETE ON \`${banco}\`.* TO ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)}`);
    appPool = mysql.createPool({ ...config, user: usuario, password, dateStrings: true, connectionLimit: 5 });

    async function fixture(nome) {
      const [plano] = await appPool.execute('INSERT INTO planos(nome,max_usuarios,armazenamento_mb,preco_mensal) VALUES(?,5,1024,99.90)', [`Teste ${nome} ${sufixo}`]);
      const [escritorio] = await appPool.execute('INSERT INTO escritorios(nome,documento) VALUES(?,NULL)', [`Escritório de teste ${nome}`]);
      const [assinatura] = await appPool.execute("INSERT INTO assinaturas(escritorio_id,plano_id,status,data_fim) VALUES(?,?,'TRIAL','2026-11-10 12:00:00')", [escritorio.insertId, plano.insertId]);
      const email = `${nome}-${sufixo}@teste.invalid`;
      const [user] = await appPool.execute("INSERT INTO usuarios(escritorio_id,nome,email,senha_hash,papel,email_verificado_em) VALUES(?,?,?,?,'ADMIN',NOW())",
        [escritorio.insertId, 'Administrador de teste', email, 'fixture-sem-login-ou-senha-real']);
      return { escritorioId: escritorio.insertId, assinaturaId: assinatura.insertId, usuarioId: user.insertId, planoId: plano.insertId, email };
    }
    async function cobranca(escritorioId) {
      const [r] = await appPool.execute('SELECT * FROM cobrancas_assinaturas WHERE escritorio_id=?', [escritorioId]);
      assert.equal(r.length, 1, 'Cada escritório possui uma única reserva de recorrência.');
      return r[0];
    }
    const lerPayload = row => typeof row.criacao_payload === 'string' ? JSON.parse(row.criacao_payload) : row.criacao_payload;
    function remota(id, referencia) {
      return { id, external_reference: referencia, status: 'pending', version: 1, last_modified: '2026-10-29T13:00:00.000Z',
        init_point: `https://www.mercadopago.com.br/subscriptions/checkout?preapproval_id=${id}`,
        auto_recurring: { frequency: 1, frequency_type: 'months', transaction_amount: 99.9, currency_id: 'BRL', start_date: '2026-10-01T00:00:00.000Z' } };
    }

    await t.test('POST com timeout é localizado pela referência persistida sem criar outra recorrência', async () => {
      const f = await fixture('timeout');
      let posts = 0, pesquisas = 0, recebida, chave;
      const api = async (route, options = {}) => {
        if (route === '/preapproval' && options.method === 'POST') {
          posts++;
          const pedido = JSON.parse(options.body);
          chave = options.headers['X-Idempotency-Key'];
          recebida = remota('mp_timeout', pedido.external_reference);
          // Simula provedor que criou a recorrência, mas perdeu a resposta HTTP.
          throw Error('Timeout simulado após a criação externa.');
        }
        if (route.startsWith('/preapproval/search?')) {
          pesquisas++;
          const params = new URL(route, 'https://mock.invalid').searchParams;
          assert.equal(params.get('payer_email'), f.email);
          assert.equal(params.get('offset'), '0');
          return { paging: { total: 1 }, results: [recebida] };
        }
        throw Error('Rota não prevista no provedor simulado.');
      };
      const service = criarServicoCobranca({ pool: appPool, api, agora });
      await assert.rejects(service.criar(f.escritorioId, f.usuarioId, urlPublica), error => error.status === 502);
      const antes = await cobranca(f.escritorioId);
      assert.equal(antes.status_provider, 'creation_unknown');
      assert.equal(antes.preapproval_id, null);
      assert.ok(antes.criacao_tentada_em);
      assert.equal(antes.referencia, chave);
      const pedido = lerPayload(antes);
      assert.equal(pedido.external_reference, antes.referencia);
      assert.equal(pedido.payer_email, f.email);
      assert.equal(pedido.auto_recurring.transaction_amount, 99.9);
      // Alteração posterior de catálogo não altera o contrato da tentativa em dúvida.
      await appPool.execute('UPDATE planos SET preco_mensal=149.90 WHERE id=?', [f.planoId]);
      const recuperada = await service.criar(f.escritorioId, f.usuarioId, urlPublica);
      assert.equal(recuperada.reutilizada, true);
      assert.equal(recuperada.url, recebida.init_point);
      assert.equal(posts, 1, 'A recuperação não pode enviar outro POST.');
      assert.equal(pesquisas, 1);
      const depois = await cobranca(f.escritorioId);
      assert.equal(depois.referencia, antes.referencia);
      assert.deepEqual(lerPayload(depois), pedido);
      assert.equal(Number(depois.valor_contratado), 99.9);
      assert.equal(depois.preapproval_id, recebida.id);
      assert.equal(depois.status_provider, 'pending');
    });

    await t.test('criação incerta não localizada permanece bloqueada sem repetir POST', async () => {
      const f = await fixture('incerta');
      let posts = 0;
      const api = async (route, options = {}) => {
        if (route === '/preapproval' && options.method === 'POST') { posts++; throw Error('Resposta perdida.'); }
        if (route.startsWith('/preapproval/search?')) return { paging: { total: 0 }, results: [] };
        throw Error('Rota não prevista no provedor simulado.');
      };
      const service = criarServicoCobranca({ pool: appPool, api, agora });
      await assert.rejects(service.criar(f.escritorioId, f.usuarioId, urlPublica), error => error.status === 502);
      const antes = await cobranca(f.escritorioId);
      await assert.rejects(service.criar(f.escritorioId, f.usuarioId, urlPublica), error => error.status === 409);
      assert.equal(posts, 1);
      const depois = await cobranca(f.escritorioId);
      assert.equal(depois.referencia, antes.referencia);
      assert.equal(depois.preapproval_id, null);
      assert.equal(depois.status_provider, 'creation_unknown');
    });

    await t.test('duas instâncias do serviço concorrem pelo GET_LOCK real e geram somente um POST', async () => {
      const f = await fixture('concorrente');
      const entrou = promessaControlada(), liberarResposta = promessaControlada();
      let posts = 0;
      const api = async (route, options = {}) => {
        assert.equal(route, '/preapproval');
        assert.equal(options.method, 'POST');
        posts++;
        const pedido = JSON.parse(options.body);
        assert.equal(options.headers['X-Idempotency-Key'], pedido.external_reference);
        entrou.liberar();
        await liberarResposta.promise;
        return remota('mp_concorrente', pedido.external_reference);
      };
      const primeiraInstancia = criarServicoCobranca({ pool: appPool, api, agora });
      const segundaInstancia = criarServicoCobranca({ pool: appPool, api, agora });
      const primeira = primeiraInstancia.criar(f.escritorioId, f.usuarioId, urlPublica);
      // Capturar imediatamente também evita rejeição órfã se a preparação falhar.
      primeira.catch(() => {});
      try {
        await aguardarSinal(entrou.promise);
        const reserva = await cobranca(f.escritorioId);
        assert.equal(reserva.status_provider, 'creating');
        assert.equal(reserva.preapproval_id, null);
        await assert.rejects(segundaInstancia.criar(f.escritorioId, f.usuarioId, urlPublica), error => error.status === 503);
        assert.equal(posts, 1);
      } finally { liberarResposta.liberar(); await primeira; }
      const salva = await cobranca(f.escritorioId);
      assert.equal(salva.preapproval_id, 'mp_concorrente');
      const repetida = await segundaInstancia.criar(f.escritorioId, f.usuarioId, urlPublica);
      assert.equal(repetida.reutilizada, true);
      assert.equal(posts, 1, 'Abrir novamente o checkout pendente usa a reserva existente.');
    });

    await t.test('cancelamento envia PUT ao mock e persiste CANCELADA sem apagar dados nem faturas', async () => {
      const f = await fixture('cancelar');
      let remotaAtual, criacoes = 0, cancelamentos = 0;
      const api = async (route, options = {}) => {
        if (route === '/preapproval' && options.method === 'POST') {
          criacoes++;
          remotaAtual = remota('mp_cancelar', JSON.parse(options.body).external_reference);
          return { ...remotaAtual };
        }
        if (route === '/preapproval/mp_cancelar' && options.method === 'PUT') {
          assert.deepEqual(JSON.parse(options.body), { status: 'cancelled' });
          cancelamentos++;
          remotaAtual = { ...remotaAtual, status: 'cancelled', version: 2, last_modified: '2026-10-29T14:00:00.000Z' };
          return { ...remotaAtual };
        }
        if (route === '/preapproval/mp_cancelar' && !options.method) return { ...remotaAtual };
        if (route.startsWith('/authorized_payments/search?')) {
          assert.equal(new URL(route, 'https://mock.invalid').searchParams.get('preapproval_id'), 'mp_cancelar');
          return { paging: { total: 1 }, results: [{ id: '98701', preapproval_id: remotaAtual.id, external_reference: remotaAtual.external_reference,
            currency_id: 'BRL', transaction_amount: '99.90', debit_date: '2026-10-01T00:00:00.000Z',
            last_modified: '2026-10-02T00:00:00.000Z', status: 'processed', payment: { status: 'approved' } }] };
        }
        throw Error('Rota não prevista no provedor simulado.');
      };
      const service = criarServicoCobranca({ pool: appPool, api, agora });
      await service.criar(f.escritorioId, f.usuarioId, urlPublica);
      remotaAtual = { ...remotaAtual, status: 'authorized' };
      assert.equal((await service.sincronizar(f.escritorioId)).assinatura, 'ATIVA');
      const resultado = await service.cancelar(f.escritorioId);
      assert.equal(resultado.estado, 'cancelled');
      assert.equal(resultado.assinatura, 'CANCELADA');
      assert.equal(criacoes, 1);
      assert.equal(cancelamentos, 1);
      const [[assinatura]] = await appPool.execute('SELECT status,data_fim FROM assinaturas WHERE id=? AND escritorio_id=?', [f.assinaturaId, f.escritorioId]);
      assert.equal(assinatura.status, 'CANCELADA');
      assert.ok(assinatura.data_fim, 'Cancelar não restaura validade indefinida.');
      const [dados] = await appPool.execute(`SELECT
        (SELECT COUNT(*) FROM escritorios WHERE id=?) AS escritorios,
        (SELECT COUNT(*) FROM usuarios WHERE id=? AND escritorio_id=?) AS usuarios,
        (SELECT COUNT(*) FROM pagamentos_assinaturas WHERE escritorio_id=?) AS faturas`,
        [f.escritorioId, f.usuarioId, f.escritorioId, f.escritorioId]);
      assert.equal(Number(dados[0].escritorios), 1);
      assert.equal(Number(dados[0].usuarios), 1);
      assert.equal(Number(dados[0].faturas), 1);
    });

    await t.test('webhook assinado entregue duas vezes pela rota HTTP não estende a assinatura', async () => {
      const f = await fixture('webhook');
      const segredo = randomBytes(32).toString('hex');
      let remotaAtual, consultasFatura = 0;
      const fatura = () => ({ id: '98801', preapproval_id: remotaAtual.id, external_reference: remotaAtual.external_reference,
        currency_id: 'BRL', transaction_amount: '99.90', debit_date: '2026-10-01T00:00:00.000Z',
        last_modified: '2026-10-02T00:00:00.000Z', status: 'processed', payment: { status: 'approved' } });
      const api = async (route, options = {}) => {
        if (route === '/preapproval' && options.method === 'POST') {
          remotaAtual = remota('mp_webhook', JSON.parse(options.body).external_reference);
          return { ...remotaAtual };
        }
        if (route === '/preapproval/mp_webhook' && !options.method) return { ...remotaAtual };
        if (route.startsWith('/authorized_payments/search?')) return { paging: { total: 1 }, results: [fatura()] };
        if (route === '/authorized_payments/98801') { consultasFatura++; return fatura(); }
        throw Error('Rota não prevista no provedor simulado.');
      };
      const service = criarServicoCobranca({ pool: appPool, api, agora });
      await service.criar(f.escritorioId, f.usuarioId, urlPublica);
      remotaAtual = { ...remotaAtual, status: 'authorized' };

      const app = express();
      app.use(express.json());
      app.post('/webhook', criarWebhookCobranca(service, () => segredo));
      app.use((error, _req, res, _next) => res.status(error.status || 500).json({ erro: error.message }));
      const servidor = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
      const url = `http://127.0.0.1:${servidor.address().port}/webhook`;
      // Mesma notificação do Mercado Pago: mesmo request-id, mesma assinatura, mesmo corpo.
      const ts = String(Math.floor(Date.now() / 1000)), requestId = `req-${sufixo}`;
      const v1 = createHmac('sha256', segredo).update(`id:98801;request-id:${requestId};ts:${ts};`).digest('hex');
      const entregar = (assinatura = `ts=${ts},v1=${v1}`) => fetch(url, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-signature': assinatura, 'x-request-id': requestId },
        body: JSON.stringify({ type: 'subscription_authorized_payment', data: { id: '98801' } }) });
      const estado = async () => {
        const [[assinatura]] = await appPool.execute('SELECT status,data_fim FROM assinaturas WHERE id=? AND escritorio_id=?', [f.assinaturaId, f.escritorioId]);
        const [faturas] = await appPool.execute('SELECT referencia_provider,competencia_inicio,competencia_fim FROM pagamentos_assinaturas WHERE escritorio_id=?', [f.escritorioId]);
        return { assinatura, faturas };
      };
      try {
        assert.equal((await entregar(`ts=${ts},v1=${'0'.repeat(64)}`)).status, 401, 'Assinatura inválida é recusada.');
        assert.equal(consultasFatura, 0, 'Webhook não autenticado não consulta o provedor.');

        assert.equal((await entregar()).status, 200);
        const primeira = await estado();
        assert.equal(primeira.assinatura.status, 'ATIVA');
        assert.equal(primeira.faturas.length, 1);

        // O provedor não recebeu a resposta e reenviou a mesma notificação.
        assert.equal((await entregar()).status, 200);
        const segunda = await estado();
        assert.deepEqual(segunda, primeira, 'Reentrega não muda status, validade nem competência da fatura.');
        assert.ok(consultasFatura >= 2, 'Cada entrega foi de fato processada, não ignorada.');
      } finally {
        await new Promise(resolve => servidor.close(resolve));
      }
    });
  } finally {
    const falhas = [];
    if (appPool) await appPool.end().catch(() => falhas.push('pool'));
    if (admin && criouUsuario) {
      assert.match(usuario, usuarioSeguro);
      await admin.query(`DROP USER ${mysql.escape(usuario)}@${mysql.escape(hostUsuario)}`).catch(() => falhas.push('usuario'));
    }
    if (admin && criouBanco) {
      assert.match(banco, bancoSeguro);
      await admin.query(`DROP DATABASE \`${banco}\``).catch(() => falhas.push('banco'));
    }
    if (admin) await admin.end().catch(() => falhas.push('conexao'));
    await poolCompartilhado.end().catch(() => falhas.push('pool-compartilhado'));
    if (falhas.length) throw Error('A limpeza exata do ambiente de teste precisa de conferência: ' + falhas.join(', '));
  }
});
