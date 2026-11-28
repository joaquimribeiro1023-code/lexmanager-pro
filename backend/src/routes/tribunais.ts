import {Router} from 'express';
import {z} from '../config/validacao.js';
import {autenticar,permitir,sessao} from '../middleware/security.js';
import {asyncRoute,office,id} from '../utils/common.js';
import {rows} from '../config/database.js';

export const ALIASES = ['tjpr','tjsp','tjsc','tjrs','trf1','trf4','trt9','stj','tst'] as const;
const esquema=z.object({processoId:id,tribunal:z.enum(ALIASES)}).strict();
export function numeroCNJ(numero:string){const digits=numero.replace(/\D/g,'');return /^\d{20}$/.test(digits)?digits:null;}
function instanteMovimento(valor:string){
 const compacto=/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{3})?$/.exec(valor);
 const normalizado=compacto?`${compacto[1]}-${compacto[2]}-${compacto[3]}T${compacto[4]}:${compacto[5]}:${compacto[6]}.${compacto[7]||'000'}Z`:valor;
 const instante=Date.parse(normalizado);
 return Number.isFinite(instante)?instante:-Infinity;
}
export function respostaDatajud(payload:any,numero:string){
 const hits=Array.isArray(payload?.hits?.hits)?payload.hits.hits:[];
 const match=hits.find((h:any)=>String(h?._source?.numeroProcesso||'').replace(/\D/g,'')===numero);
 if(!match)return null;
 const s=match._source||{};
 return {numeroProcesso:numero,tribunal:String(s.tribunal||'').slice(0,60),
  classe:String(s.classe?.nome||'').slice(0,160),orgaoJulgador:String(s.orgaoJulgador?.nome||'').slice(0,160),
  grau:String(s.grau||'').slice(0,60),dataAjuizamento:String(s.dataAjuizamento||'').slice(0,50),
  movimentos:(Array.isArray(s.movimentos)?s.movimentos:[]).filter((m:any)=>m&&typeof m==='object')
   .map((m:any)=>({dataHora:String(m.dataHora||'').slice(0,50),nome:String(m.nome||'').slice(0,200)}))
   .sort((a:{dataHora:string},b:{dataHora:string})=>instanteMovimento(b.dataHora)-instanteMovimento(a.dataHora)).slice(0,15)};
}
const router=Router();router.use(autenticar,permitir('ADMIN','ADVOGADO'));
router.post('/consultar',asyncRoute(async(req,res)=>{
 const data=esquema.parse(req.body), me=sessao(req);
 const procs=await rows('SELECT id,numero,sigilo,responsavel_id FROM processos WHERE escritorio_id=? AND id=? LIMIT 1',[office(req),data.processoId]);
 if(!procs.length)return void res.status(404).json({erro:'Processo não encontrado'});
 if(procs[0].sigilo && me.papel!=='ADMIN' && procs[0].responsavel_id!==me.id)return void res.status(403).json({erro:'Processo sigiloso não autorizado'});
 if(procs[0].sigilo)return void res.status(400).json({erro:'Consulta externa desativada para processos marcados como sigilosos'});
 const numero=numeroCNJ(procs[0].numero);
 if(!numero)return void res.status(400).json({erro:'O processo deve possuir numeração CNJ de 20 dígitos'});
 const chave=process.env.DATAJUD_API_KEY;
 if(!chave)return void res.status(503).json({erro:'Configure DATAJUD_API_KEY no .env, usando a chave pública vigente no CNJ'});
 const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),9000);
 try{
  // Host fixo e alias em whitelist: não aceitar URLs de usuários (SSRF).
  const r=await fetch(`https://api-publica.datajud.cnj.jus.br/api_publica_${data.tribunal}/_search`,{
   method:'POST',signal:controller.signal,
   headers:{Authorization:`APIKey ${chave}`, 'Content-Type':'application/json'},
   body:JSON.stringify({size:5,query:{match:{numeroProcesso:numero}}})
  });
  if(!r.ok)return void res.status(502).json({erro:'DataJud indisponível ou chave sem acesso',codigo:'DATAJUD_ERRO'});
  const payload=await r.json();const resultado=respostaDatajud(payload,numero);
  res.setHeader('Cache-Control','no-store');
  return void res.json({encontrado:!!resultado,resultado,origem:'API Pública DataJud / CNJ',
   aviso:'A API Pública traz metadados públicos e pode apresentar defasagem. Não substitui os autos nem validação de intimações e prazos.'});
 }catch(err){return void res.status(502).json({erro:'Não foi possível consultar o DataJud agora'});}finally{clearTimeout(timeout);}
}));
export default router;
