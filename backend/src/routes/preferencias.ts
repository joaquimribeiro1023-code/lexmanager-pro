import {Router} from 'express';
import {z} from '../config/validacao.js';
import {rows,run} from '../config/database.js';
import {autenticar,sessao} from '../middleware/security.js';
import {asyncRoute} from '../utils/common.js';

// Preferências da própria conta. Hoje: as telas favoritas do menu lateral.
// Cada pessoa só lê e grava as suas (id e escritório vêm da sessão, nunca da requisição).
// Favoritar não libera tela nenhuma: o menu e o servidor continuam conferindo o perfil.
const router=Router();
router.use(autenticar);

export const MAX_FAVORITOS=12;
// Identificador de tela do menu: "horas", "portal-admin" ou um grupo como "@agenda".
const idTela=z.string().regex(/^@?[a-z-]{1,40}$/,'Tela inválida');
export const favoritosSchema=z.object({
 favoritos:z.array(idTela).max(MAX_FAVORITOS,`No máximo ${MAX_FAVORITOS} favoritos`).transform(l=>[...new Set(l)])
}).strict();

// Valor guardado no banco -> lista segura (descarta o que não for válido).
export function lerGuardado(valor:unknown):string[]|null{
 if(valor==null)return null;
 try{
  const lista=JSON.parse(String(valor));
  if(!Array.isArray(lista))return [];
  return [...new Set(lista.filter(x=>idTela.safeParse(x).success))].slice(0,MAX_FAVORITOS) as string[];
 }catch{return [];}
}

router.get('/favoritos',asyncRoute(async(req,res)=>{
 const s=sessao(req);
 const [u]=await rows('SELECT favoritos_menu FROM usuarios WHERE id=? AND escritorio_id=? LIMIT 1',[s.id,s.escritorioId]);
 if(!u)return res.status(404).json({erro:'Conta não encontrada.'});
 const favoritos=lerGuardado(u.favoritos_menu);
 // salvos=false: a pessoa nunca gravou no servidor (o navegador pode enviar os que já tinha).
 res.json({favoritos:favoritos??[],salvos:favoritos!==null});
}));

router.put('/favoritos',asyncRoute(async(req,res)=>{
 const s=sessao(req);
 const {favoritos}=favoritosSchema.parse(req.body);
 const r=await run('UPDATE usuarios SET favoritos_menu=? WHERE id=? AND escritorio_id=?',[JSON.stringify(favoritos),s.id,s.escritorioId]);
 if(!r.affectedRows)return res.status(404).json({erro:'Conta não encontrada.'});
 res.json({favoritos,salvos:true});
}));

export default router;
