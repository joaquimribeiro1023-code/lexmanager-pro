import { Router,type RequestHandler } from 'express';
import { z } from '../config/validacao.js';
import { pool, rows } from '../config/database.js';
import { autenticar, permitir, sessao } from '../middleware/security.js';
import { asyncRoute, office, auditar, dataDia } from '../utils/common.js';
import rateLimit from 'express-rate-limit';
import {createReadStream} from 'node:fs';
import {createGzip} from 'node:zlib';
import {pipeline} from 'node:stream/promises';
import {prepararExportacao,streamTar,type ExportacaoPreparada} from '../services/exportacao.js';

// Centro administrativo do ESCRITÓRIO: não é um painel de superusuário global.
// Todas as consultas são limitadas ao tenant autenticado, inclusive auditoria.
const router = Router();
router.use(autenticar, permitir('ADMIN'));

const FiltrosAuditoria = z.object({
  antes: z.string().regex(/^[1-9]\d*$/, 'Informe um cursor válido').transform(Number)
    .pipe(z.number().int().positive().max(Number.MAX_SAFE_INTEGER)).optional(),
  acao: z.string().trim().regex(/^[A-Z][A-Z0-9_]{0,79}$/, 'Informe uma ação válida').optional(),
  entidade: z.string().trim().regex(/^[a-z][a-z0-9_]{0,79}$/, 'Informe uma entidade válida').optional(),
  dataInicio: dataDia.optional(),
  dataFim: dataDia.optional()
}).strict().superRefine((filtros, contexto) => {
  if (filtros.dataInicio && filtros.dataFim && filtros.dataInicio > filtros.dataFim)
    contexto.addIssue({code:'custom',path:['dataFim'],message:'A data final deve ser igual ou posterior à inicial'});
});

router.get('/auditoria', asyncRoute(async (req, res) => {
  const filtros = FiltrosAuditoria.parse(req.query);
  const condicoes = ['a.escritorio_id=?'];
  const params: unknown[] = [office(req)];
  if (filtros.antes) { condicoes.push('a.id<?'); params.push(filtros.antes); }
  if (filtros.acao) { condicoes.push('a.acao=?'); params.push(filtros.acao); }
  if (filtros.entidade) { condicoes.push('a.entidade=?'); params.push(filtros.entidade); }
  if (filtros.dataInicio) { condicoes.push('a.criado_em>=?'); params.push(filtros.dataInicio); }
  // Data final inclusiva, preservando o índice da coluna e todos os horários do dia.
  if (filtros.dataFim==='9999-12-31') { condicoes.push('a.criado_em<=?'); params.push(filtros.dataFim+' 23:59:59.999999'); }
  else if (filtros.dataFim) { condicoes.push('a.criado_em<DATE_ADD(?,INTERVAL 1 DAY)'); params.push(filtros.dataFim); }
  const registros = await rows(`SELECT a.id,a.acao,a.entidade,a.entidade_id,a.criado_em,u.nome AS autor
    FROM auditoria a LEFT JOIN usuarios u ON u.id=a.usuario_id AND u.escritorio_id=a.escritorio_id
    WHERE ${condicoes.join(' AND ')} ORDER BY a.id DESC LIMIT 51`, params);
  // Não expor detalhes, dados de autenticação nem objetos completos da auditoria.
  const itens = registros.slice(0,50).map(({id,acao,entidade,entidade_id,criado_em,autor}) =>
    ({id,acao,entidade,entidade_id,criado_em,autor}));
  res.setHeader('Cache-Control','no-store');
  res.json({itens,proximoCursor:registros.length>50?itens[itens.length-1].id:null});
}));

router.get('/resumo', asyncRoute(async (req, res) => {
  const escritorioId = office(req);
  const [escritorios, contadores, equipe, solicitacoes, atividade, perfil] = await Promise.all([
    rows(`SELECT e.id, e.nome, e.documento, e.criado_em,
      a.status AS assinatura_status, a.data_fim AS assinatura_fim,
      p.nome AS plano_nome, p.max_usuarios, p.armazenamento_mb
      FROM escritorios e
      LEFT JOIN assinaturas a ON a.id=(SELECT MAX(a2.id) FROM assinaturas a2 WHERE a2.escritorio_id=e.id)
      LEFT JOIN planos p ON p.id=a.plano_id
      WHERE e.id=? LIMIT 1`, [escritorioId]),
    rows(`SELECT
      (SELECT COUNT(*) FROM usuarios WHERE escritorio_id=? AND ativo=1 AND papel<>'CLIENTE') AS colaboradores,
      (SELECT COUNT(*) FROM usuarios WHERE escritorio_id=? AND ativo=1 AND papel='CLIENTE') AS acessos_clientes,
      (SELECT COUNT(*) FROM clientes WHERE escritorio_id=? AND ativo=1) AS clientes,
      (SELECT COUNT(*) FROM processos WHERE escritorio_id=? AND situacao='ATIVO') AS processos_ativos,
      (SELECT COUNT(*) FROM solicitacoes_acesso WHERE escritorio_id=? AND status='PENDENTE') AS solicitacoes_pendentes`,
      [escritorioId, escritorioId, escritorioId, escritorioId, escritorioId]),
    rows(`SELECT id,nome,email,papel,ativo,email_verificado_em,criado_em
      FROM usuarios WHERE escritorio_id=? ORDER BY id DESC LIMIT 7`, [escritorioId]),
    rows(`SELECT s.id,s.tipo,s.solicitado_em,u.nome,u.email
      FROM solicitacoes_acesso s
      JOIN usuarios u ON u.id=s.usuario_id AND u.escritorio_id=s.escritorio_id
      WHERE s.escritorio_id=? AND s.status='PENDENTE'
      ORDER BY s.id DESC LIMIT 6`, [escritorioId]),
    rows(`SELECT a.id,a.acao,a.entidade,a.criado_em,u.nome AS autor
      FROM auditoria a LEFT JOIN usuarios u ON u.id=a.usuario_id AND u.escritorio_id=a.escritorio_id
      WHERE a.escritorio_id=? ORDER BY a.id DESC LIMIT 7`, [escritorioId]),
    rows(`SELECT nome,email,papel FROM usuarios WHERE id=? AND escritorio_id=? LIMIT 1`,
      [sessao(req).id, escritorioId])
  ]);
  if (!escritorios.length) return res.status(404).json({ erro: 'Escritório não encontrado' });
  const n = contadores[0];
  res.json({
    escritorio: escritorios[0],
    contadores: {
      colaboradores: Number(n.colaboradores), acessosClientes: Number(n.acessos_clientes),
      clientes: Number(n.clientes), processosAtivos: Number(n.processos_ativos),
      pendentes: Number(n.solicitacoes_pendentes)
    },
    equipe, solicitacoes, atividade, administrador: perfil[0] || null
  });
}));

// As duas modalidades compartilham limite e exclusão de exportação simultânea por
// escritório. O JSON é preparado em snapshot antes de iniciar a resposta.
const limiteExportacao = rateLimit({ windowMs: 60 * 60_000, limit: 3, standardHeaders: 'draft-7', legacyHeaders: false, message: { erro: 'Exportações muito frequentes. Aguarde antes de tentar novamente.' } });
const exportando=new Set<number>();
function exportar(comArquivos:boolean):RequestHandler{
 return asyncRoute(async(req,res)=>{
  const e=office(req);
  if(exportando.has(e))return res.status(409).json({erro:'Uma exportação deste escritório já está em andamento. Aguarde o download terminar.'});
  exportando.add(e);const controle=new AbortController();let preparado:ExportacaoPreparada|undefined;
  const abortar=()=>{if(!res.writableEnded)controle.abort();};
  req.once('aborted',abortar);res.once('close',abortar);
  try{
   preparado=await prepararExportacao(e,{comArquivos,signal:controle.signal});
   await auditar(req,comArquivos?'EXPORTAR_DADOS_ARQUIVOS':'EXPORTAR_DADOS','escritorios',e,{documentosIncluidos:preparado.arquivos.length,documentosIndisponiveis:preparado.manifesto.filter(m=>m.estado!=='incluido').length});
   controle.signal.throwIfAborted();
   const data=preparado.geradoEm.slice(0,10),extensao=comArquivos?'tar.gz':'json';
   res.setHeader('Content-Type',comArquivos?'application/gzip':'application/json; charset=utf-8');
   res.setHeader('Content-Disposition',`attachment; filename="lexmanager-exportacao-${e}-${data}.${extensao}"`);
   res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','no-store');
   res.setHeader('X-Lex-Export-Indisponiveis',String(preparado.manifesto.filter(m=>m.estado!=='incluido').length));
   if(comArquivos)await pipeline(streamTar(preparado,controle.signal),createGzip(),res,{signal:controle.signal});
   else{res.setHeader('Content-Length',String(preparado.tamanhoJson));await pipeline(createReadStream(preparado.json),res,{signal:controle.signal});}
  }catch(erro){
   if(res.headersSent||res.destroyed||controle.signal.aborted){if(!res.destroyed)res.destroy(erro instanceof Error?erro:undefined);return;}
   throw erro;
  }finally{
   req.removeListener('aborted',abortar);res.removeListener('close',abortar);
   try{await preparado?.limpar();}catch(erro){console.error('[EXPORTAÇÃO] Falha ao limpar arquivo temporário',{codigo:(erro as NodeJS.ErrnoException).code||'IO_ERROR'});}
   exportando.delete(e);
  }
 });
}
router.get('/exportar',limiteExportacao,exportar(false));
router.get('/exportar-arquivos',limiteExportacao,exportar(true));

const AtualizarEscritorio = z.object({nome: z.string().trim().min(3).max(180)}).strict();
router.patch('/escritorio', asyncRoute(async (req,res) => {
  const {nome} = AtualizarEscritorio.parse(req.body);
  const escritorioId = office(req), adminId = sessao(req).id;
  const c = await pool.getConnection();
  try {
    await c.beginTransaction();
    const [r] = await c.execute<any[]>('SELECT nome FROM escritorios WHERE id=? FOR UPDATE',[escritorioId]);
    if (!r.length) { await c.rollback(); return res.status(404).json({erro:'Escritório não encontrado'}); }
    const anterior = String(r[0].nome);
    if (anterior !== nome) {
      await c.execute('UPDATE escritorios SET nome=? WHERE id=?',[nome,escritorioId]);
      await c.execute(`INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes)
        VALUES(?,?,?,?,?,?)`,[escritorioId,adminId,'ATUALIZAR_ESCRITORIO','escritorios',escritorioId,JSON.stringify({nomeAnterior:anterior,nomeNovo:nome})]);
    }
    await c.commit();
    res.json({mensagem:'Dados do escritório atualizados',nome});
  } catch(err) { await c.rollback(); throw err; } finally { c.release(); }
}));

export default router;
