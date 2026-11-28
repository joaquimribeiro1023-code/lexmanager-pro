import {Router} from 'express';
import {z} from '../config/validacao.js';
import type {ResultSetHeader} from 'mysql2/promise';
import {pool} from '../config/database.js';
import {autenticar,permitir,sessao} from '../middleware/security.js';
import {asyncRoute,office,id,txt} from '../utils/common.js';
import {entradaCalculo,calcularPrevisao} from '../services/calculoPrazos.js';

const router=Router();router.use(autenticar,permitir('ADMIN','ADVOGADO','ESTAGIARIO'));
router.post('/simular',asyncRoute(async(req,res)=>{
  const entrada=entradaCalculo.parse(req.body);
  res.json(calcularPrevisao(entrada));
}));

const registro=z.object({
  calculo:entradaCalculo, processo_id:id,responsavel_id:id,
  titulo:txt(190), origem:txt(255),
  // Esclarecer data efetiva de início e eventuais regras excepcionais.
  fundamentacao:z.string().trim().min(12).max(1500),
  confirmarConferencia:z.literal(true),
  horaLimite:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
}).strict();
router.post('/registrar',permitir('ADMIN','ADVOGADO'),asyncRoute(async(req,res)=>{
  const body=registro.parse(req.body), calc=calcularPrevisao(body.calculo), me=sessao(req);
  const dataFinal=`${calc.previsao} ${body.horaLimite}:00`;
  const c=await pool.getConnection();
  try {
    await c.beginTransaction();
    const [processos]=await c.execute<any[]>('SELECT id,sigilo,responsavel_id FROM processos WHERE escritorio_id=? AND id=? FOR UPDATE',[office(req),body.processo_id]);
    if(!processos.length || (processos[0].sigilo && me.papel!=='ADMIN' && processos[0].responsavel_id!==me.id)){
      await c.rollback();return void res.status(403).json({erro:'Processo não autorizado'});
    }
    const [adv]=await c.execute<any[]>("SELECT id FROM usuarios WHERE escritorio_id=? AND id=? AND ativo=1 AND papel IN ('ADMIN','ADVOGADO','ESTAGIARIO')",[office(req),body.responsavel_id]);
    if(!adv.length){await c.rollback();return void res.status(400).json({erro:'Responsável inválido'});}
    const criterio=`Prévia por ferramenta auxiliar; início: ${body.calculo.inicio}; ${body.calculo.quantidade} dias ${body.calculo.unidade}; recesso CPC: ${body.calculo.excluirRecessoCpc?'sim':'não'}; dias sem expediente: ${body.calculo.diasSemExpediente.join(',')||'nenhum'}; CONFERIDO pelo profissional ${me.id}. ${body.fundamentacao}`;
    const [insert]=await c.execute<ResultSetHeader>(`INSERT INTO prazos(escritorio_id,processo_id,responsavel_id,titulo,origem,criterio,data_final,situacao) VALUES(?,?,?,?,?,?,?,'ABERTO')`,[office(req),body.processo_id,body.responsavel_id,body.titulo,body.origem,criterio,dataFinal]);
    await c.execute(`INSERT INTO conferencias_prazos(escritorio_id,prazo_id,usuario_id,entrada_json,previsao_calculada,fundamentacao) VALUES(?,?,?,?,?,?)`,[office(req),insert.insertId,me.id,JSON.stringify(body.calculo),dataFinal,body.fundamentacao]);
    await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[office(req),me.id,'CONFERIR_CALCULO_PRAZO','prazos',insert.insertId,JSON.stringify({dataFinal})]);
    await c.commit();return void res.status(201).json({id:insert.insertId,data_final:dataFinal,mensagem:'Prazo registrado após conferência do responsável'});
  }catch(e){await c.rollback();throw e;}finally{c.release();}
}));
export default router;
