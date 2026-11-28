// Campos do provedor: /preapproval/{id} (auto_recurring, version, last_modified)
// e /authorized_payments/{id} (debit_date, last_modified, payment.status).
// Referências oficiais e decisões de competência em docs/COBRANCA_E_CONCILIACAO.md.
export interface PeriodoPago {
  id: string;
  estado: string;
  valor: number;
  moeda: string;
  inicio: Date;
  fim: Date;
  modificado: Date;
}

export function dataProvider(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const partes = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!partes || Number(partes[2]) > 23 || Number(partes[3]) > 59 || Number(partes[4]) > 59) return null;
  const calendario = new Date(`${partes[1]}T00:00:00.000Z`);
  // Date normaliza, por exemplo, 30/02 para março e 24:00 para o dia seguinte.
  // Uma data normalizada não comprova a competência informada pelo provedor.
  if (!Number.isFinite(calendario.valueOf()) || calendario.toISOString().slice(0, 10) !== partes[1]) return null;
  const result = new Date(value);
  return Number.isFinite(result.valueOf()) ? result : null;
}
export const sqlUtc = (date: Date) => date.toISOString().slice(0, 23).replace('T', ' ');
export function lerSqlUtc(value: unknown): Date | null {
  if (value instanceof Date) return Number.isFinite(value.valueOf()) ? value : null;
  if (typeof value !== 'string') return null;
  return dataProvider(value.replace(' ', 'T') + (/Z$|[+-]\d{2}:\d{2}$/.test(value) ? '' : 'Z'));
}
// O restante do projeto grava DATETIME local; manter essa convenção para data_fim.
export function sqlLocal(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function centavos(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (typeof value === 'string' && !/^\d+(?:\.\d{1,2})?$/.test(value)) return null;
  const amount = Number(value), cents = Math.round(amount * 100);
  if (!Number.isFinite(amount) || amount < 0 || amount > 999999999 || Math.abs(cents / 100 - amount) > 0.000001) return null;
  return cents;
}

function mesNaAncora(anchor: Date, meses: number): Date {
  const result = new Date(anchor);
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + meses);
  const ultimo = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(anchor.getUTCDate(), ultimo));
  return result;
}

// debit_date pode mudar nas retentativas. A competência fica ancorada no início
// da recorrência mensal, sem somar um mês a cada entrega/repetição do webhook.
export function competenciaMensal(debito: Date, ancora: Date): { inicio: Date; fim: Date } | null {
  let meses = (debito.getUTCFullYear() - ancora.getUTCFullYear()) * 12 + debito.getUTCMonth() - ancora.getUTCMonth();
  if (meses < 0 || meses > 1200) return null;
  if (mesNaAncora(ancora, meses).valueOf() > debito.valueOf() + 60_000) meses--;
  if (meses < 0) return null;
  return { inicio: mesNaAncora(ancora, meses), fim: mesNaAncora(ancora, meses + 1) };
}

export function normalizarFatura(raw: any, contexto: { preapprovalId: string; referencia: string; ancora: Date }): PeriodoPago | null {
  const id = String(raw?.id || '');
  if (!/^\d{1,25}$/.test(id) || String(raw.preapproval_id) !== contexto.preapprovalId ||
      String(raw.external_reference) !== contexto.referencia) return null;
  const debito = dataProvider(raw.debit_date), modificado = dataProvider(raw.last_modified), valor = centavos(raw.transaction_amount);
  if (!debito || !modificado || valor === null || !/^[A-Z]{3}$/.test(String(raw.currency_id || ''))) return null;
  const periodo = competenciaMensal(debito, contexto.ancora);
  if (!periodo) return null;
  // Somente o estado do pagamento comprova aprovação. status da fatura, do
  // checkout ou summarized não substituem payment.status.
  const estado = typeof raw.payment?.status === 'string' ? raw.payment.status :
    raw.status === 'approved' ? 'unconfirmed' : String(raw.status || 'unknown');
  if (!/^[a-z_]{1,40}$/.test(estado)) return null;
  return { id, estado, valor: valor / 100, moeda: raw.currency_id, ...periodo, modificado };
}

export function snapshotMaisNovo(recebido: Date, armazenado: Date | null, versaoRecebida?: number | null, versaoAtual?: number | null): boolean {
  if (versaoRecebida != null && versaoAtual != null && versaoRecebida !== versaoAtual) return versaoRecebida > versaoAtual;
  return !armazenado || recebido.valueOf() >= armazenado.valueOf();
}

export interface AcessoCobranca { status: 'ATIVA' | 'ATRASADA' | 'SUSPENSA' | 'CANCELADA' | 'TRIAL'; fim: Date }
export function avaliarAcessoCobranca(input: {
  estado: string; valorContratado: number; moeda: string; faturas: PeriodoPago[];
  agora: Date; trialFim?: Date | null; carenciaDias?: number;
}): AcessoCobranca {
  const { estado, faturas, agora } = input;
  const agoraMs = agora.valueOf();
  const valor = centavos(input.valorContratado);
  const validas = faturas.filter(f => f.moeda === input.moeda && valor !== null && valor > 0 && centavos(f.valor) === valor);
  const pagas = validas.filter(f => f.estado === 'approved').sort((a, b) => a.inicio.valueOf() - b.inicio.valueOf());
  let fim: Date | null = null;
  // Um pagamento futuro não preenche um intervalo inadimplente. Períodos
  // adiantados só estendem um intervalo já coberto e sem lacunas.
  for (const fatura of pagas) {
    if (fatura.inicio.valueOf() <= (fim && fim.valueOf() >= agoraMs ? fim.valueOf() : agoraMs)) {
      if (!fim || fatura.fim > fim) fim = fatura.fim;
    }
  }
  if (['canceled', 'cancelled'].includes(estado)) return { status: 'CANCELADA', fim: fim || agora };
  if (estado === 'paused') return { status: 'SUSPENSA', fim: fim || agora };
  if (estado !== 'authorized' && estado !== 'pending') return { status: 'SUSPENSA', fim: fim || agora };
  // Carência apenas para a renovação imediatamente seguinte a período pago.
  // O prazo usa a competência original, nunca a data de recebimento do evento.
  if (estado === 'authorized' && fim) {
    const recusadas = validas.filter(f => f.estado === 'rejected' && f.inicio <= agora &&
      Math.abs(f.inicio.valueOf() - fim!.valueOf()) <= 60_000);
    const ultima = recusadas.sort((a, b) => b.inicio.valueOf() - a.inicio.valueOf())[0];
    if (ultima) {
      const limite = new Date(ultima.inicio.valueOf() + (input.carenciaDias ?? 5) * 86_400_000);
      if (limite > fim) fim = limite;
    }
    return { status: fim.valueOf() > agoraMs ? 'ATIVA' : 'ATRASADA', fim };
  }
  if (input.trialFim && input.trialFim.valueOf() > agoraMs) return { status: 'TRIAL', fim: input.trialFim };
  return { status: 'ATRASADA', fim: fim || agora };
}

export function inteiroConfiguracao(value: string | undefined, padrao: number, min: number, max: number, nome: string): number {
  if (value === undefined || value === '') return padrao;
  const n = Number(value);
  if (!/^\d+$/.test(value) || !Number.isInteger(n) || n < min || n > max) throw new Error(`${nome} deve ser inteiro entre ${min} e ${max}`);
  return n;
}
