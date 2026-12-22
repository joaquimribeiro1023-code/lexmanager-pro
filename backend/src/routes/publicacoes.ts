import {Router,type Request} from 'express';
import {z} from '../config/validacao.js';
import {rows,run} from '../config/database.js';
import {autenticar,permitir,sessao} from '../middleware/security.js';
import {asyncRoute,auditar,escapeLike,termo} from '../utils/common.js';
import {adquirirTravaDjen,liberarTravaDjen,sincronizarEscritorio,sincronizarTermo,vincularPendentes} from '../services/djen.js';
import type {PoolConnection} from 'mysql2/promise';

// Publicações do DJEN: OABs monitoradas e as intimações recebidas.
// Quem vê: as mesmas pessoas que veem processos. Publicação ligada a processo sigiloso só aparece
// para o responsável e o administrador; o estagiário vê só as dos processos dele (ou ainda sem processo).
const router=Router();
router.use(autenticar,permitir('ADMIN','ADVOGADO','ESTAGIARIO','SECRETARIA'));
const gestores=permitir('ADMIN','ADVOGADO');
const MAX_TERMOS=20;
const UFS=['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'] as const;
const idParam=(req:Request)=>z.coerce.number().int().positive().parse(req.params.id);

// Filtro de visibilidade aplicado a "pu" (publicacoes).
function visibilidade(req:Request){
 const me=sessao(req);
 if(me.papel==='ADMIN')return {sql:'',params:[] as unknown[]};
 if(me.papel==='ESTAGIARIO')return {sql:' AND (pu.processo_id IS NULL OR EXISTS (SELECT 1 FROM processos v WHERE v.escritorio_id=pu.escritorio_id AND v.id=pu.processo_id AND v.responsavel_id=?))',params:[me.id]};
 return {sql:' AND (pu.processo_id IS NULL OR EXISTS (SELECT 1 FROM processos v WHERE v.escritorio_id=pu.escritorio_id AND v.id=pu.processo_id AND (v.sigilo=0 OR v.responsavel_id=?)))',params:[me.id]};
}

// Busca manual em segundo plano: no máximo uma por escritório a cada 5 minutos.
const emAndamento=new Map<number,Promise<unknown>>(),ultimaManual=new Map<number,number>();
function sincronizarEmSegundoPlano(escritorioId:number,tarefa:()=>Promise<unknown>,trava?:PoolConnection){
 if(emAndamento.has(escritorioId)){if(trava)void liberarTravaDjen(trava).catch(()=>{});return false;}
 const p=(async()=>{
  try{await tarefa();}
  catch(err){console.error('[DJEN] Falha na busca:',err instanceof Error?err.message:'erro');}
  finally{emAndamento.delete(escritorioId);if(trava)await liberarTravaDjen(trava).catch(()=>{});}
 })();
 emAndamento.set(escritorioId,p);return true;
}

// ---------- OABs monitoradas ----------
const termoSchema=z.object({
 numero_oab:z.string().trim().regex(/^\d{1,8}$/,'Informe só os números da OAB (até 8 dígitos)').transform(v=>String(Number(v))),
 uf_oab:z.string().trim().toUpperCase().pipe(z.enum(UFS,{message:'UF da OAB inválida'})),
 nome:z.union([z.string().trim().max(160),z.literal(''),z.null()]).optional().transform(v=>v||null),
 responsavel_id:z.union([z.coerce.number().int().positive(),z.literal(''),z.null()]).optional().transform(v=>v||null)
}).strict();

router.get('/termos',asyncRoute(async(req,res)=>{
 const s=sessao(req);
 const itens=await rows(`SELECT t.id,t.numero_oab,t.uf_oab,t.nome,t.responsavel_id,u.nome AS responsavel_nome,t.ativo,t.sincronizado_ate,t.ultima_consulta_em,t.ultimo_erro,t.criado_em
  FROM djen_termos t LEFT JOIN usuarios u ON u.id=t.responsavel_id AND u.escritorio_id=t.escritorio_id WHERE t.escritorio_id=? AND t.ativo=1 ORDER BY t.id`,[s.escritorioId]);
 const [{rodando}]=await rows("SELECT IS_USED_LOCK('lexmanager_djen') IS NOT NULL AS rodando");
 res.json({itens,sincronizando:emAndamento.has(s.escritorioId)||Boolean(Number(rodando)),limite:MAX_TERMOS});
}));

router.post('/termos',gestores,asyncRoute(async(req,res)=>{
 const s=sessao(req),d=termoSchema.parse(req.body);
 if(d.responsavel_id){
  const ok=await rows("SELECT id FROM usuarios WHERE id=? AND escritorio_id=? AND ativo=1 AND papel<>'CLIENTE' LIMIT 1",[d.responsavel_id,s.escritorioId]);
  if(!ok.length)return res.status(400).json({erro:'Responsável inválido ou de outro escritório'});
 }
 const [{total}]=await rows('SELECT COUNT(*) AS total FROM djen_termos WHERE escritorio_id=? AND ativo=1',[s.escritorioId]);
 const existente=await rows('SELECT id,ativo FROM djen_termos WHERE escritorio_id=? AND numero_oab=? AND uf_oab=? LIMIT 1',[s.escritorioId,d.numero_oab,d.uf_oab]);
 if(existente[0]?.ativo)return res.status(409).json({erro:'Esta OAB já está sendo monitorada.'});
 if(Number(total)>=MAX_TERMOS)return res.status(409).json({erro:`Limite de ${MAX_TERMOS} OABs monitoradas por escritório.`});
 let id:number;
 if(existente[0]){id=existente[0].id;await run('UPDATE djen_termos SET ativo=1,nome=?,responsavel_id=?,ultimo_erro=NULL WHERE id=?',[d.nome,d.responsavel_id,id]);}
 else id=(await run('INSERT INTO djen_termos(escritorio_id,numero_oab,uf_oab,nome,responsavel_id) VALUES(?,?,?,?,?)',[s.escritorioId,d.numero_oab,d.uf_oab,d.nome,d.responsavel_id])).insertId;
 await auditar(req,'CRIAR_TERMO_DJEN','djen_termos',id,{oab:`${d.numero_oab}/${d.uf_oab}`});
 // Primeira busca (últimos 30 dias) já em segundo plano.
 const [t]=await rows('SELECT id,escritorio_id,numero_oab,uf_oab,sincronizado_ate,busca_de,busca_ate,pagina_pendente FROM djen_termos WHERE id=?',[id]);
 const iniciou=sincronizarEmSegundoPlano(s.escritorioId,async()=>{
  const trava=await adquirirTravaDjen();if(!trava)return;
  try{await sincronizarTermo(t as any);await vincularPendentes(s.escritorioId);}finally{await liberarTravaDjen(trava);}
 });
 res.status(201).json({id,mensagem:iniciou?'OAB cadastrada. Buscando as publicações dos últimos 30 dias…':'OAB cadastrada. Ela entra na próxima busca.'});
}));

router.delete('/termos/:id',gestores,asyncRoute(async(req,res)=>{
 const s=sessao(req),id=idParam(req);
 const r=await run('UPDATE djen_termos SET ativo=0 WHERE id=? AND escritorio_id=? AND ativo=1',[id,s.escritorioId]);
 if(!r.affectedRows)return res.status(404).json({erro:'OAB não encontrada.'});
 await auditar(req,'REMOVER_TERMO_DJEN','djen_termos',id);
 res.json({mensagem:'A OAB deixou de ser monitorada. As publicações já recebidas continuam na lista.'});
}));

router.post('/sincronizar',gestores,asyncRoute(async(req,res)=>{
 const s=sessao(req),agora=Date.now(),ultima=ultimaManual.get(s.escritorioId)||0;
 if(emAndamento.has(s.escritorioId))return res.status(202).json({mensagem:'A busca já está em andamento.'});
 if(agora-ultima<5*60_000)return res.status(429).json({erro:'Aguarde alguns minutos antes de buscar de novo. A busca automática roda a cada 6 horas.'});
 const trava=await adquirirTravaDjen();
 if(!trava)return res.status(202).json({mensagem:'Outra instancia esta sincronizando. Tente novamente quando a busca atual terminar.'});
 ultimaManual.set(s.escritorioId,agora);
 sincronizarEmSegundoPlano(s.escritorioId,()=>sincronizarEscritorio(s.escritorioId),trava);
 res.status(202).json({mensagem:'Buscando publicações no DJEN. Isso pode levar alguns minutos.'});
}));

// ---------- Publicações ----------
const listaSchema=z.object({
 situacao:z.enum(['nao_lidas','todas']).optional().default('nao_lidas'),
 processo:z.coerce.number().int().positive().optional(),
 termo:z.coerce.number().int().positive().optional(),
 antes:z.coerce.number().int().positive().optional(),
 limite:z.coerce.number().int().min(1).max(100).optional().default(30)
});
router.get('/',asyncRoute(async(req,res)=>{
 const s=sessao(req),f=listaSchema.parse(req.query),v=visibilidade(req),q=termo(req);
 let where='pu.escritorio_id=?'+v.sql;const params:unknown[]=[s.escritorioId,...v.params];
 if(f.situacao==='nao_lidas')where+=' AND pu.lida_em IS NULL';
 if(f.processo){where+=' AND pu.processo_id=?';params.push(f.processo);}
 if(f.termo){where+=' AND pu.termo_id=?';params.push(f.termo);}
 if(q){const like=`%${escapeLike(q)}%`;where+=' AND (pu.texto LIKE ? OR pu.numero_processo_mascara LIKE ? OR pu.partes LIKE ? OR pu.orgao LIKE ?)';params.push(like,like,like,like);}
 const contagemWhere=where,contagemParams=[...params];
 if(f.antes){where+=' AND pu.id<?';params.push(f.antes);}
 const itens=await rows(`SELECT pu.id,pu.data_disponibilizacao,pu.sigla_tribunal,pu.tipo_comunicacao,pu.tipo_documento,pu.orgao,pu.classe,pu.numero_processo_mascara,
   pu.processo_id,p.numero AS processo_numero,p.titulo AS processo_titulo,pu.partes,pu.advogados,pu.texto,pu.link,pu.lida_em,lu.nome AS lida_por_nome,
   t.numero_oab,t.uf_oab
  FROM publicacoes pu LEFT JOIN processos p ON p.id=pu.processo_id AND p.escritorio_id=pu.escritorio_id
  LEFT JOIN usuarios lu ON lu.id=pu.lida_por AND lu.escritorio_id=pu.escritorio_id
  LEFT JOIN djen_termos t ON t.id=pu.termo_id AND t.escritorio_id=pu.escritorio_id
  WHERE ${where} ORDER BY pu.id DESC LIMIT ${f.limite+1}`,params);
 const mais=itens.length>f.limite;if(mais)itens.pop();
 const [{total}]=await rows(`SELECT COUNT(*) AS total FROM publicacoes pu WHERE ${contagemWhere}`,contagemParams);
 res.json({itens,proximoCursor:mais?itens[itens.length-1].id:null,total:Number(total)});
}));

router.get('/contador',asyncRoute(async(req,res)=>{
 const s=sessao(req),v=visibilidade(req);
 const [{total}]=await rows(`SELECT COUNT(*) AS total FROM publicacoes pu WHERE pu.escritorio_id=? AND pu.lida_em IS NULL${v.sql}`,[s.escritorioId,...v.params]);
 res.json({naoLidas:Number(total)});
}));

router.patch('/:id/lida',asyncRoute(async(req,res)=>{
 const s=sessao(req),id=idParam(req),{lida}=z.object({lida:z.boolean()}).strict().parse(req.body),v=visibilidade(req);
 const r=await run(`UPDATE publicacoes pu SET pu.lida_em=${lida?'NOW()':'NULL'},pu.lida_por=? WHERE pu.id=? AND pu.escritorio_id=?${v.sql}`,[lida?s.id:null,id,s.escritorioId,...v.params]);
 if(!r.affectedRows)return res.status(404).json({erro:'Publicação não encontrada.'});
 res.json({mensagem:lida?'Marcada como lida':'Marcada como não lida'});
}));

router.post('/lidas',asyncRoute(async(req,res)=>{
 const s=sessao(req),{ids}=z.object({ids:z.array(z.coerce.number().int().positive()).min(1).max(100)}).strict().parse(req.body),v=visibilidade(req);
 const r=await run(`UPDATE publicacoes pu SET pu.lida_em=NOW(),pu.lida_por=? WHERE pu.escritorio_id=? AND pu.lida_em IS NULL AND pu.id IN (${ids.map(()=>'?').join(',')})${v.sql}`,[s.id,s.escritorioId,...ids,...v.params]);
 res.json({mensagem:`${r.affectedRows} publicação(ões) marcada(s) como lida(s)`});
}));

router.post('/:id/vincular',gestores,asyncRoute(async(req,res)=>{
 const s=sessao(req),id=idParam(req),{processo_id}=z.object({processo_id:z.union([z.coerce.number().int().positive(),z.null()])}).strict().parse(req.body),v=visibilidade(req);
 if(processo_id){
  const ok=await rows('SELECT id FROM processos WHERE id=? AND escritorio_id=? AND (sigilo=0 OR responsavel_id=? OR ?=1) LIMIT 1',[processo_id,s.escritorioId,s.id,s.papel==='ADMIN'?1:0]);
  if(!ok.length)return res.status(400).json({erro:'Processo inválido ou de outro escritório'});
 }
 const r=await run(`UPDATE publicacoes pu SET pu.processo_id=? WHERE pu.id=? AND pu.escritorio_id=?${v.sql}`,[processo_id,id,s.escritorioId,...v.params]);
 if(!r.affectedRows)return res.status(404).json({erro:'Publicação não encontrada.'});
 await auditar(req,'VINCULAR_PUBLICACAO','publicacoes',id,{processo_id});
 res.json({mensagem:processo_id?'Publicação ligada ao processo':'Publicação desligada do processo'});
}));

export default router;
