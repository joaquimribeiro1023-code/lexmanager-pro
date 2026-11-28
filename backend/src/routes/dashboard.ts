import {Router} from 'express';
import {rows} from '../config/database.js';
import {autenticar,permitir,sessao} from '../middleware/security.js';
import {asyncRoute,office} from '../utils/common.js';
const router=Router();router.use(autenticar,permitir('ADMIN','ADVOGADO'));
router.get('/',asyncRoute(async(req,res)=>{
 const e=office(req),s=sessao(req),admin=s.papel==='ADMIN',adminFlag=admin?1:0;
 // Uma consulta para os contadores; as listagens permanecem limitadas.
 const [indicador,agenda,recentes,status,proximosPrazos,workflow,processosMensais]=await Promise.all([
  rows(`SELECT
    (SELECT COUNT(*) FROM clientes WHERE escritorio_id=? AND ativo=1) clientes,
    (SELECT COUNT(*) FROM processos WHERE escritorio_id=? AND situacao='ATIVO' AND (sigilo=0 OR responsavel_id=? OR ?=1)) processos,
    (SELECT COUNT(*) FROM prazos r JOIN processos p ON p.escritorio_id=r.escritorio_id AND p.id=r.processo_id WHERE r.escritorio_id=? AND r.situacao='ABERTO' AND r.data_final BETWEEN NOW() AND DATE_ADD(NOW(),INTERVAL 7 DAY) AND (p.sigilo=0 OR p.responsavel_id=? OR ?=1)) prazos,
    (SELECT COUNT(*) FROM prazos r JOIN processos p ON p.escritorio_id=r.escritorio_id AND p.id=r.processo_id WHERE r.escritorio_id=? AND r.situacao='ABERTO' AND r.data_final<NOW() AND (p.sigilo=0 OR p.responsavel_id=? OR ?=1)) prazosVencidos,
    (SELECT COUNT(*) FROM tarefas WHERE escritorio_id=? AND situacao<>'CONCLUIDA') tarefas,
    (SELECT COUNT(*) FROM tarefas WHERE escritorio_id=? AND situacao<>'CONCLUIDA' AND data_entrega<NOW()) tarefasVencidas,
    (SELECT COUNT(*) FROM agenda a WHERE a.escritorio_id=? AND a.tipo='AUDIENCIA' AND a.inicio >= DATE_FORMAT(CURDATE(),'%Y-%m-01') AND a.inicio < DATE_FORMAT(DATE_ADD(CURDATE(),INTERVAL 1 MONTH),'%Y-%m-01') AND (a.processo_id IS NULL OR EXISTS(SELECT 1 FROM processos p WHERE p.escritorio_id=a.escritorio_id AND p.id=a.processo_id AND (p.sigilo=0 OR p.responsavel_id=? OR ?=1)))) audienciasMes`,[e,e,s.id,adminFlag,e,s.id,adminFlag,e,s.id,adminFlag,e,e,e,s.id,adminFlag]),
  rows(`SELECT a.id,a.titulo,a.inicio,a.tipo,a.processo_id FROM agenda a WHERE a.escritorio_id=? AND a.inicio>=NOW() AND (a.processo_id IS NULL OR EXISTS(SELECT 1 FROM processos p WHERE p.id=a.processo_id AND p.escritorio_id=a.escritorio_id AND (p.sigilo=0 OR p.responsavel_id=? OR ?=1))) ORDER BY a.inicio ASC LIMIT 6`,[e,s.id,adminFlag]),
  rows(`SELECT p.id,p.numero,p.titulo,p.area,p.situacao,p.criado_em,c.nome cliente_nome,u.nome responsavel_nome,(SELECT MIN(r.data_final) FROM prazos r WHERE r.escritorio_id=p.escritorio_id AND r.processo_id=p.id AND r.situacao='ABERTO') proximo_prazo FROM processos p JOIN clientes c ON c.id=p.cliente_id AND c.escritorio_id=p.escritorio_id JOIN usuarios u ON u.id=p.responsavel_id AND u.escritorio_id=p.escritorio_id WHERE p.escritorio_id=? AND (p.sigilo=0 OR p.responsavel_id=? OR ?=1) ORDER BY p.id DESC LIMIT 7`,[e,s.id,adminFlag]),
  rows('SELECT situacao,COUNT(*) total FROM processos WHERE escritorio_id=? AND (sigilo=0 OR responsavel_id=? OR ?=1) GROUP BY situacao',[e,s.id,adminFlag]),
  rows(`SELECT p.id,p.titulo,p.data_final,p.situacao,pr.numero processo_numero FROM prazos p JOIN processos pr ON pr.id=p.processo_id AND pr.escritorio_id=p.escritorio_id WHERE p.escritorio_id=? AND p.situacao='ABERTO' AND p.data_final>=NOW() AND (pr.sigilo=0 OR pr.responsavel_id=? OR ?=1) ORDER BY p.data_final ASC LIMIT 5`,[e,s.id,adminFlag]),
  rows('SELECT t.id,t.titulo,t.prioridade,t.situacao,t.data_entrega,t.responsavel_id,u.nome responsavel_nome FROM tarefas t JOIN usuarios u ON u.id=t.responsavel_id AND u.escritorio_id=t.escritorio_id WHERE t.escritorio_id=? ORDER BY t.id DESC LIMIT 80',[e]),
  rows("SELECT DATE_FORMAT(criado_em,'%Y-%m') mes,COUNT(*) total FROM processos WHERE escritorio_id=? AND (sigilo=0 OR responsavel_id=? OR ?=1) AND criado_em >= DATE_FORMAT(DATE_SUB(CURDATE(),INTERVAL 11 MONTH),'%Y-%m-01') GROUP BY DATE_FORMAT(criado_em,'%Y-%m') ORDER BY mes",[e,s.id,adminFlag])
 ]);
 let financas:any[]=[],financeiroMensal:any[]=[],receitaMes:number|null=null;
 if(admin){
  [financas,financeiroMensal]=await Promise.all([
   rows("SELECT tipo,COALESCE(SUM(valor),0) total FROM lancamentos WHERE escritorio_id=? AND status='PAGO' GROUP BY tipo",[e]),
   rows("SELECT DATE_FORMAT(vencimento,'%Y-%m') mes,COALESCE(SUM(valor),0) total FROM lancamentos WHERE escritorio_id=? AND status='PAGO' AND tipo='RECEITA' AND vencimento >= DATE_FORMAT(DATE_SUB(CURDATE(),INTERVAL 11 MONTH),'%Y-%m-01') GROUP BY DATE_FORMAT(vencimento,'%Y-%m') ORDER BY mes",[e])
  ]);
  const now=new Date(),month=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
  receitaMes=Number(financeiroMensal.find(x=>x.mes===month)?.total||0);
 }
 const k=indicador[0];
 res.json({clientes:Number(k.clientes),processos:Number(k.processos),prazos:Number(k.prazos),prazosVencidos:Number(k.prazosVencidos),tarefas:Number(k.tarefas),tarefasVencidas:Number(k.tarefasVencidas),audienciasMes:Number(k.audienciasMes),receitaMes,
  agenda,recentes,status,proximosPrazos,workflow,processosMensais,financeiroMensal,financas,
  notaFinanceira:'Valores de lançamentos pagos agrupados por mês de vencimento; não equivalem ao fluxo de caixa real.'});
}));
export default router;
