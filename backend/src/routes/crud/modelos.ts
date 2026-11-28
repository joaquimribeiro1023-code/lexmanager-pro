import {z} from '../../config/validacao.js';
import type {Papel} from '../../middleware/security.js';
import {id,optId,optTxt,txt,data,dataOpt,dataDia,documentoValido,normalizarDocumento} from '../../utils/common.js';

const cliente=z.object({tipo:z.enum(['PF','PJ']),nome:txt(),documento:txt(20),email:z.union([z.string().trim().toLowerCase().email().max(191),z.literal(''),z.null()]).optional().transform(v=>v||null),telefone:optTxt(25),observacoes:optTxt(3000)}).strict().superRefine((item,ctx)=>{
 if(!documentoValido(item.tipo,item.documento))ctx.addIssue({code:z.ZodIssueCode.custom,message:item.tipo==='PF'?'CPF inválido':'CNPJ inválido',path:['documento']});
}).transform(item=>({...item,documento:normalizarDocumento(item.tipo,item.documento)}));
const processo=z.object({numero:txt(50),titulo:txt(),cliente_id:id,responsavel_id:id,tribunal:optTxt(120),area:optTxt(90),situacao:z.enum(['ATIVO','SUSPENSO','ENCERRADO','ARQUIVADO']),sigilo:z.coerce.number().int().min(0).max(1).optional().default(0),descricao:optTxt(3000)}).strict();
const prazo=z.object({processo_id:id,responsavel_id:id,titulo:txt(),origem:txt(255),criterio:optTxt(1500),data_final:data,situacao:z.enum(['ABERTO','CONCLUIDO','CANCELADO'])}).strict();
export const prazoInput=prazo.extend({justificativa:optTxt(1500)}).strict();
const tarefa=z.object({titulo:txt(),descricao:optTxt(3000),responsavel_id:id,prioridade:z.enum(['BAIXA','MEDIA','ALTA']),situacao:z.enum(['A_FAZER','EM_ANDAMENTO','CONCLUIDA']),data_entrega:dataOpt}).strict();
const compromisso=z.object({compartilhar_cliente:z.coerce.number().int().min(0).max(1).optional().default(0),titulo:txt(),tipo:z.enum(['AUDIENCIA','REUNIAO','DILIGENCIA','OUTRO']),inicio:data,fim:dataOpt,local:optTxt(200),processo_id:optId,observacoes:optTxt(3000)}).strict().refine(x=>!x.fim||x.fim>=x.inicio,{message:'Fim anterior ao início'});
// Opcionais vazios viram NULL. Valor em reais com no máximo duas casas.
const dataDiaOpt=z.union([dataDia,z.literal(''),z.null()]).optional().transform(v=>v||null);
const dinheiroOpt=z.union([z.coerce.number().min(0).max(9999999999.99),z.literal(''),z.null()]).optional().transform(v=>v===''||v==null?null:Math.round(Number(v)*100)/100);
// Financeiro (padrão do OfficeManager): categoria, centro de custo e data em que foi pago.
const lancamento=z.object({compartilhar_cliente:z.coerce.number().int().min(0).max(1).optional().default(0),descricao:txt(),categoria:optTxt(80),centro_custo:optTxt(80),tipo:z.enum(['RECEITA','DESPESA']),valor:z.coerce.number().positive().max(9999999999.99).multipleOf(0.01,'Informe o valor com no máximo duas casas decimais'),vencimento:dataDia,status:z.enum(['PENDENTE','PAGO']),pago_em:dataDiaOpt,cliente_id:optId}).strict();
// Na criação, "repetir_meses" gera o mesmo lançamento nos meses seguintes (mensalidade, aluguel, salário).
export const lancamentoNovo=lancamento.extend({repetir_meses:z.coerce.number().int().min(1).max(36).optional()}).strict();
// Horas trabalhadas (timesheet): base do faturamento por hora e do relatório "recebido por hora".
const apontamento=z.object({usuario_id:id,cliente_id:optId,processo_id:optId,data:dataDia,minutos:z.coerce.number().int().min(1,'Informe ao menos 1 minuto').max(1440,'No máximo 24 horas por lançamento'),descricao:txt(255),faturavel:z.coerce.number().int().min(0).max(1).optional().default(1),valor_hora:dinheiroOpt}).strict();
// Contrato de honorários com o cliente; as parcelas vão para o Financeiro (POST /contratos/:id/parcelas).
const contrato=z.object({titulo:txt(),numero:optTxt(60),tipo:z.enum(['FIXO','MENSAL','EXITO','MISTO','OUTRO']),cliente_id:id,processo_id:optId,valor:dinheiroOpt,percentual_exito:z.union([z.coerce.number().min(0).max(100),z.literal(''),z.null()]).optional().transform(v=>v===''||v==null?null:Math.round(Number(v)*100)/100),inicio:dataDia,fim:dataDiaOpt,situacao:z.enum(['VIGENTE','ENCERRADO','CANCELADO']),observacoes:optTxt(3000)}).strict().refine(x=>!x.fim||x.fim>=x.inicio,{message:'Fim anterior ao início',path:['fim']});
// Funil comercial (CRM): oportunidade ganha vira contrato de honorários (POST /oportunidades/:id/contrato).
const oportunidade=z.object({titulo:txt(),cliente_id:optId,contato:optTxt(190),area:optTxt(90),valor:dinheiroOpt,previsao:dataDiaOpt,responsavel_id:optId,situacao:z.enum(['PROSPECCAO','PROPOSTA','NEGOCIACAO','GANHA','PERDIDA']),observacoes:optTxt(3000)}).strict();

export type Modulo={
 table:'clientes'|'processos'|'prazos'|'tarefas'|'agenda'|'lancamentos'|'apontamentos'|'contratos'|'oportunidades',
 schema:z.ZodTypeAny,
 select:string,
 search:string,
 refs?:Array<{field:string,table:'clientes'|'usuarios'|'processos'}>,
 allowed:Papel[],
 canWrite?:Papel[],
 status?:string[],
 softDelete?:boolean,
 // Perfis que excluem de vez (DELETE /:id), sempre dentro do escopo de gravação do perfil.
 excluir?:Papel[]
};
const EQUIPE:Papel[]=['ADMIN','ADVOGADO','ESTAGIARIO','FINANCEIRO','SECRETARIA'];

// Tabelas, campos e referências vêm apenas deste registro interno, nunca da requisição.
export const modules:Record<string,Modulo>={
 clientes:{table:'clientes',schema:cliente,select:'t.*, t.nome AS rotulo',search:'t.nome LIKE ? OR t.documento LIKE ?',softDelete:true,allowed:['ADMIN','ADVOGADO','SECRETARIA']},
 processos:{table:'processos',schema:processo,select:'t.*, c.nome AS cliente_nome, u.nome AS responsavel_nome',search:'t.titulo LIKE ? OR t.numero LIKE ?',allowed:['ADMIN','ADVOGADO','ESTAGIARIO','SECRETARIA'],refs:[{field:'cliente_id',table:'clientes'},{field:'responsavel_id',table:'usuarios'}]},
 prazos:{table:'prazos',schema:prazo,select:'t.*, p.numero AS processo_numero, u.nome AS responsavel_nome',search:'t.titulo LIKE ? OR t.origem LIKE ?',allowed:['ADMIN','ADVOGADO','ESTAGIARIO','SECRETARIA'],refs:[{field:'processo_id',table:'processos'},{field:'responsavel_id',table:'usuarios'}],status:['ABERTO','CONCLUIDO','CANCELADO']},
 tarefas:{table:'tarefas',schema:tarefa,select:'t.*, u.nome AS responsavel_nome',search:'t.titulo LIKE ?',allowed:['ADMIN','ADVOGADO','ESTAGIARIO','SECRETARIA'],refs:[{field:'responsavel_id',table:'usuarios'}],status:['A_FAZER','EM_ANDAMENTO','CONCLUIDA']},
 agenda:{table:'agenda',schema:compromisso,select:'t.*, p.numero AS processo_numero',search:'t.titulo LIKE ? OR t.local LIKE ?',allowed:['ADMIN','ADVOGADO','ESTAGIARIO','SECRETARIA'],refs:[{field:'processo_id',table:'processos'}]},
 financeiro:{table:'lancamentos',schema:lancamento,select:'t.*, c.nome AS cliente_nome',search:'t.descricao LIKE ?',refs:[{field:'cliente_id',table:'clientes'}],allowed:['ADMIN','FINANCEIRO'],canWrite:['ADMIN','FINANCEIRO'],excluir:['ADMIN','FINANCEIRO'],status:['PENDENTE','PAGO']},
 // ---- Mecânicas trazidas do OfficeManager (23/11/2026) ----
 horas:{table:'apontamentos',schema:apontamento,select:'t.*, c.nome AS cliente_nome, u.nome AS usuario_nome, p.numero AS processo_numero',search:'t.descricao LIKE ? OR c.nome LIKE ?',allowed:EQUIPE,canWrite:EQUIPE,excluir:EQUIPE,refs:[{field:'usuario_id',table:'usuarios'},{field:'cliente_id',table:'clientes'},{field:'processo_id',table:'processos'}]},
 contratos:{table:'contratos',schema:contrato,select:'t.*, c.nome AS cliente_nome, p.numero AS processo_numero, (SELECT COUNT(*) FROM lancamentos l WHERE l.escritorio_id=t.escritorio_id AND l.contrato_id=t.id) AS parcelas',search:'t.titulo LIKE ? OR t.numero LIKE ? OR c.nome LIKE ?',allowed:['ADMIN','ADVOGADO','FINANCEIRO'],canWrite:['ADMIN','ADVOGADO','FINANCEIRO'],excluir:['ADMIN'],refs:[{field:'cliente_id',table:'clientes'},{field:'processo_id',table:'processos'}],status:['VIGENTE','ENCERRADO','CANCELADO']},
 oportunidades:{table:'oportunidades',schema:oportunidade,select:'t.*, c.nome AS cliente_nome, u.nome AS responsavel_nome, (SELECT MIN(ct.id) FROM contratos ct WHERE ct.escritorio_id=t.escritorio_id AND ct.oportunidade_id=t.id) AS contrato_id',search:'t.titulo LIKE ? OR t.contato LIKE ?',allowed:['ADMIN','ADVOGADO','SECRETARIA'],canWrite:['ADMIN','ADVOGADO','SECRETARIA'],excluir:['ADMIN','ADVOGADO'],refs:[{field:'cliente_id',table:'clientes'},{field:'responsavel_id',table:'usuarios'}],status:['PROSPECCAO','PROPOSTA','NEGOCIACAO','GANHA','PERDIDA']}
};
