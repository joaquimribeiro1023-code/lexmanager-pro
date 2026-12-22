import {Router} from 'express';
import {z} from '../config/validacao.js';
import {rows,run} from '../config/database.js';
import {autenticar,permitir,sessao} from '../middleware/security.js';
import {asyncRoute} from '../utils/common.js';

// Avisos das automações para cada pessoa da equipe (botão "Avisos" no topo). Cada um vê só os seus.
const router=Router();
router.use(autenticar,permitir('ADMIN','ADVOGADO','ESTAGIARIO','FINANCEIRO','SECRETARIA'));

router.get('/contador',asyncRoute(async(req,res)=>{
 const s=sessao(req);
 const [{n}]=await rows<any>('SELECT COUNT(*) AS n FROM avisos WHERE usuario_id=? AND escritorio_id=? AND lido_em IS NULL',[s.id,s.escritorioId]);
 res.json({naoLidos:Number(n)});
}));

router.get('/',asyncRoute(async(req,res)=>{
 const s=sessao(req);
 const itens=await rows<any>('SELECT id,titulo,texto,link,lido_em,criado_em FROM avisos WHERE usuario_id=? AND escritorio_id=? ORDER BY id DESC LIMIT 30',[s.id,s.escritorioId]);
 const [{n}]=await rows<any>('SELECT COUNT(*) AS n FROM avisos WHERE usuario_id=? AND escritorio_id=? AND lido_em IS NULL',[s.id,s.escritorioId]);
 res.json({itens,naoLidos:Number(n)});
}));

// Sem "ids": marca todos como lidos.
const lidosSchema=z.object({ids:z.array(z.coerce.number().int().positive()).min(1).max(100).optional()}).strict();
router.post('/lidos',asyncRoute(async(req,res)=>{
 const s=sessao(req),d=lidosSchema.parse(req.body??{});
 const filtro=d.ids?` AND id IN (${d.ids.map(()=>'?').join(',')})`:'';
 const r=await run(`UPDATE avisos SET lido_em=NOW() WHERE usuario_id=? AND escritorio_id=? AND lido_em IS NULL${filtro}`,[s.id,s.escritorioId,...(d.ids??[])]);
 res.json({marcados:r.affectedRows});
}));

export default router;
