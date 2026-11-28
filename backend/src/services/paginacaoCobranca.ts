import { RegraNegocioError } from '../utils/common.js';

type Registro = Record<string, any>;

/** Só devolve um histórico completo; um estorno fora da primeira página também altera o acesso. */
export async function buscarPaginasCobranca(path: string, consultar: (path: string) => Promise<any>): Promise<Registro[]> {
  const todos: Registro[] = [];
  const ids = new Set<string>();
  let totalAnterior: number | undefined;
  while (todos.length < 1000) {
    const offset = todos.length;
    const page = await consultar(`${path}&offset=${offset}&limit=20`);
    if (!Array.isArray(page?.results) || page.results.length > 20)
      throw new RegraNegocioError('O provedor retornou uma consulta de cobrança incompleta.', 502);
    const total = page.paging?.total === undefined ? undefined : Number(page.paging.total);
    if (total !== undefined && (!Number.isSafeInteger(total) || total < offset + page.results.length) ||
        page.paging?.offset !== undefined && Number(page.paging.offset) !== offset ||
        totalAnterior !== undefined && total !== totalAnterior)
      throw new RegraNegocioError('Paginação do provedor inválida. Atualize a situação novamente.', 502);
    if (total !== undefined && total > 1000)
      throw new RegraNegocioError('Histórico de cobrança excede o limite de conciliação. Solicite conferência ao operador.', 503);
    for (const item of page.results) {
      const id = String(item?.id ?? '');
      if (!id || ids.has(id))
        throw new RegraNegocioError('O provedor repetiu registros na consulta de cobrança. Atualize a situação novamente.', 502);
      ids.add(id);
      todos.push(item);
    }
    if (total !== undefined ? todos.length === total : page.results.length < 20) return todos;
    if (!page.results.length)
      throw new RegraNegocioError('O provedor retornou uma consulta de cobrança incompleta.', 502);
    // Alguns provedores entregam menos que o limite pedido. O próximo offset
    // usa a quantidade recebida, sem pular os registros restantes do total.
    totalAnterior = total;
  }
  throw new RegraNegocioError('Histórico de cobrança excede o limite de conciliação. Solicite conferência ao operador.', 503);
}
