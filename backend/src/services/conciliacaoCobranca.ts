import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolConnection } from 'mysql2/promise';
import { pool } from '../config/database.js';
import { RegraNegocioError } from '../utils/common.js';
import { mpApi, mpConfigurado, MercadoPagoErro } from './mercadoPago.js';
import { buscarPaginasCobranca } from './paginacaoCobranca.js';
import {
  avaliarAcessoCobranca, centavos, dataProvider, inteiroConfiguracao, lerSqlUtc,
  normalizarFatura, snapshotMaisNovo, sqlLocal, sqlUtc, type PeriodoPago
} from './cobrancaRegras.js';

type Registro = Record<string, any>;
interface Dependencias { pool: Pick<Pool, 'getConnection'>; api: typeof mpApi; agora?: () => Date }
const ID = /^[-\w]{1,128}$/;
function checkoutSeguro(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password &&
      ['mercadopago.com.br', 'www.mercadopago.com.br', 'mercadopago.com', 'www.mercadopago.com'].includes(url.hostname) &&
      url.pathname.startsWith('/subscriptions/') ? url.href : null;
  } catch { return null; }
}
function payloadSalvo(value: unknown): Registro | null {
  if (typeof value === 'string') { try { return JSON.parse(value); } catch { return null; } }
  return value && typeof value === 'object' ? value as Registro : null;
}
const codigoErro = (error: unknown) => error instanceof MercadoPagoErro ? `MP_HTTP_${error.statusCode}` :
  error instanceof RegraNegocioError ? 'DADOS_COBRANCA_NAO_CONFIRMADOS' : 'CONCILIACAO_FALHOU';

export function criarServicoCobranca(deps: Dependencias) {
  const agora = deps.agora || (() => new Date());
  // Named locks pertencem à conexão MySQL: serializam HTTP, webhook e jobs em
  // diferentes processos. Nenhuma transação fica aberta durante chamadas HTTP.
  async function comTrava<T>(escritorioId: number, action: (c: PoolConnection) => Promise<T>): Promise<T> {
    const c = await deps.pool.getConnection();
    let chave = '', travada = false;
    try {
      const [db] = await c.execute<any[]>('SELECT DATABASE() AS banco');
      chave = 'lex-billing:' + createHash('sha256').update(`${db[0].banco}:${escritorioId}`).digest('hex').slice(0, 48);
      const [lock] = await c.execute<any[]>('SELECT GET_LOCK(?,0) AS obtido', [chave]);
      if (Number(lock[0]?.obtido) !== 1) throw new RegraNegocioError('Uma operação de cobrança está em andamento. Aguarde e atualize a situação.', 503);
      travada = true;
      return await action(c);
    } finally {
      if (travada) {
        try { await c.execute('SELECT RELEASE_LOCK(?)', [chave]); }
        catch { c.destroy(); }
      }
      c.release();
    }
  }
  async function registro(c: PoolConnection, escritorioId: number): Promise<Registro | null> {
    const [r] = await c.execute<any[]>(`SELECT b.*,a.status AS assinatura_status,a.data_fim AS assinatura_fim,p.preco_mensal
      FROM cobrancas_assinaturas b JOIN assinaturas a ON a.id=b.assinatura_id AND a.escritorio_id=b.escritorio_id
      JOIN planos p ON p.id=a.plano_id WHERE b.escritorio_id=? LIMIT 1`, [escritorioId]);
    return r[0] || null;
  }
  async function paginas(path: string): Promise<Registro[]> {
    return buscarPaginasCobranca(path, deps.api);
  }
  async function recuperarCriacao(c: PoolConnection, b: Registro, email?: string): Promise<Registro> {
    const pedido = payloadSalvo(b.criacao_payload);
    const pagador = pedido?.payer_email || email;
    if (!pagador) throw new RegraNegocioError('Criação anterior sem resposta confirmada. O operador deve localizar a referência no Mercado Pago antes de tentar outra cobrança.', 409);
    // Uma criação cujo POST pode ter sido aceito nunca ganha nova referência.
    // Pesquisar pelo pagador é documentado; a vinculação exige referência exata.
    const encontradas = (await paginas(`/preapproval/search?payer_email=${encodeURIComponent(pagador)}`))
      .filter(item => String(item.external_reference) === b.referencia && ID.test(String(item.id || '')));
    if (encontradas.length !== 1) throw new RegraNegocioError(encontradas.length ?
      'Há mais de uma recorrência para esta referência. Solicite conferência ao operador.' :
      'A criação ainda não foi confirmada pelo provedor. Atualize a situação; uma nova recorrência não será criada enquanto houver dúvida.', 409);
    const item = encontradas[0], url = checkoutSeguro(item.init_point);
    await c.execute(`UPDATE cobrancas_assinaturas SET preapproval_id=?,status_provider=?,checkout_url=?,conciliacao_erro=NULL WHERE id=?`,
      [String(item.id), String(item.status || 'pending').slice(0, 40), url, b.id]);
    return { ...b, preapproval_id: String(item.id), status_provider: String(item.status || 'pending'), checkout_url: url };
  }
  async function aplicar(c: PoolConnection, b: Registro, faturaId?: string) {
    const info = await deps.api(`/preapproval/${encodeURIComponent(b.preapproval_id)}`);
    if (String(info?.id) !== b.preapproval_id || String(info.external_reference) !== b.referencia)
      throw new RegraNegocioError('A recorrência retornada pelo provedor não corresponde ao escritório.', 502);
    const recorrencia = info.auto_recurring;
    const valor = centavos(recorrencia?.transaction_amount);
    const contratado = centavos(b.valor_contratado ?? b.preco_mensal);
    if (recorrencia?.frequency !== 1 || recorrencia?.frequency_type !== 'months' || recorrencia?.currency_id !== 'BRL' ||
      valor === null || valor <= 0 || contratado === null || valor !== contratado)
      throw new RegraNegocioError('Valor, moeda ou periodicidade da recorrência divergentes. Solicite conferência ao operador.', 409);
    const modificado = dataProvider(info.last_modified);
    const inicio = dataProvider(recorrencia.start_date) || lerSqlUtc(b.inicio_recorrencia_em);
    const versao = Number.isSafeInteger(info.version) && info.version >= 0 ? info.version : null;
    if (!modificado || !/^[a-z_]{1,40}$/.test(String(info.status || '')))
      throw new RegraNegocioError('O provedor não retornou a versão da recorrência.', 502);
    const novo = snapshotMaisNovo(modificado, lerSqlUtc(b.provider_atualizado_em), versao, b.provider_version == null ? null : Number(b.provider_version));
    const estado = novo ? String(info.status) : String(b.status_provider);
    const ancora = novo ? inicio : lerSqlUtc(b.inicio_recorrencia_em);
    const remotas = await paginas(`/authorized_payments/search?preapproval_id=${encodeURIComponent(b.preapproval_id)}`);
    if (faturaId) remotas.push(await deps.api(`/authorized_payments/${faturaId}`));
    if (remotas.length && !ancora) throw new RegraNegocioError('O provedor não retornou a data de início da recorrência.', 502);
    const recebidas = new Map<string, PeriodoPago>();
    for (const raw of remotas) {
      const fatura = ancora ? normalizarFatura(raw, { preapprovalId: b.preapproval_id, referencia: b.referencia, ancora }) : null;
      if (!fatura) throw new RegraNegocioError('Dados de uma fatura não puderam ser confirmados com o provedor.', 502);
      const anterior = recebidas.get(fatura.id);
      if (!anterior || snapshotMaisNovo(fatura.modificado, anterior.modificado)) recebidas.set(fatura.id, fatura);
    }
    await c.beginTransaction();
    try {
      await c.execute('SELECT id FROM escritorios WHERE id=? FOR UPDATE', [b.escritorio_id]);
      if (novo) await c.execute(`UPDATE cobrancas_assinaturas SET status_provider=?,valor_contratado=?,moeda='BRL',
        inicio_recorrencia_em=?,provider_atualizado_em=?,provider_version=? WHERE id=?`,
        [estado, contratado / 100, ancora ? sqlUtc(ancora) : null, sqlUtc(modificado), versao, b.id]);
      for (const fatura of recebidas.values()) {
        const [existentes] = await c.execute<any[]>('SELECT escritorio_id,cobranca_id,provider_atualizado_em,competencia_inicio,competencia_fim FROM pagamentos_assinaturas WHERE referencia_provider=? FOR UPDATE', [fatura.id]);
        const existente = existentes[0];
        if (existente && (Number(existente.escritorio_id) !== Number(b.escritorio_id) || Number(existente.cobranca_id) !== Number(b.id)))
          throw new RegraNegocioError('A fatura já está vinculada a outra cobrança.', 409);
        if (existente && !snapshotMaisNovo(fatura.modificado, lerSqlUtc(existente.provider_atualizado_em))) continue;
        // A mesma fatura pode ganhar outro debit_date nas retentativas. Isso
        // atualiza o pagamento, mas não compra uma competência mais recente.
        if (existente?.competencia_inicio || existente?.competencia_fim) {
          const inicio = lerSqlUtc(existente.competencia_inicio), fim = lerSqlUtc(existente.competencia_fim);
          if (!inicio || !fim || fim <= inicio)
            throw new RegraNegocioError('A competência registrada da fatura exige conferência do operador.', 409);
          fatura.inicio = inicio;
          fatura.fim = fim;
        }
        await c.execute(`INSERT INTO pagamentos_assinaturas(escritorio_id,cobranca_id,referencia_provider,status_provider,valor,
          preapproval_id,referencia_externa,moeda,competencia_inicio,competencia_fim,provider_atualizado_em)
          VALUES(?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE status_provider=VALUES(status_provider),valor=VALUES(valor),
          preapproval_id=VALUES(preapproval_id),referencia_externa=VALUES(referencia_externa),moeda=VALUES(moeda),
          competencia_inicio=VALUES(competencia_inicio),competencia_fim=VALUES(competencia_fim),
          provider_atualizado_em=VALUES(provider_atualizado_em),atualizado_em=NOW()`,
          [b.escritorio_id, b.id, fatura.id, fatura.estado, fatura.valor, b.preapproval_id, b.referencia, fatura.moeda,
            sqlUtc(fatura.inicio), sqlUtc(fatura.fim), sqlUtc(fatura.modificado)]);
      }
      const [salvas] = await c.execute<any[]>(`SELECT referencia_provider,status_provider,valor,moeda,competencia_inicio,competencia_fim,provider_atualizado_em
        FROM pagamentos_assinaturas WHERE cobranca_id=? AND escritorio_id=? AND preapproval_id=? AND referencia_externa=?
        AND competencia_inicio IS NOT NULL AND competencia_fim IS NOT NULL`, [b.id, b.escritorio_id, b.preapproval_id, b.referencia]);
      const faturas: PeriodoPago[] = salvas.map(r => ({ id: String(r.referencia_provider), estado: r.status_provider, valor: Number(r.valor),
        moeda: r.moeda, inicio: lerSqlUtc(r.competencia_inicio)!, fim: lerSqlUtc(r.competencia_fim)!, modificado: lerSqlUtc(r.provider_atualizado_em)! }));
      const acesso = avaliarAcessoCobranca({ estado, valorContratado: contratado / 100, moeda: 'BRL', faturas, agora: agora(),
        trialFim: b.assinatura_status === 'TRIAL' && b.assinatura_fim ? new Date(b.assinatura_fim) : null });
      await c.execute('UPDATE assinaturas SET status=?,data_fim=? WHERE id=? AND escritorio_id=?', [acesso.status, sqlLocal(acesso.fim), b.assinatura_id, b.escritorio_id]);
      await c.execute('UPDATE cobrancas_assinaturas SET conciliado_em=?,conciliacao_erro=NULL WHERE id=?', [sqlUtc(agora()), b.id]);
      await c.commit();
      return { aceito: true, estado, faturas: recebidas.size, assinatura: acesso.status, validoAte: acesso.fim.toISOString() };
    } catch (error) { await c.rollback(); throw error; }
  }
  async function sincronizar(escritorioId: number, faturaId?: string) {
    return comTrava(escritorioId, async c => {
      let b = await registro(c, escritorioId);
      if (!b) throw new RegraNegocioError('Assinatura não iniciada.', 404);
      try {
        if (!b.preapproval_id) b = await recuperarCriacao(c, b);
        return await aplicar(c, b, faturaId);
      } catch (error) {
        await c.execute('UPDATE cobrancas_assinaturas SET conciliado_em=?,conciliacao_erro=? WHERE id=?', [sqlUtc(agora()), codigoErro(error), b.id]);
        throw error;
      }
    });
  }
  async function porPreapproval(id: string) {
    if (!ID.test(id)) throw new RegraNegocioError('Identificador de recorrência inválido.', 400);
    const c = await deps.pool.getConnection();
    let escritorioId: number | null = null;
    try {
      const [r] = await c.execute<any[]>('SELECT escritorio_id FROM cobrancas_assinaturas WHERE preapproval_id=? LIMIT 1', [id]);
      if (r.length) escritorioId = Number(r[0].escritorio_id);
    } finally { c.release(); }
    return escritorioId === null ? { aceito: false } : sincronizar(escritorioId);
  }
  async function porFatura(id: string) {
    if (!/^\d{1,25}$/.test(id)) throw new RegraNegocioError('Identificador de fatura inválido.', 400);
    const fatura = await deps.api(`/authorized_payments/${id}`);
    const c = await deps.pool.getConnection();
    let escritorioId: number | null = null;
    try {
      const [r] = await c.execute<any[]>('SELECT escritorio_id,referencia FROM cobrancas_assinaturas WHERE preapproval_id=? LIMIT 1', [String(fatura?.preapproval_id || '')]);
      if (r.length && r[0].referencia === String(fatura.external_reference)) escritorioId = Number(r[0].escritorio_id);
    } finally { c.release(); }
    return escritorioId === null ? { aceito: false } : sincronizar(escritorioId, id);
  }
  async function criar(escritorioId: number, usuarioId: number, publicUrl: string) {
    if (!publicUrl.startsWith('https://')) throw new RegraNegocioError('A cobrança exige URL pública HTTPS.', 503);
    return comTrava(escritorioId, async c => {
      const [assinaturas] = await c.execute<any[]>(`SELECT a.id,p.nome,p.preco_mensal,u.email FROM assinaturas a JOIN planos p ON p.id=a.plano_id
        JOIN usuarios u ON u.id=? AND u.escritorio_id=a.escritorio_id WHERE a.escritorio_id=? AND p.ativo=1 ORDER BY a.id DESC LIMIT 1`, [usuarioId, escritorioId]);
      const assinatura = assinaturas[0];
      if (!assinatura || !centavos(assinatura.preco_mensal)) throw new RegraNegocioError('Configure um preço mensal comercial positivo antes de cobrar.', 422);
      let b = await registro(c, escritorioId);
      if (b?.preapproval_id && !['canceled', 'cancelled'].includes(b.status_provider)) {
        const url = checkoutSeguro(b.checkout_url);
        if (b.status_provider === 'pending' && url) return { url, reutilizada: true };
        throw new RegraNegocioError('Já existe uma recorrência. Atualize a situação antes de iniciar outra.', 409);
      }
      if (!b || b.preapproval_id && ['canceled', 'cancelled'].includes(b.status_provider)) {
        const referencia = `lexmanager_${escritorioId}_${randomUUID()}`;
        const pedido = { reason: `LexManager - ${assinatura.nome}`.slice(0, 120), external_reference: referencia, payer_email: assinatura.email,
          auto_recurring: { frequency: 1, frequency_type: 'months', transaction_amount: Number(assinatura.preco_mensal), currency_id: 'BRL' },
          back_url: `${publicUrl.replace(/\/$/, '')}/assinatura.html`, status: 'pending' };
        await c.execute(`INSERT INTO cobrancas_assinaturas(escritorio_id,assinatura_id,referencia,status_provider,valor_contratado,criacao_payload)
          VALUES(?,?,?,'creating',?,?) ON DUPLICATE KEY UPDATE assinatura_id=VALUES(assinatura_id),referencia=VALUES(referencia),
          status_provider='creating',valor_contratado=VALUES(valor_contratado),moeda='BRL',criacao_payload=VALUES(criacao_payload),
          preapproval_id=NULL,checkout_url=NULL,criacao_tentada_em=NULL,inicio_recorrencia_em=NULL,provider_atualizado_em=NULL,
          provider_version=NULL,conciliado_em=NULL,conciliacao_erro=NULL`, [escritorioId, assinatura.id, referencia, Number(assinatura.preco_mensal), JSON.stringify(pedido)]);
        b = await registro(c, escritorioId);
      }
      if (!b) throw new Error('Falha ao reservar criação da recorrência');
      const pedido = payloadSalvo(b.criacao_payload);
      if (!pedido || b.criacao_tentada_em && b.status_provider !== 'creation_failed') {
        b = await recuperarCriacao(c, b, assinatura.email);
        const url = checkoutSeguro(b.checkout_url);
        if (!url) throw new RegraNegocioError('Recorrência localizada. Atualize a situação antes de continuar.', 409);
        return { url, reutilizada: true };
      }
      await c.execute("UPDATE cobrancas_assinaturas SET criacao_tentada_em=?,status_provider='creating' WHERE id=?", [sqlUtc(agora()), b.id]);
      try {
        const criada = await deps.api('/preapproval', { method: 'POST', headers: { 'X-Idempotency-Key': b.referencia }, body: JSON.stringify(pedido) });
        const url = checkoutSeguro(criada?.init_point);
        if (!ID.test(String(criada?.id || '')) || String(criada.external_reference) !== b.referencia || !url)
          throw new Error('Resposta da criação não confirmada');
        await c.execute('UPDATE cobrancas_assinaturas SET preapproval_id=?,status_provider=?,checkout_url=?,conciliacao_erro=NULL WHERE id=?',
          [String(criada.id), String(criada.status || 'pending').slice(0, 40), url, b.id]);
        return { url, reutilizada: false };
      } catch (error) {
        const estado = error instanceof MercadoPagoErro && error.criacaoRecusada ? 'creation_failed' : 'creation_unknown';
        await c.execute('UPDATE cobrancas_assinaturas SET status_provider=?,conciliacao_erro=? WHERE id=?', [estado, codigoErro(error), b.id]);
        throw new RegraNegocioError(estado === 'creation_unknown' ?
          'O provedor não confirmou a criação. Atualize a situação antes de tentar novamente; a referência foi preservada para impedir duplicidade.' :
          'O provedor recusou a criação. Confira as credenciais e tente novamente.', 502);
      }
    });
  }
  async function cancelar(escritorioId: number) {
    return comTrava(escritorioId, async c => {
      const b = await registro(c, escritorioId);
      if (!b?.preapproval_id) throw new RegraNegocioError('Nenhuma recorrência confirmada foi encontrada.', 404);
      await deps.api(`/preapproval/${encodeURIComponent(b.preapproval_id)}`, { method: 'PUT', body: JSON.stringify({ status: 'cancelled' }) });
      const resultado = await aplicar(c, b);
      if (!['cancelled', 'canceled'].includes(resultado.estado)) throw new RegraNegocioError('O provedor ainda não confirmou o cancelamento. Atualize a situação.', 502);
      return resultado;
    });
  }
  async function reconciliarPendentes(limite = 25, intervaloMinutos = 30) {
    const c = await deps.pool.getConnection();
    let candidatas: Registro[];
    const corte = sqlUtc(new Date(agora().valueOf() - intervaloMinutos * 60_000));
    try {
      const [r] = await c.execute<any[]>(`SELECT escritorio_id FROM cobrancas_assinaturas
        WHERE status_provider NOT IN ('cancelled','canceled','creation_failed') AND
        (conciliado_em IS NULL OR conciliado_em<?) ORDER BY COALESCE(conciliado_em,'1970-01-01'),id LIMIT ?`, [corte, limite]);
      candidatas = r;
    } finally { c.release(); }
    let feitas = 0, falhas = 0;
    for (const candidata of candidatas) {
      try { await sincronizar(Number(candidata.escritorio_id)); feitas++; }
      catch (error) { falhas++; console.error('[COBRANÇA] Conciliação pendente:', codigoErro(error)); }
    }
    return { feitas, falhas };
  }
  return { criar, sincronizar, cancelar, porPreapproval, porFatura, reconciliarPendentes };
}

export const servicoCobranca = criarServicoCobranca({ pool, api: mpApi });

export function agendarConciliacaoCobranca(executar: () => Promise<unknown>, intervaloMs: number, atrasoMs = 10_000): () => Promise<void> {
  let parada = false, pendente: Promise<void> | null = null;
  const ciclo = () => {
    if (parada || pendente) return;
    pendente = Promise.resolve().then(executar)
      .then(() => {}, error => { console.error('[COBRANÇA] Falha ao iniciar conciliação:', codigoErro(error)); })
      .finally(() => { pendente = null; });
  };
  const inicio = setTimeout(ciclo, atrasoMs);
  const intervalo = setInterval(ciclo, intervaloMs);
  inicio.unref(); intervalo.unref();
  return async () => {
    parada = true;
    clearTimeout(inicio); clearInterval(intervalo);
    // O encerramento aguarda o ciclo atual antes de o servidor fechar o pool.
    // Não interromper uma transação entre o registro da fatura e a validade.
    await pendente;
  };
}

export function iniciarConciliacaoCobranca(): () => Promise<void> {
  const ativa = process.env.COBRANCA_CONCILIACAO_ATIVA ?? 'true';
  if (!['true', 'false'].includes(ativa)) throw new Error('COBRANCA_CONCILIACAO_ATIVA deve ser true ou false');
  const minutos = inteiroConfiguracao(process.env.COBRANCA_CONCILIACAO_MINUTOS, 30, 5, 1440, 'COBRANCA_CONCILIACAO_MINUTOS');
  const lote = inteiroConfiguracao(process.env.COBRANCA_CONCILIACAO_LOTE, 25, 1, 100, 'COBRANCA_CONCILIACAO_LOTE');
  if (ativa === 'false' || !mpConfigurado()) return async () => {};
  console.log(`[COBRANÇA] Conciliação automática a cada ${minutos} minutos; até ${lote} escritórios por ciclo.`);
  return agendarConciliacaoCobranca(() => servicoCobranca.reconciliarPendentes(lote, minutos), minutos * 60_000);
}
