import {Router} from 'express';
import type {Request} from 'express';
import {z} from '../config/validacao.js';
import {rows,pool,sqlParams} from '../config/database.js';
import type {ResultSetHeader,PoolConnection} from 'mysql2/promise';
import {autenticar,permitir,sessao} from '../middleware/security.js';
import {asyncRoute,office,numeroId,existe,termo,escapeLike,RegraNegocioError,respostaInvalida,idConsulta,dataDia} from '../utils/common.js';
import {modules,prazoInput,lancamentoNovo,type Modulo} from './crud/modelos.js';

function join(m:Modulo){
 switch(m.table){
 case 'processos':return ' LEFT JOIN clientes c ON c.id=t.cliente_id AND c.escritorio_id=t.escritorio_id LEFT JOIN usuarios u ON u.id=t.responsavel_id AND u.escritorio_id=t.escritorio_id';
 case 'prazos':return ' LEFT JOIN processos p ON p.id=t.processo_id AND p.escritorio_id=t.escritorio_id LEFT JOIN usuarios u ON u.id=t.responsavel_id AND u.escritorio_id=t.escritorio_id';
 case 'tarefas':return ' LEFT JOIN usuarios u ON u.id=t.responsavel_id AND u.escritorio_id=t.escritorio_id';
 case 'agenda':return ' LEFT JOIN processos p ON p.id=t.processo_id AND p.escritorio_id=t.escritorio_id';
 case 'lancamentos':return ' LEFT JOIN clientes c ON c.id=t.cliente_id AND c.escritorio_id=t.escritorio_id';
 case 'apontamentos':return ' LEFT JOIN clientes c ON c.id=t.cliente_id AND c.escritorio_id=t.escritorio_id LEFT JOIN usuarios u ON u.id=t.usuario_id AND u.escritorio_id=t.escritorio_id LEFT JOIN processos p ON p.id=t.processo_id AND p.escritorio_id=t.escritorio_id';
 case 'contratos':return ' LEFT JOIN clientes c ON c.id=t.cliente_id AND c.escritorio_id=t.escritorio_id LEFT JOIN processos p ON p.id=t.processo_id AND p.escritorio_id=t.escritorio_id';
 case 'oportunidades':return ' LEFT JOIN clientes c ON c.id=t.cliente_id AND c.escritorio_id=t.escritorio_id LEFT JOIN usuarios u ON u.id=t.responsavel_id AND u.escritorio_id=t.escritorio_id';
 default:return '';
 }
}
function owner(m:Modulo,req:Request){return m.allowed?m.allowed.includes(sessao(req).papel):false;}
function access(m:Modulo,req:Request){
 const me=sessao(req),p=me.papel;
 if(p==='ADMIN')return {sql:'',params:[] as unknown[]};
 if(m.table==='processos')return p==='ESTAGIARIO'?{sql:' AND t.responsavel_id=?',params:[me.id]}:{sql:' AND (t.sigilo=0 OR t.responsavel_id=?)',params:[me.id]};
 if(m.table==='prazos'&&p==='ESTAGIARIO')return {sql:' AND EXISTS (SELECT 1 FROM processos scoped WHERE scoped.escritorio_id=t.escritorio_id AND scoped.id=t.processo_id AND (scoped.sigilo=0 OR scoped.responsavel_id=?) AND (t.responsavel_id=? OR scoped.responsavel_id=?))',params:[me.id,me.id,me.id]};
 if(m.table==='agenda'&&p==='ESTAGIARIO')return {sql:' AND EXISTS (SELECT 1 FROM processos scoped WHERE scoped.escritorio_id=t.escritorio_id AND scoped.id=t.processo_id AND scoped.responsavel_id=?)',params:[me.id]};
 if(m.table==='prazos'||m.table==='agenda')return {sql:` AND ${m.table==='agenda'&&p!=='ESTAGIARIO'? '(t.processo_id IS NULL OR ':'('}EXISTS (SELECT 1 FROM processos scoped WHERE scoped.escritorio_id=t.escritorio_id AND scoped.id=t.processo_id AND (scoped.sigilo=0 OR scoped.responsavel_id=?)) )`,params:[me.id]};
 if(m.table==='tarefas'&&p==='ESTAGIARIO')return {sql:' AND t.responsavel_id=?',params:[me.id]};
 // Horas: advogado e financeiro veem as de toda a equipe (sem expor processo sigiloso alheio); os demais, só as próprias.
 if(m.table==='apontamentos')return ['ADVOGADO','FINANCEIRO'].includes(p)
  ?{sql:' AND (t.processo_id IS NULL OR EXISTS (SELECT 1 FROM processos scoped WHERE scoped.escritorio_id=t.escritorio_id AND scoped.id=t.processo_id AND (scoped.sigilo=0 OR scoped.responsavel_id=?)))',params:[me.id]}
  :{sql:' AND t.usuario_id=?',params:[me.id]};
 // Contrato vinculado a processo sigiloso só aparece para o responsável (e para o administrador).
 if(m.table==='contratos')return {sql:' AND (t.processo_id IS NULL OR EXISTS (SELECT 1 FROM processos scoped WHERE scoped.escritorio_id=t.escritorio_id AND scoped.id=t.processo_id AND (scoped.sigilo=0 OR scoped.responsavel_id=?)))',params:[me.id]};
 return {sql:'',params:[] as unknown[]};
}
// Colunas novas do Financeiro (categoria, centro de custo, pago_em, contrato_id) vêm de
// database/migracao_honorarios_horas_crm_2026_11_23.sql. Antes dela, o Financeiro segue como era.
let financeiroNovo=false,financeiroConsultadoEm=0;
async function financeiroAtualizado(){
 if(financeiroNovo)return true;
 if(Date.now()-financeiroConsultadoEm<60_000)return false;
 financeiroConsultadoEm=Date.now();
 try{
  const r=await rows("SELECT COUNT(*) AS total FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='lancamentos' AND COLUMN_NAME IN ('categoria','centro_custo','pago_em','contrato_id')");
  financeiroNovo=Number(r[0]?.total)===4;
 }catch{financeiroNovo=false;}
 return financeiroNovo;
}
function semColunasNovas(item:Record<string,any>){delete item.categoria;delete item.centro_custo;delete item.pago_em;}
// Data de pagamento: definida ao marcar como pago (hoje, se não informada) e apagada ao voltar a pendente.
function hojeLocal(){return new Date().toLocaleDateString('sv-SE');}
function ajustarPagamento(item:Record<string,any>){
 if(item.status!=='PAGO')item.pago_em=null;
 else if(!item.pago_em)item.pago_em=hojeLocal();
 else if(item.pago_em>hojeLocal())throw new RegraNegocioError('A data do pagamento não pode estar no futuro.',400);
}
// Mesmo dia N meses depois; em mês mais curto, o último dia do mês (31/01 → 28/02).
export function somarMeses(dataIso:string,meses:number){
 const [a,mes,dia]=dataIso.split('-').map(Number);
 const ultimo=new Date(Date.UTC(a,mes-1+meses+1,0)).getUTCDate();
 return new Date(Date.UTC(a,mes-1+meses,Math.min(dia,ultimo))).toISOString().slice(0,10);
}
function writeAccess(m:Modulo,req:Request){
 const scope=access(m,req);
 // Ver um prazo do próprio processo não autoriza o estagiário a assumir ou
 // concluir um prazo atribuído a outra pessoa. A restrição vale no UPDATE.
 if(m.table==='prazos'&&sessao(req).papel==='ESTAGIARIO'){
  scope.sql+=' AND t.responsavel_id=?';scope.params.push(sessao(req).id);
 }
 // Horas: só o administrador altera ou exclui lançamentos de outra pessoa.
 if(m.table==='apontamentos'&&sessao(req).papel!=='ADMIN'&&!scope.sql.includes('t.usuario_id=?')){
  scope.sql+=' AND t.usuario_id=?';scope.params.push(sessao(req).id);
 }
 return scope;
}
async function podeUsarProcesso(req:Request,processoId:number|null){
 if(processoId==null)return true;
 const scope=access({table:'processos'} as Modulo,req);
 const a=await rows(`SELECT t.id FROM processos t WHERE t.escritorio_id=? AND t.id=?${scope.sql} LIMIT 1`,[office(req),processoId,...scope.params]);return !!a.length;
}
async function podeVincularProcesso(req:Request,m:Modulo,processoId:number|null){
 if(processoId==null)return true;
 if(m.table==='prazos'&&sessao(req).papel==='ESTAGIARIO'){
  const u=sessao(req);
  const a=await rows('SELECT id FROM processos WHERE escritorio_id=? AND id=? AND (sigilo=0 OR responsavel_id=?) LIMIT 1',[u.escritorioId,processoId,u.id]);
  return !!a.length;
 }
 return podeUsarProcesso(req,processoId);
}
async function responsavelJuridicoValido(req:Request,responsavelId:number){
 const u=sessao(req);
 const r=await rows("SELECT id FROM usuarios WHERE escritorio_id=? AND id=? AND ativo=1 AND papel IN ('ADMIN','ADVOGADO','ESTAGIARIO') LIMIT 1",[u.escritorioId,responsavelId]);
 return !!r.length;
}
// Limite de processos ATIVOS do plano (NULL = sem limite). Executado dentro da transação de gravação,
// após travar a linha do escritório: duas criações simultâneas não ultrapassam o limite.
function verificarLimiteProcessos(req:Request,pidAtual:number|null){
 const officeId=office(req);
 return async(c:PoolConnection)=>{
  if(pidAtual!=null){
   const [atual]=await c.execute<any[]>('SELECT situacao FROM processos WHERE escritorio_id=? AND id=?',[officeId,pidAtual]);
   if(atual.length&&atual[0].situacao==='ATIVO')return; // já contava como ativo
  }
  const [p]=await c.execute<any[]>('SELECT p.max_processos_ativos FROM assinaturas a JOIN planos p ON p.id=a.plano_id WHERE a.escritorio_id=? ORDER BY a.id DESC LIMIT 1',[officeId]);
  if(!p.length||p[0].max_processos_ativos==null)return;
  const [t]=await c.execute<any[]>("SELECT COUNT(*) total FROM processos WHERE escritorio_id=? AND situacao='ATIVO' AND id<>?",[officeId,pidAtual??0]);
  if(Number(t[0].total)>=Number(p[0].max_processos_ativos))throw new RegraNegocioError('Limite de processos ativos do plano atingido. Encerre ou arquive processos, ou altere o plano.',409);
 };
}
// CPF/CNPJ repetido: mensagem clara em vez do genérico "registro duplicado". O índice único
// também vale para clientes desativados, que não aparecem na lista.
async function documentoEmUso(req:Request,documento:string,ignorarId:number|null){
 const r=await rows(`SELECT nome,ativo,tipo FROM clientes WHERE escritorio_id=? AND documento=?${ignorarId?' AND id<>?':''} LIMIT 1`,[office(req),documento,...(ignorarId?[ignorarId]:[])]);
 if(!r.length)return null;
 const doc=r[0].tipo==='PJ'?'CNPJ':'CPF';
 return r[0].ativo?`Já existe um cliente com este ${doc}: ${r[0].nome}.`
  :`Este ${doc} pertence a um cliente desativado (${r[0].nome}). Use a aba Desativados em Clientes para reativar o cadastro.`;
}
function canWrite(m:Modulo,req:Request){
 const p=sessao(req).papel;
 if(m.table==='prazos')return ['ADMIN','ADVOGADO','ESTAGIARIO'].includes(p);
 if(m.table==='tarefas')return ['ADMIN','ADVOGADO','ESTAGIARIO','SECRETARIA'].includes(p);
 return (m.canWrite||['ADMIN','ADVOGADO','SECRETARIA']).includes(p);
}

async function gravarAuditado(req:Request,query:string,params:unknown[],acao:string,tabela:string,entidadeId:number|null=null,verificar?:(c:PoolConnection)=>Promise<void>){
 const c=await pool.getConnection();try{await c.beginTransaction();
  if(verificar){await c.execute('SELECT id FROM escritorios WHERE id=? FOR UPDATE',[office(req)]);await verificar(c);}
  const [r]=await c.execute<ResultSetHeader>(query,sqlParams(params));
  if(r.affectedRows){await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[office(req),sessao(req).id,acao,tabela,entidadeId??r.insertId,'{}']);}
  await c.commit();return r;
 }catch(err){await c.rollback();throw err;}finally{c.release();}
}
const SITUACOES:Record<string,string[]>={
 processos:['ATIVO','SUSPENSO','ENCERRADO','ARQUIVADO'],prazos:['ABERTO','CONCLUIDO','CANCELADO','VENCIDO'],tarefas:['A_FAZER','EM_ANDAMENTO','CONCLUIDA','VENCIDO'],
 // VENCIDO não é uma coluna: é o lançamento PENDENTE com vencimento anterior a hoje.
 lancamentos:['PENDENTE','PAGO','VENCIDO'],
 // Filtros calculados: contratos que vencem em 30 dias e períodos das horas.
 contratos:['VIGENTE','ENCERRADO','CANCELADO','A_VENCER'],
 apontamentos:['HOJE','SEMANA','MES','FATURAVEL'],
 oportunidades:['PROSPECCAO','PROPOSTA','NEGOCIACAO','GANHA','PERDIDA','ABERTAS']
};
const router=Router();router.use(autenticar,permitir('ADMIN','ADVOGADO','ESTAGIARIO','FINANCEIRO','SECRETARIA'));
// Listas curtas (id e nome) para os campos de seleção: qualquer colaborador vincula um cliente ou
// colega às horas e ao funil sem receber a ficha completa (CPF, contatos, observações).
const OPCOES:Record<string,string>={
 clientes:'SELECT id,nome FROM clientes WHERE escritorio_id=? AND ativo=1 ORDER BY nome LIMIT 2000',
 usuarios:"SELECT id,nome,papel FROM usuarios WHERE escritorio_id=? AND ativo=1 AND papel<>'CLIENTE' ORDER BY nome LIMIT 2000"
};
router.get('/opcoes/:tipo',asyncRoute(async(req,res)=>{
 const sql=OPCOES[String(req.params.tipo)];
 if(!sql)return res.status(404).json({erro:'Lista não encontrada'});
 res.json(await rows(sql,[office(req)]));
}));
for(const [nome,m] of Object.entries(modules)){
 const r=Router();
 r.get('/',asyncRoute(async(req,res)=>{
  if(!owner(m,req))return res.status(403).json({erro:'Sem permissão'});
  if(m.table==='lancamentos'&&req.query.contrato)await financeiroAtualizado();
  const search=termo(req), pattern=`${escapeLike(search)}%`, columns=m.search.split(' OR ').length;
  let where='t.escritorio_id=?';const params:unknown[]=[office(req)];
  if(m.table==='clientes'){
   const situacao=String(req.query.situacao||'ATIVO');
   if(situacao!=='TODOS'){where+=' AND t.ativo=?';params.push(situacao==='INATIVO'?0:1);}
  }
  const scope=access(m,req);where+=scope.sql;params.push(...scope.params);
  // As fichas consultam apenas seus vínculos; a restrição de acesso permanece
  // na mesma consulta e o identificador nunca é interpolado no SQL.
  if(m.table==='processos'){
   const cliente=idConsulta.parse(req.query.cliente);
   if(cliente!==undefined){where+=' AND t.cliente_id=?';params.push(cliente);}
  }
  if(m.table==='prazos'||m.table==='agenda'){
   const processo=idConsulta.parse(req.query.processo);
   if(processo!==undefined){where+=' AND t.processo_id=?';params.push(processo);}
  }
  if(m.table==='lancamentos'){
   const contrato=idConsulta.parse(req.query.contrato);
   if(contrato!==undefined&&financeiroNovo){where+=' AND t.contrato_id=?';params.push(contrato);}
  }
  if(search){where+=` AND (${m.search})`;for(let i=0;i<columns;i++)params.push(pattern);}
  const antes=Number.parseInt(String(req.query.antes||'0'),10);
  if(antes>0){where+=' AND t.id < ?';params.push(antes);}
  // Filtro das abas por situação: só valores conhecidos de cada tabela.
  const situacao=String(req.query.situacao||'');
  if(situacao&&SITUACOES[m.table]?.includes(situacao)){
   if(m.table==='prazos'&&situacao==='VENCIDO')where+=" AND t.situacao='ABERTO' AND t.data_final<NOW()";
   else if(m.table==='tarefas'&&situacao==='VENCIDO')where+=" AND t.situacao<>'CONCLUIDA' AND t.data_entrega<NOW()";
   else if(m.table==='contratos'&&situacao==='A_VENCER')where+=" AND t.situacao='VIGENTE' AND t.fim IS NOT NULL AND t.fim BETWEEN CURDATE() AND DATE_ADD(CURDATE(),INTERVAL 30 DAY)";
   else if(m.table==='oportunidades'&&situacao==='ABERTAS')where+=" AND t.situacao IN ('PROSPECCAO','PROPOSTA','NEGOCIACAO')";
   else if(m.table==='apontamentos'){
    if(situacao==='HOJE')where+=' AND t.data=CURDATE()';
    else if(situacao==='SEMANA')where+=' AND t.data>=DATE_SUB(CURDATE(),INTERVAL WEEKDAY(CURDATE()) DAY)';
    else if(situacao==='MES')where+=" AND t.data>=DATE_FORMAT(CURDATE(),'%Y-%m-01')";
    else where+=' AND t.faturavel=1';
   }
   else if(m.table!=='lancamentos'){where+=' AND t.situacao=?';params.push(situacao);}
   else if(situacao==='VENCIDO')where+=" AND t.status='PENDENTE' AND t.vencimento<CURDATE()";
   else{where+=' AND t.status=?';params.push(situacao);}
  }
  const list=await rows(`SELECT ${m.select} FROM ${m.table} t ${join(m)} WHERE ${where} ORDER BY t.id DESC LIMIT ?`,[...params,50]);
  res.json(list);
 }));
 if(m.table==='lancamentos'){
  // O perfil Financeiro não lê a carteira de clientes (CPF, contatos, observações). Para vincular
  // um lançamento, recebe só id e nome dos clientes ativos. Registrada antes de /:id.
  r.get('/clientes',asyncRoute(async(req,res)=>{
   if(!owner(m,req))return res.status(403).json({erro:'Sem permissão'});
   res.json(await rows('SELECT id,nome FROM clientes WHERE escritorio_id=? AND ativo=1 ORDER BY nome LIMIT 2000',[office(req)]));
  }));
  // Totais do topo da tela. "Recebido no mês" usa a data do pagamento (ou o vencimento, nos lançamentos antigos sem data).
  r.get('/resumo',asyncRoute(async(req,res)=>{
   if(!owner(m,req))return res.status(403).json({erro:'Sem permissão'});
   const dia=(await financeiroAtualizado())?'COALESCE(pago_em,vencimento)':'vencimento';
   const [t]=await rows(`SELECT
     COALESCE(SUM(CASE WHEN tipo='RECEITA' AND status='PENDENTE' THEN valor END),0) aReceber,
     COALESCE(SUM(CASE WHEN tipo='RECEITA' AND status='PENDENTE' AND vencimento<CURDATE() THEN valor END),0) vencido,
     COUNT(CASE WHEN tipo='RECEITA' AND status='PENDENTE' AND vencimento<CURDATE() THEN 1 END) qtdReceitasVencidas,
     COUNT(CASE WHEN status='PENDENTE' AND vencimento<CURDATE() THEN 1 END) qtdVencidos,
     COALESCE(SUM(CASE WHEN tipo='RECEITA' AND status='PAGO' AND ${dia}>=DATE_FORMAT(CURDATE(),'%Y-%m-01') AND ${dia}<DATE_ADD(DATE_FORMAT(CURDATE(),'%Y-%m-01'),INTERVAL 1 MONTH) THEN valor END),0) recebidoMes,
     COALESCE(SUM(CASE WHEN tipo='DESPESA' AND status='PENDENTE' THEN valor END),0) aPagar
    FROM lancamentos WHERE escritorio_id=?`,[office(req)]);
   res.json({aReceber:Number(t.aReceber),vencido:Number(t.vencido),qtdReceitasVencidas:Number(t.qtdReceitasVencidas),qtdVencidos:Number(t.qtdVencidos),recebidoMes:Number(t.recebidoMes),aPagar:Number(t.aPagar)});
  }));
 }
 r.get('/:id',asyncRoute(async(req,res)=>{
  if(!owner(m,req))return res.status(403).json({erro:'Sem permissão'});
  // Cliente desativado deixa de ser consultável também por id (mesma regra da listagem).
  const scope=access(m,req);const list=await rows(`SELECT ${m.select} FROM ${m.table} t ${join(m)} WHERE t.escritorio_id=? AND t.id=? ${scope.sql}${m.table==='clientes'?' AND t.ativo=1':''} LIMIT 1`,[office(req),numeroId(req),...scope.params]);
  if(!list.length)return res.status(404).json({erro:'Registro não encontrado'});res.json(list[0]);
 }));
 if(m.table==='prazos')r.get('/:id/historico',asyncRoute(async(req,res)=>{
  if(!owner(m,req))return res.status(403).json({erro:'Sem permissão'});
  const pid=numeroId(req),scope=access(m,req);
  const visivel=await rows(`SELECT t.id FROM prazos t WHERE t.escritorio_id=? AND t.id=? ${scope.sql} LIMIT 1`,[office(req),pid,...scope.params]);
  if(!visivel.length)return res.status(404).json({erro:'Prazo não encontrado'});
  const historico=await rows('SELECT h.data_anterior,h.data_nova,h.justificativa,h.criado_em,u.nome usuario_nome FROM historico_prazos h LEFT JOIN usuarios u ON u.escritorio_id=h.escritorio_id AND u.id=h.usuario_id WHERE h.escritorio_id=? AND h.prazo_id=? ORDER BY h.id DESC LIMIT 100',[office(req),pid]);
  res.json(historico);
 }));
 r.post('/',asyncRoute(async(req,res)=>{
  if(!canWrite(m,req))return res.status(403).json({erro:'Sem permissão'});
  const item=(m.table==='prazos'?prazoInput:m.table==='lancamentos'?lancamentoNovo:m.schema).parse(req.body) as Record<string,any>;
  delete item.justificativa;
  const repetir=Number(item.repetir_meses||1);delete item.repetir_meses;
  if(m.table==='apontamentos'&&sessao(req).papel!=='ADMIN'&&Number(item.usuario_id)!==sessao(req).id)return res.status(403).json({erro:'Lance as horas em seu próprio nome. O administrador lança para outras pessoas.'});
  if((m.table==='processos'&&item.sigilo&&sessao(req).papel==='SECRETARIA') || (m.table==='processos'&&sessao(req).papel==='ESTAGIARIO'))return res.status(403).json({erro:'Acesso restrito'});
  if(['ESTAGIARIO'].includes(sessao(req).papel)&&((m.table==='prazos'||m.table==='tarefas')&&item.responsavel_id!==sessao(req).id))return res.status(403).json({erro:'Estagiários só podem criar itens atribuídos a si mesmos'});
  if((m.table==='processos'||m.table==='prazos')&&!(await responsavelJuridicoValido(req,item.responsavel_id)))return res.status(400).json({erro:'Responsável deve ser um usuário jurídico ativo do escritório'});
  if(item.processo_id && !(await podeVincularProcesso(req,m,item.processo_id)))return res.status(403).json({erro:'Processo não autorizado'});
  for(const ref of m.refs||[])if(!(await existe(ref.table,office(req),item[ref.field])))return respostaInvalida(res);
  if(m.table==='lancamentos' && item.compartilhar_cliente && !item.cliente_id) return res.status(400).json({erro:'Selecione um cliente para compartilhar a cobrança'});
  if(m.table==='agenda' && item.compartilhar_cliente && !item.processo_id) return res.status(400).json({erro:'Selecione um processo para compartilhar um compromisso'});
  if(m.table==='clientes'){const conflito=await documentoEmUso(req,item.documento,null);if(conflito)return res.status(409).json({erro:conflito});}
  if(m.table==='lancamentos'){ajustarPagamento(item);if(!(await financeiroAtualizado()))semColunasNovas(item);}
  // Lançamento repetido: o mesmo valor nos meses seguintes, todos pendentes a partir do segundo.
  if(m.table==='lancamentos'&&repetir>1){
   const c=await pool.getConnection();const ids:number[]=[];
   try{await c.beginTransaction();
    for(let i=0;i<repetir;i++){
     const linha:Record<string,any>={...item,vencimento:somarMeses(item.vencimento,i),descricao:`${String(item.descricao).slice(0,170)} (${i+1}/${repetir})`,...(i>0?{status:'PENDENTE',pago_em:null}:{})};
     const cols=Object.keys(linha);
     const [r]=await c.execute<ResultSetHeader>(`INSERT INTO lancamentos(escritorio_id,${cols.join(',')}) VALUES (?,${cols.map(()=>'?').join(',')})`,sqlParams([office(req),...cols.map(k=>linha[k])]));ids.push(r.insertId);
    }
    await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[office(req),sessao(req).id,'CRIAR','lancamentos',ids[0],JSON.stringify({repetido:repetir})]);
    await c.commit();
   }catch(e){await c.rollback();throw e;}finally{c.release();}
   return res.status(201).json({id:ids[0],mensagem:`${repetir} lançamentos criados, um por mês`});
  }
  const campos=Object.keys(item);const ret=await gravarAuditado(req,`INSERT INTO ${m.table}(escritorio_id,${campos.join(',')}) VALUES (?,${campos.map(()=>'?').join(',')})`,[office(req),...campos.map(c=>item[c])],'CRIAR',m.table,null,m.table==='processos'&&item.situacao==='ATIVO'?verificarLimiteProcessos(req,null):undefined);res.status(201).json({id:ret.insertId,mensagem:'Registro criado'});
 }));
 r.put('/:id',asyncRoute(async(req,res)=>{
  if(!canWrite(m,req))return res.status(403).json({erro:'Sem permissão'});
  const item=(m.table==='prazos'?prazoInput:m.schema).parse(req.body) as Record<string,any>;
  const justificativa=typeof item.justificativa==='string'?item.justificativa.trim():'';
  delete item.justificativa;
  if(m.table==='lancamentos'){ajustarPagamento(item);if(!(await financeiroAtualizado()))semColunasNovas(item);}
  if(m.table==='apontamentos'&&sessao(req).papel!=='ADMIN'&&Number(item.usuario_id)!==sessao(req).id)return res.status(403).json({erro:'Lance as horas em seu próprio nome. O administrador lança para outras pessoas.'});
  if((m.table==='processos'&&item.sigilo&&sessao(req).papel==='SECRETARIA') || (m.table==='processos'&&sessao(req).papel==='ESTAGIARIO'))return res.status(403).json({erro:'Acesso restrito'});
  if(['ESTAGIARIO'].includes(sessao(req).papel)&&((m.table==='prazos'||m.table==='tarefas')&&item.responsavel_id!==sessao(req).id))return res.status(403).json({erro:'Estagiários só podem editar itens atribuídos a si mesmos'});
  if((m.table==='processos'||m.table==='prazos')&&!(await responsavelJuridicoValido(req,item.responsavel_id)))return res.status(400).json({erro:'Responsável deve ser um usuário jurídico ativo do escritório'});
  if(item.processo_id && !(await podeVincularProcesso(req,m,item.processo_id)))return res.status(403).json({erro:'Processo não autorizado'});
  for(const ref of m.refs||[])if(!(await existe(ref.table,office(req),item[ref.field])))return respostaInvalida(res);
  if(m.table==='lancamentos' && item.compartilhar_cliente && !item.cliente_id) return res.status(400).json({erro:'Selecione um cliente para compartilhar a cobrança'});
  if(m.table==='agenda' && item.compartilhar_cliente && !item.processo_id) return res.status(400).json({erro:'Selecione um processo para compartilhar um compromisso'});
  if(m.table==='clientes'){const conflito=await documentoEmUso(req,item.documento,numeroId(req));if(conflito)return res.status(409).json({erro:conflito});}
  const campos=Object.keys(item);const scope=writeAccess(m,req);const pid=numeroId(req);

  if(m.table==='prazos'){
   const c=await pool.getConnection();
   let mudouData=false;
   try{await c.beginTransaction();
    // Lock before comparing, so concurrent edits cannot overwrite the deadline
    // while recording a history entry based on a stale value.
    const [anterior]=await c.execute<any[]>(`SELECT t.data_final FROM prazos t WHERE t.escritorio_id=? AND t.id=? ${scope.sql} FOR UPDATE`,sqlParams([office(req),pid,...scope.params]));
    if(!anterior.length){await c.rollback();return res.status(404).json({erro:'Prazo não encontrado'});}
    const dataAnterior=String(anterior[0].data_final).slice(0,19),dataNova=String(item.data_final).slice(0,19);mudouData=dataAnterior!==dataNova;
    if(mudouData&&!justificativa){await c.rollback();return res.status(400).json({erro:'Informe a justificativa para alterar a data do prazo'});}
    await c.execute(`UPDATE prazos t SET ${campos.map(k=>`${k}=?`).join(',')} WHERE t.escritorio_id=? AND t.id=? ${scope.sql}`,[...campos.map(k=>item[k]),office(req),pid,...scope.params]);
    if(mudouData)await c.execute('INSERT INTO historico_prazos(escritorio_id,prazo_id,usuario_id,data_anterior,data_nova,justificativa) VALUES(?,?,?,?,?,?)',[office(req),pid,sessao(req).id,anterior[0].data_final,item.data_final,justificativa]);
    await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[office(req),sessao(req).id,'ATUALIZAR','prazos',pid,JSON.stringify(mudouData?{dataAnterior:anterior[0].data_final,dataNova:item.data_final,justificativa}:{})]);
    await c.commit();
   }catch(e){await c.rollback();throw e;}finally{c.release();}
   return res.json({mensagem:'Prazo atualizado'+(mudouData?' e alteração registrada no histórico':'')});
  }
  // Cadastro de cliente desativado não pode ser alterado pela API (RN-016/RN-017).
  const ret=await gravarAuditado(req,`UPDATE ${m.table} t SET ${campos.map(c=>`${c}=?`).join(',')} WHERE t.escritorio_id=? AND t.id=? ${scope.sql}${m.table==='clientes'?' AND t.ativo=1':''}`,[...campos.map(c=>item[c]),office(req),pid,...scope.params],'ATUALIZAR',m.table,pid,m.table==='processos'&&item.situacao==='ATIVO'?verificarLimiteProcessos(req,pid):undefined);
  if(!ret.affectedRows)return res.status(404).json({erro:'Registro não encontrado'});
  res.json({mensagem:'Registro atualizado'});
 }));
 if(m.status)r.patch('/:id/status',asyncRoute(async(req,res)=>{
  if(!canWrite(m,req))return res.status(403).json({erro:'Sem permissão'});
  const {status,pago_em}=z.object({status:z.enum(m.status as [string,...string[]]),pago_em:z.union([dataDia,z.literal(''),z.null()]).optional().transform(v=>v||null)}).parse(req.body);
  if(m.table==='lancamentos'){
   const pag:Record<string,any>={status,pago_em};ajustarPagamento(pag);
   const scopeL=writeAccess(m,req),novo=await financeiroAtualizado();
   const retL=await gravarAuditado(req,`UPDATE lancamentos t SET status=?${novo?',pago_em=?':''} WHERE t.escritorio_id=? AND t.id=? ${scopeL.sql}`,[status,...(novo?[pag.pago_em]:[]),office(req),numeroId(req),...scopeL.params],'ALTERAR_STATUS',m.table,numeroId(req));
   if(!retL.affectedRows)return res.status(404).json({erro:'Registro não encontrado'});
   return res.json({mensagem:status==='PAGO'?'Pagamento registrado':'Lançamento voltou a pendente'});
  }
  const coluna='situacao';
  const scope=writeAccess(m,req);const ret=await gravarAuditado(req,`UPDATE ${m.table} t SET ${coluna}=? WHERE t.escritorio_id=? AND t.id=? ${scope.sql}`,[status,office(req),numeroId(req),...scope.params],'ALTERAR_STATUS',m.table,numeroId(req));
  if(!ret.affectedRows)return res.status(404).json({erro:'Registro não encontrado'});
  res.json({mensagem:'Situação atualizada'});
 }));
 // Exclusão definitiva, só para os perfis do módulo e dentro do escopo de gravação.
 // As parcelas de um contrato apagado continuam no Financeiro, só sem o vínculo.
 if(m.excluir&&!m.softDelete)r.delete('/:id',asyncRoute(async(req,res)=>{
  if(!owner(m,req)||!m.excluir!.includes(sessao(req).papel))return res.status(403).json({erro:'Sem permissão para excluir'});
  const pid=numeroId(req),scope=writeAccess(m,req);
  const c=await pool.getConnection();
  try{await c.beginTransaction();
   const [alvo]=await c.execute<any[]>(`SELECT t.* FROM ${m.table} t WHERE t.escritorio_id=? AND t.id=? ${scope.sql} FOR UPDATE`,sqlParams([office(req),pid,...scope.params]));
   if(!alvo.length){await c.rollback();return res.status(404).json({erro:'Registro não encontrado'});}
   if(m.table==='contratos')await c.execute('UPDATE lancamentos SET contrato_id=NULL WHERE escritorio_id=? AND contrato_id=?',[office(req),pid]);
   if(m.table==='oportunidades')await c.execute('UPDATE contratos SET oportunidade_id=NULL WHERE escritorio_id=? AND oportunidade_id=?',[office(req),pid]);
   await c.execute(`DELETE FROM ${m.table} WHERE escritorio_id=? AND id=?`,[office(req),pid]);
   // A auditoria guarda só o rótulo do registro, não a cópia dos dados apagados.
   const a=alvo[0],rotuloAud=String(a.titulo??a.descricao??'').slice(0,190);
   await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[office(req),sessao(req).id,'EXCLUIR',m.table,pid,JSON.stringify({rotulo:rotuloAud})]);
   await c.commit();
  }catch(e){await c.rollback();throw e;}finally{c.release();}
  res.json({mensagem:'Registro excluído'});
 }));
 // ---- Funil comercial: oportunidade ganha vira contrato de honorários (uma vez por oportunidade) ----
 if(m.table==='oportunidades')r.post('/:id/contrato',asyncRoute(async(req,res)=>{
  if(!['ADMIN','ADVOGADO'].includes(sessao(req).papel))return res.status(403).json({erro:'Somente advogado ou administrador geram o contrato de honorários'});
  const d=z.object({tipo:z.enum(['FIXO','MENSAL','EXITO','MISTO','OUTRO']).optional().default('FIXO'),inicio:dataDia,fim:z.union([dataDia,z.literal(''),z.null()]).optional().transform(v=>v||null),numero:z.union([z.string().trim().max(60),z.null()]).optional().transform(v=>v||null)}).strict()
   .refine(x=>!x.fim||x.fim>=x.inicio,{message:'Fim anterior ao início',path:['fim']}).parse(req.body);
  const pid=numeroId(req),c=await pool.getConnection();let contratoId=0;
  try{await c.beginTransaction();
   const [op]=await c.execute<any[]>('SELECT id,titulo,cliente_id,contato,valor,situacao,observacoes FROM oportunidades WHERE escritorio_id=? AND id=? FOR UPDATE',[office(req),pid]);
   if(!op.length){await c.rollback();return res.status(404).json({erro:'Oportunidade não encontrada'});}
   if(op[0].situacao!=='GANHA'){await c.rollback();return res.status(409).json({erro:'Marque a oportunidade como ganha antes de gerar o contrato'});}
   if(!op[0].cliente_id){await c.rollback();return res.status(400).json({erro:'Vincule um cliente à oportunidade antes de gerar o contrato (cadastre-o em Clientes, se ainda não existir)',codigo:'SEM_CLIENTE'});}
   const [cli]=await c.execute<any[]>('SELECT id FROM clientes WHERE escritorio_id=? AND id=? AND ativo=1',[office(req),op[0].cliente_id]);
   if(!cli.length){await c.rollback();return res.status(400).json({erro:'O cliente desta oportunidade está desativado. Reative o cadastro ou vincule outro cliente.'});}
   const [ja]=await c.execute<any[]>('SELECT id FROM contratos WHERE escritorio_id=? AND oportunidade_id=? LIMIT 1',[office(req),pid]);
   if(ja.length){await c.rollback();return res.status(409).json({erro:'Esta oportunidade já gerou um contrato',codigo:'CONTRATO_EXISTENTE',contratoId:ja[0].id});}
   const origem=`Gerado da oportunidade #${pid} do funil comercial${op[0].contato?` (contato: ${op[0].contato})`:''}.`;
   const observacoes=(op[0].observacoes?op[0].observacoes+'\n\n'+origem:origem).slice(0,3000);
   const [ins]=await c.execute<ResultSetHeader>("INSERT INTO contratos(escritorio_id,titulo,numero,tipo,cliente_id,valor,inicio,fim,situacao,observacoes,oportunidade_id) VALUES(?,?,?,?,?,?,?,?,'VIGENTE',?,?)",
    sqlParams([office(req),op[0].titulo,d.numero,d.tipo,op[0].cliente_id,op[0].valor,d.inicio,d.fim,observacoes,pid]));
   contratoId=ins.insertId;
   await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[office(req),sessao(req).id,'GERAR_CONTRATO','oportunidades',pid,JSON.stringify({contratoId})]);
   await c.commit();
  }catch(e){await c.rollback();throw e;}finally{c.release();}
  res.status(201).json({id:contratoId,mensagem:'Contrato de honorários gerado e vigente'});
 }));
 // ---- Contrato de honorários: gera as parcelas no Financeiro (contas a receber) ----
 if(m.table==='contratos')r.post('/:id/parcelas',asyncRoute(async(req,res)=>{
  if(!['ADMIN','FINANCEIRO'].includes(sessao(req).papel))return res.status(403).json({erro:'Somente o financeiro ou o administrador geram parcelas'});
  const p=z.object({parcelas:z.coerce.number().int().min(1).max(120),primeiro_vencimento:dataDia,valor_parcela:z.coerce.number().positive().max(9999999999.99).multipleOf(0.01,'Informe o valor com no máximo duas casas decimais'),
   compartilhar_cliente:z.coerce.number().int().min(0).max(1).optional().default(0),confirmar_novas:z.boolean().optional().default(false)}).strict().parse(req.body);
  const pid=numeroId(req),c=await pool.getConnection();
  try{await c.beginTransaction();
   const [ct]=await c.execute<any[]>('SELECT id,titulo,cliente_id,situacao FROM contratos WHERE escritorio_id=? AND id=? FOR UPDATE',[office(req),pid]);
   if(!ct.length){await c.rollback();return res.status(404).json({erro:'Contrato não encontrado'});}
   if(ct[0].situacao!=='VIGENTE'){await c.rollback();return res.status(409).json({erro:'Só contratos vigentes geram parcelas'});}
   const [ja]=await c.execute<any[]>('SELECT COUNT(*) total FROM lancamentos WHERE escritorio_id=? AND contrato_id=?',[office(req),pid]);
   if(Number(ja[0].total)&&!p.confirmar_novas){await c.rollback();return res.status(409).json({erro:`Este contrato já tem ${ja[0].total} parcela(s) no financeiro. Confirme para gerar mais.`,codigo:'PARCELAS_EXISTENTES'});}
   for(let i=0;i<p.parcelas;i++){
    const descricao=`${String(ct[0].titulo).slice(0,160)} — parcela ${i+1}/${p.parcelas}`;
    await c.execute("INSERT INTO lancamentos(escritorio_id,descricao,categoria,tipo,valor,vencimento,status,cliente_id,contrato_id,compartilhar_cliente) VALUES(?,?,'Honorários','RECEITA',?,?,'PENDENTE',?,?,?)",sqlParams([office(req),descricao,p.valor_parcela,somarMeses(p.primeiro_vencimento,i),ct[0].cliente_id,pid,p.compartilhar_cliente]));
   }
   await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[office(req),sessao(req).id,'GERAR_PARCELAS','contratos',pid,JSON.stringify({parcelas:p.parcelas,valor:p.valor_parcela})]);
   await c.commit();
  }catch(e){await c.rollback();throw e;}finally{c.release();}
  res.status(201).json({mensagem:`${p.parcelas} parcela(s) lançada(s) no financeiro como honorários a receber`});
 }));
 if(m.softDelete)r.patch('/:id/reativar',asyncRoute(async(req,res)=>{
  if(!canWrite(m,req))return res.status(403).json({erro:'Sem permissão'});
  const ret=await gravarAuditado(req,'UPDATE clientes SET ativo=1 WHERE escritorio_id=? AND id=? AND ativo=0',[office(req),numeroId(req)],'REATIVAR','clientes',numeroId(req));
  if(!ret.affectedRows)return res.status(404).json({erro:'Cliente desativado não encontrado'});
  // Conta do portal e convites continuam revogados. O ADMIN decide se convida
  // o cliente novamente; restaurar o cadastro não restaura credenciais antigas.
  res.json({mensagem:'Cliente reativado. O acesso ao portal precisa de um novo convite.'});
 }));
 if(m.softDelete)r.delete('/:id',asyncRoute(async(req,res)=>{
  if(!canWrite(m,req))return res.status(403).json({erro:'Sem permissão'});
  const c=await pool.getConnection();
  try{await c.beginTransaction();
   const [ret]=await c.execute<ResultSetHeader>('UPDATE clientes SET ativo=0 WHERE escritorio_id=? AND id=? AND ativo=1',[office(req),numeroId(req)]);
   if(!ret.affectedRows){await c.rollback();return res.status(404).json({erro:'Registro não encontrado'});}
   await c.execute("UPDATE usuarios SET ativo=0,sessao_versao=sessao_versao+1 WHERE escritorio_id=? AND cliente_id=? AND papel='CLIENTE'",[office(req),numeroId(req)]);
   await c.execute('UPDATE convites_clientes SET revogado_em=NOW() WHERE escritorio_id=? AND cliente_id=? AND utilizado_em IS NULL AND revogado_em IS NULL',[office(req),numeroId(req)]);
   await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[office(req),sessao(req).id,'DESATIVAR','clientes',numeroId(req),'{}']);
   await c.commit();
  }catch(e){await c.rollback();throw e;}finally{c.release();}
  res.json({mensagem:'Cliente desativado'});
 }));
 router.use(`/${nome}`,r);
}
export default router;
