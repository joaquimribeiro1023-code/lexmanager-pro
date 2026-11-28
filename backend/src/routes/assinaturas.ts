import {Router} from 'express';
import {rows} from '../config/database.js';
import {autenticar,permitir} from '../middleware/security.js';
import {asyncRoute,office} from '../utils/common.js';
import {limiteFuncionariosAtivo} from '../config/ambiente.js';
const router=Router();router.use(autenticar,permitir('ADMIN','ADVOGADO','FINANCEIRO','SECRETARIA'));
router.get('/',asyncRoute(async(req,res)=>{
 const a=await rows('SELECT a.id,a.status,a.inicio,a.data_fim,p.nome plano,p.max_usuarios,p.armazenamento_mb,p.preco_mensal,e.nome escritorio FROM assinaturas a JOIN planos p ON p.id=a.plano_id JOIN escritorios e ON e.id=a.escritorio_id WHERE a.escritorio_id=? ORDER BY a.id DESC LIMIT 1',[office(req)]);
 res.json(a[0]?{...a[0],limite_funcionarios_ativo:limiteFuncionariosAtivo()}:null);
}));
router.get('/planos',asyncRoute(async(_req,res)=>{
 const planos=await rows('SELECT nome,max_usuarios,armazenamento_mb,preco_mensal FROM planos WHERE ativo=1 ORDER BY id ASC');
 res.json(planos.map(plano=>({...plano,limite_funcionarios_ativo:limiteFuncionariosAtivo()})));
}));
export default router;
