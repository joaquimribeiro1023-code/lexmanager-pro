import {Router,type Request} from 'express';
import {z} from '../config/validacao.js';
import {rows,run} from '../config/database.js';
import {autenticar,permitir,sessao} from '../middleware/security.js';
import {asyncRoute,office,id,numeroId,txt,optTxt,dataDia,auditar,termo,escapeLike} from '../utils/common.js';
import {feriadosDoAno,urnLexValida,linkLexml} from '../services/legislacao.js';

// Catálogo de normas (geral + do escritório), vínculo com processos e dias sem expediente.
// Os dados são referência: o texto oficial é o publicado no DOU e o prazo exige conferência humana.
const router=Router();router.use(autenticar,permitir('ADMIN','ADVOGADO','ESTAGIARIO','SECRETARIA'));
const escrever=permitir('ADMIN','ADVOGADO');
const AVISO='Referência auxiliar. O texto oficial é o publicado no Diário Oficial; confira a vigência do dispositivo antes de usar.';

const urlOficial=z.union([z.string().trim().max(300).url().refine(u=>u.startsWith('https://'),'Use um link https'),z.literal(''),z.null()]).optional().transform(v=>v||null);
const novaNorma=z.object({
 urn:z.string().trim().max(255).refine(urnLexValida,'URN inválida. Exemplo: urn:lex:br:federal:lei:2015-03-16;13105'),
 tipo:z.string().trim().toUpperCase().regex(/^[A-Z_]{2,30}$/,'Tipo inválido'),
 numero:txt(20),data_norma:dataDia,apelido:optTxt(80),resumo:txt(400),url_texto:urlOficial
}).strict();
const vinculo=z.object({norma_id:id,dispositivo:z.string().trim().max(120).default(''),observacao:optTxt(500)}).strict();
const diaSemExpediente=z.object({dia:dataDia,descricao:txt(190),abrangencia:txt(120),fundamento:txt(255),norma_id:z.union([id,z.null()]).optional().transform(v=>v??null)}).strict();
const ano=z.coerce.number().int().min(2000).max(2100);

const comLink=(n:any)=>({...n,geral:!!n.geral,link_lexml:linkLexml(n.urn)});
async function normaVisivel(req:Request,normaId:number){
 const r=await rows('SELECT id FROM normas WHERE id=? AND ativo=1 AND (escritorio_id IS NULL OR escritorio_id=?) LIMIT 1',[normaId,office(req)]);
 return !!r.length;
}
async function processoAutorizado(req:Request,processoId:number){
 const me=sessao(req);
 const p=await rows('SELECT sigilo,responsavel_id FROM processos WHERE escritorio_id=? AND id=? LIMIT 1',[office(req),processoId]);
 return !!p.length && !(me.papel==='ESTAGIARIO' && p[0].responsavel_id!==me.id) &&
  !(p[0].sigilo && me.papel!=='ADMIN' && p[0].responsavel_id!==me.id);
}

router.get('/normas',asyncRoute(async(req,res)=>{
 const q=termo(req),params:unknown[]=[office(req)];
 let filtro='';
 if(q){const like=`%${escapeLike(q)}%`;filtro=' AND (apelido LIKE ? OR resumo LIKE ? OR numero LIKE ? OR urn LIKE ?)';params.push(like,like,like,like);}
 const lista=await rows(`SELECT id,escritorio_id IS NULL AS geral,urn,tipo,numero,data_norma,apelido,resumo,url_texto FROM normas
  WHERE ativo=1 AND (escritorio_id IS NULL OR escritorio_id=?)${filtro} ORDER BY apelido IS NULL, apelido, data_norma DESC LIMIT 200`,params);
 res.json({normas:lista.map(comLink),aviso:AVISO});
}));

router.post('/normas',escrever,asyncRoute(async(req,res)=>{
 const n=novaNorma.parse(req.body),me=sessao(req);
 const r=await run(`INSERT INTO normas(escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte,criado_por) VALUES(?,?,?,?,?,?,?,?,'ESCRITORIO',?)`,
  [office(req),n.urn,n.tipo,n.numero,n.data_norma,n.apelido,n.resumo,n.url_texto,me.id]);
 await auditar(req,'CRIAR','normas',r.insertId,{urn:n.urn});
 res.status(201).json({id:r.insertId});
}));

router.get('/processos/:id/normas',asyncRoute(async(req,res)=>{
 const processoId=numeroId(req);
 if(!await processoAutorizado(req,processoId))return void res.status(404).json({erro:'Processo não encontrado'});
 const lista=await rows(`SELECT pn.id,pn.dispositivo,pn.observacao,pn.criado_em,n.id AS norma_id,n.escritorio_id IS NULL AS geral,n.urn,n.tipo,n.numero,n.data_norma,n.apelido,n.resumo,n.url_texto
  FROM processos_normas pn JOIN normas n ON n.id=pn.norma_id WHERE pn.escritorio_id=? AND pn.processo_id=? ORDER BY pn.id`,[office(req),processoId]);
 res.json({vinculos:lista.map(comLink),aviso:AVISO});
}));

router.post('/processos/:id/normas',escrever,asyncRoute(async(req,res)=>{
 const processoId=numeroId(req),v=vinculo.parse(req.body),me=sessao(req);
 if(!await processoAutorizado(req,processoId))return void res.status(404).json({erro:'Processo não encontrado'});
 if(!await normaVisivel(req,v.norma_id))return void res.status(400).json({erro:'Norma inválida ou de outro escritório'});
 const r=await run('INSERT INTO processos_normas(escritorio_id,processo_id,norma_id,dispositivo,observacao,criado_por) VALUES(?,?,?,?,?,?)',
  [office(req),processoId,v.norma_id,v.dispositivo,v.observacao,me.id]);
 await auditar(req,'VINCULAR_NORMA','processos',processoId,{norma_id:v.norma_id,dispositivo:v.dispositivo});
 res.status(201).json({id:r.insertId});
}));

router.delete('/processos-normas/:id',escrever,asyncRoute(async(req,res)=>{
 const vinculoId=numeroId(req);
 const atual=await rows('SELECT processo_id,norma_id,dispositivo FROM processos_normas WHERE escritorio_id=? AND id=? LIMIT 1',[office(req),vinculoId]);
 if(!atual.length||!await processoAutorizado(req,atual[0].processo_id))return void res.status(404).json({erro:'Vínculo não encontrado'});
 await run('DELETE FROM processos_normas WHERE escritorio_id=? AND id=?',[office(req),vinculoId]);
 await auditar(req,'DESVINCULAR_NORMA','processos',atual[0].processo_id,{norma_id:atual[0].norma_id,dispositivo:atual[0].dispositivo});
 res.json({ok:true});
}));

router.get('/feriados',asyncRoute(async(req,res)=>{
 const a=ano.parse(req.query.ano),jf=req.query.justicaFederal==='1';
 res.json({ano:a,feriados:feriadosDoAno(a,jf),
  aviso:'Lista calculada das leis federais. Não inclui feriados estaduais, municipais nem suspensões dos tribunais; itens marcados "confirmar" dependem de lei local.'});
}));

router.get('/dias-sem-expediente',asyncRoute(async(req,res)=>{
 const a=ano.parse(req.query.ano);
 res.json(await rows(`SELECT id,dia,descricao,abrangencia,fundamento,norma_id FROM dias_sem_expediente
  WHERE escritorio_id=? AND dia BETWEEN ? AND ? ORDER BY dia`,[office(req),`${a}-01-01`,`${a}-12-31`]));
}));

router.post('/dias-sem-expediente',escrever,asyncRoute(async(req,res)=>{
 const d=diaSemExpediente.parse(req.body),me=sessao(req);
 if(d.norma_id&&!await normaVisivel(req,d.norma_id))return void res.status(400).json({erro:'Norma inválida ou de outro escritório'});
 const r=await run('INSERT INTO dias_sem_expediente(escritorio_id,dia,descricao,abrangencia,fundamento,norma_id,criado_por) VALUES(?,?,?,?,?,?,?)',
  [office(req),d.dia,d.descricao,d.abrangencia,d.fundamento,d.norma_id,me.id]);
 await auditar(req,'CRIAR','dias_sem_expediente',r.insertId,{dia:d.dia,abrangencia:d.abrangencia});
 res.status(201).json({id:r.insertId});
}));

router.delete('/dias-sem-expediente/:id',escrever,asyncRoute(async(req,res)=>{
 const diaId=numeroId(req);
 const atual=await rows('SELECT dia,abrangencia FROM dias_sem_expediente WHERE escritorio_id=? AND id=? LIMIT 1',[office(req),diaId]);
 if(!atual.length)return void res.status(404).json({erro:'Registro não encontrado'});
 await run('DELETE FROM dias_sem_expediente WHERE escritorio_id=? AND id=?',[office(req),diaId]);
 await auditar(req,'EXCLUIR','dias_sem_expediente',diaId,{dia:atual[0].dia,abrangencia:atual[0].abrangencia});
 res.json({ok:true});
}));

export default router;
