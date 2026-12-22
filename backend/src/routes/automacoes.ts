import {Router,type Request} from 'express';
import {z} from '../config/validacao.js';
import {rows,run} from '../config/database.js';
import {autenticar,permitir,sessao} from '../middleware/security.js';
import {asyncRoute,auditar} from '../utils/common.js';
import {emailConfigurado} from '../services/email.js';
import {CATALOGO,TIPOS,dataHoraLocal,dependenciasPadrao,executarComTrava,horarioCliente,lerConfig,resumoResultado,rodarRegra,validarConfig,type TipoAutomacao} from '../services/automacoes.js';

// Automações do escritório: só o administrador vê e altera.
const router=Router();
router.use(autenticar,permitir('ADMIN'));

const tipoParam=(req:Request)=>z.enum(TIPOS,{message:'Automação desconhecida'}).parse(req.params.tipo) as TipoAutomacao;
const corpoSchema=z.object({ativo:z.boolean(),config:z.record(z.string(),z.unknown()).default({})}).strict();
const simularSchema=z.object({config:z.record(z.string(),z.unknown()).default({})}).strict();

async function responsavelDoEscritorio(escritorioId:number,config:any){
 if(!config.responsavel_id)return true;
 const ok=await rows("SELECT id FROM usuarios WHERE id=? AND escritorio_id=? AND ativo=1 AND papel<>'CLIENTE' LIMIT 1",[config.responsavel_id,escritorioId]);
 return ok.length>0;
}

router.get('/',asyncRoute(async(req,res)=>{
 const s=sessao(req);
 const salvas=await rows<any>('SELECT tipo,ativo,config,ativado_em,ultima_execucao_em,ultimo_resultado,atualizado_em FROM automacoes WHERE escritorio_id=?',[s.escritorioId]);
 const contagem=await rows<any>(`SELECT a.tipo,COUNT(e.id) AS total,SUM(e.situacao='FALHA') AS falhas FROM automacoes a
  LEFT JOIN automacoes_execucoes e ON e.automacao_id=a.id WHERE a.escritorio_id=? GROUP BY a.tipo`,[s.escritorioId]);
 const equipe=await rows<any>("SELECT id,nome FROM usuarios WHERE escritorio_id=? AND ativo=1 AND papel<>'CLIENTE' ORDER BY nome",[s.escritorioId]);
 const itens=CATALOGO.map(c=>{
  const g=salvas.find(x=>x.tipo===c.tipo),n=contagem.find(x=>x.tipo===c.tipo);
  return {...c,ativo:Boolean(g?.ativo),config:lerConfig(c.tipo,g?.config),ativado_em:g?.ativado_em??null,
   ultima_execucao_em:g?.ultima_execucao_em??null,ultimo_resultado:g?.ultimo_resultado??null,
   total_execucoes:Number(n?.total||0),falhas:Number(n?.falhas||0)};
 });
 res.json({itens,equipe,emailConfigurado:emailConfigurado(),horarioCliente:horarioCliente()});
}));

router.put('/:tipo',asyncRoute(async(req,res)=>{
 const s=sessao(req),tipo=tipoParam(req),d=corpoSchema.parse(req.body);
 const config:any=validarConfig(tipo,d.config);
 if(!await responsavelDoEscritorio(s.escritorioId,config))return void res.status(400).json({erro:'Responsável inválido ou de outro escritório'});
 const item=CATALOGO.find(c=>c.tipo===tipo)!;
 // ativado_em marca a partir de quando a regra olha os acontecimentos; só muda quando ela é ligada de novo.
 await run(`INSERT INTO automacoes(escritorio_id,tipo,ativo,config,ativado_em,atualizado_por) VALUES(?,?,?,?,IF(?,NOW(),NULL),?)
  ON DUPLICATE KEY UPDATE ativado_em=IF(VALUES(ativo)=1 AND ativo=0,NOW(),ativado_em),ativo=VALUES(ativo),config=VALUES(config),atualizado_por=VALUES(atualizado_por)`,
  [s.escritorioId,tipo,d.ativo?1:0,JSON.stringify(config),d.ativo?1:0,s.id]);
 await auditar(req,'ATUALIZAR_AUTOMACAO','automacoes',null,{tipo,ativo:d.ativo});
 const precisaEmail=item.cliente||(tipo==='AUDIENCIA_LEMBRETE'&&config.avisar_cliente);
 const aviso=d.ativo&&precisaEmail&&!emailConfigurado()?' Atenção: o envio de e-mail não está configurado no servidor, então os e-mails a clientes ainda não saem.':'';
 res.json({mensagem:`${item.titulo}: ${d.ativo?'ligada':'desligada'}.${aviso}`,config});
}));

// Simular: mostra o que a regra faria agora, com a configuração da tela, sem gravar nem enviar nada.
router.post('/:tipo/simular',asyncRoute(async(req,res)=>{
 const s=sessao(req),tipo=tipoParam(req),d=simularSchema.parse(req.body);
 const config:any=validarConfig(tipo,d.config);
 if(!await responsavelDoEscritorio(s.escritorioId,config))return void res.status(400).json({erro:'Responsável inválido ou de outro escritório'});
 const [g]=await rows<any>('SELECT id,ativo,ativado_em FROM automacoes WHERE escritorio_id=? AND tipo=?',[s.escritorioId,tipo]);
 const agora=new Date(),ligada=Boolean(g?.ativo&&g.ativado_em);
 const r=await rodarRegra({id:g?.id??0,escritorio_id:s.escritorioId,tipo,config:JSON.stringify(config),ativado_em:ligada?g.ativado_em:dataHoraLocal(agora)},{...dependenciasPadrao(agora),simular:true});
 const item=CATALOGO.find(c=>c.tipo===tipo)!;
 res.json({feitas:r.feitas,amostra:r.amostra??[],
  mensagem:r.feitas?`Se rodasse agora: ${resumoResultado(tipo,{feitas:r.feitas,falhas:0})}${r.feitas>=50?' (no máximo 50 por rodada; o restante fica para as seguintes)':''}.`:'Se rodasse agora, não faria nada.',
  observacao:ligada?null:'A regra está desligada: a simulação considera que ela seria ligada agora, então só conta o que já está pendente (o que acontecer depois também entra).',
  unidade:item.unidade});
}));

router.get('/historico',asyncRoute(async(req,res)=>{
 const s=sessao(req);
 const limite=z.coerce.number().int().min(1).max(200).default(50).parse(req.query.limite??undefined);
 const itens=await rows<any>(`SELECT e.id,a.tipo,e.situacao,e.descricao,e.criado_em FROM automacoes_execucoes e JOIN automacoes a ON a.id=e.automacao_id
  WHERE e.escritorio_id=? ORDER BY e.id DESC LIMIT ${limite}`,[s.escritorioId]);
 res.json({itens});
}));

// Executar agora: no máximo uma vez por minuto por escritório.
const ultimaManual=new Map<number,number>();
router.post('/executar',asyncRoute(async(req,res)=>{
 const s=sessao(req),agora=Date.now(),antes=ultimaManual.get(s.escritorioId)||0;
 if(agora-antes<60_000)return void res.status(429).json({erro:'Aguarde um minuto para executar de novo.'});
 ultimaManual.set(s.escritorioId,agora);
 const r=await executarComTrava(s.escritorioId);
 if(!r)return void res.status(409).json({erro:'As automações já estão rodando. Tente de novo em instantes.'});
 const relevantes=r.filter(x=>x.resultado.feitas||x.resultado.falhas||x.resultado.aviso);
 res.json({mensagem:r.length?(relevantes.length?`Pronto: ${relevantes.map(x=>resumoResultado(x.tipo,x.resultado)).join('; ')}.`:'Nada a fazer agora.'):'Nenhuma automação ligada.',
  resultados:r.map(x=>({tipo:x.tipo,...x.resultado}))});
}));

export default router;
