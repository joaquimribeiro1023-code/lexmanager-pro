import type {PoolConnection} from 'mysql2/promise';
import {pool,rows,run} from '../config/database.js';
import {z} from '../config/validacao.js';
import {emailConfigurado,enviarTexto,urlPublica} from './email.js';
import {dataLocal,diasEntre} from './notificacoes.js';

// Automações do escritório: regras prontas ("quando X, faça Y") que o administrador liga e ajusta.
// Cada ação feita fica em automacoes_execucoes com uma chave única, então a mesma ação nunca se
// repete (reinício do servidor, duas instâncias ou o botão "Executar agora" no meio da rodada).
// Regras de evento só olham o que aconteceu depois de ligadas, para não disparar um lote antigo.
// Avisos à equipe vão para o botão "Avisos" do sistema e, se o e-mail estiver configurado, por e-mail.
// E-mails a clientes só saem em dia útil e no horário comercial (AUTOMACOES_HORARIO_CLIENTE, padrão 8-18).
// No modo simulação nada é gravado nem enviado: a regra só conta o que faria.

export const TIPOS=['PRAZO_VENCIDO_AVISO','PRAZO_RESPONSAVEL_INATIVO','PROCESSO_PARADO_TAREFA','PROCESSO_ENCERRADO_TAREFAS','AUDIENCIA_LEMBRETE',
 'PUBLICACAO_AVISAR_RESPONSAVEL','PUBLICACAO_TAREFA_ANALISE','PUBLICACAO_NAO_LIDA',
 'PARCELA_VENCENDO_LEMBRETE','PARCELA_ATRASADA_LEMBRETE','CONTRATO_FIM_TAREFA','EXITO_COBRAR','HORAS_RESUMO_MENSAL',
 'CLIENTE_NOVO_TAREFAS','OPORTUNIDADE_PARADA','DOCUMENTO_CLIENTE_AVISO','SOLICITACAO_PENDENTE','CONVITE_EXPIRADO'] as const;
export type TipoAutomacao=typeof TIPOS[number];
export type Enviador=(destino:string,assunto:string,mensagem:string)=>Promise<void>;

/** Máximo de ações por regra em cada rodada (a sobra fica para a rodada seguinte). */
export const LIMITE_POR_RODADA=50;
const INTERVALO=15*60_000;
const MAX_AMOSTRA=10;

const idOpcional=z.union([z.coerce.number().int().positive(),z.literal(''),z.null()]).optional().transform(v=>v||null);
const inteiro=(min:number,max:number,padrao:number,rotulo:string)=>z.coerce.number({message:`${rotulo}: informe um número`}).int(`${rotulo}: use um número inteiro`).min(min,`${rotulo}: mínimo ${min}`).max(max,`${rotulo}: máximo ${max}`).default(padrao);
const listaTarefas=(padrao:string[])=>z.array(z.string().trim().min(3,'Cada tarefa precisa de pelo menos 3 letras').max(120,'Cada tarefa pode ter até 120 caracteres'))
 .min(1,'Informe pelo menos uma tarefa').max(10,'No máximo 10 tarefas').default(padrao);

export const SCHEMAS={
 PRAZO_VENCIDO_AVISO:z.object({avisar_admin:z.boolean().default(true)}).strict(),
 PRAZO_RESPONSAVEL_INATIVO:z.object({}).strict(),
 PROCESSO_PARADO_TAREFA:z.object({dias:inteiro(15,365,60,'Dias sem movimentação'),prazo_dias:inteiro(1,60,5,'Prazo da tarefa'),responsavel_id:idOpcional}).strict(),
 PROCESSO_ENCERRADO_TAREFAS:z.object({
  tarefas:listaTarefas(['Prestar contas ao cliente','Devolver documentos originais ao cliente','Arquivar o processo no escritório']),
  prazo_dias:inteiro(1,60,10,'Prazo das tarefas'),responsavel_id:idOpcional}).strict(),
 AUDIENCIA_LEMBRETE:z.object({incluir_reunioes:z.boolean().default(false),avisar_cliente:z.boolean().default(false)}).strict(),
 PUBLICACAO_AVISAR_RESPONSAVEL:z.object({avisar_admin_sem_processo:z.boolean().default(false)}).strict(),
 PUBLICACAO_TAREFA_ANALISE:z.object({prazo_dias:inteiro(1,30,1,'Prazo da tarefa'),responsavel_id:idOpcional}).strict(),
 PUBLICACAO_NAO_LIDA:z.object({dias:inteiro(1,30,2,'Dias sem leitura')}).strict(),
 PARCELA_VENCENDO_LEMBRETE:z.object({dias_antes:inteiro(1,15,3,'Dias antes do vencimento')}).strict(),
 PARCELA_ATRASADA_LEMBRETE:z.object({dias_atraso:inteiro(1,60,3,'Dias de atraso')}).strict(),
 CONTRATO_FIM_TAREFA:z.object({dias_antes:inteiro(7,120,30,'Dias antes do fim'),responsavel_id:idOpcional}).strict(),
 EXITO_COBRAR:z.object({prazo_dias:inteiro(1,60,5,'Prazo da tarefa'),responsavel_id:idOpcional}).strict(),
 HORAS_RESUMO_MENSAL:z.object({avisar_financeiro:z.boolean().default(true)}).strict(),
 CLIENTE_NOVO_TAREFAS:z.object({
  tarefas:listaTarefas(['Coletar documentos pessoais do cliente','Enviar contrato de honorários para assinatura','Colher procuração assinada']),
  prazo_dias:inteiro(1,60,7,'Prazo das tarefas'),responsavel_id:idOpcional}).strict(),
 OPORTUNIDADE_PARADA:z.object({dias:inteiro(3,90,15,'Dias sem movimentação'),prazo_dias:inteiro(1,30,2,'Prazo da tarefa')}).strict(),
 DOCUMENTO_CLIENTE_AVISO:z.object({}).strict(),
 SOLICITACAO_PENDENTE:z.object({dias:inteiro(1,30,2,'Dias pendente')}).strict(),
 CONVITE_EXPIRADO:z.object({}).strict()
} satisfies Record<TipoAutomacao,z.ZodType>;
export type ConfigDe<T extends TipoAutomacao>=z.output<typeof SCHEMAS[T]>;

/** Valida a configuração vinda da tela (ou do banco) e completa com os valores padrão. */
export function validarConfig<T extends TipoAutomacao>(tipo:T,config:unknown):ConfigDe<T>{
 return SCHEMAS[tipo].parse(config??{}) as ConfigDe<T>;
}
/** Configuração gravada no banco; se estiver ilegível, volta ao padrão em vez de travar a regra. */
export function lerConfig<T extends TipoAutomacao>(tipo:T,texto:unknown):ConfigDe<T>{
 try{return validarConfig(tipo,typeof texto==='string'&&texto?JSON.parse(texto):{});}catch{return validarConfig(tipo,{});}
}

type Campo={chave:string;rotulo:string;tipo:'numero'|'usuario'|'lista'|'booleano';min?:number;max?:number;sufixo?:string;ajuda?:string};
export interface ItemCatalogo{tipo:TipoAutomacao;grupo:string;titulo:string;quando:string;entao:string;observacao:string;
 /** Envia e-mail a clientes: só em dia útil e horário comercial, e exige e-mail configurado. */
 cliente:boolean;unidade:string;campos:Campo[]}
const numero=(chave:string,rotulo:string,min:number,max:number,sufixo='dias'):Campo=>({chave,rotulo,tipo:'numero',min,max,sufixo});
const responsavel=(rotulo:string,ajuda:string):Campo=>({chave:'responsavel_id',rotulo,tipo:'usuario',ajuda});
const AVISO_EQUIPE=' O aviso aparece no botão "Avisos" do sistema e também chega por e-mail quando o envio estiver configurado.';

// Texto da tela. "campos" descreve o formulário de cada regra (a tela é montada a partir daqui).
export const CATALOGO:ItemCatalogo[]=[
 {tipo:'PRAZO_VENCIDO_AVISO',grupo:'Prazos e processos',titulo:'Avisar prazo vencido',
  quando:'Um prazo passa da data final e continua em aberto',entao:'Avisa o responsável (e os administradores) no mesmo dia',
  observacao:'Considera prazos vencidos nos últimos 7 dias. Se a data do prazo for alterada, avisa de novo quando vencer.'+AVISO_EQUIPE,
  cliente:false,unidade:'aviso(s) de prazo vencido',campos:[{chave:'avisar_admin',rotulo:'Avisar também os administradores',tipo:'booleano'}]},
 {tipo:'PRAZO_RESPONSAVEL_INATIVO',grupo:'Prazos e processos',titulo:'Prazo com responsável desativado',
  quando:'Um prazo em aberto está com alguém cuja conta foi desativada',entao:'Avisa os administradores para passar o prazo a outra pessoa',
  observacao:'Confere todos os prazos em aberto, inclusive os cadastrados antes de a regra ser ligada. Um aviso por prazo e responsável.'+AVISO_EQUIPE,cliente:false,unidade:'aviso(s) enviado(s)',campos:[]},
 {tipo:'AUDIENCIA_LEMBRETE',grupo:'Prazos e processos',titulo:'Lembrete de audiência',
  quando:'Há audiência no próximo dia útil',entao:'Lembra o responsável pelo processo (e, se quiser, o cliente)',
  observacao:'Na sexta-feira, lembra também as do fim de semana e da segunda. O cliente só recebe se o compromisso estiver marcado para aparecer no portal; o e-mail traz o tipo, a data, o horário e o local, sem as observações internas.',
  cliente:false,unidade:'lembrete(s) enviado(s)',
  campos:[{chave:'incluir_reunioes',rotulo:'Incluir reuniões, além das audiências',tipo:'booleano'},
   {chave:'avisar_cliente',rotulo:'Enviar lembrete por e-mail ao cliente (só em dia útil, no horário comercial)',tipo:'booleano'}]},
 {tipo:'PROCESSO_PARADO_TAREFA',grupo:'Prazos e processos',titulo:'Revisar processo parado',
  quando:'Um processo ativo fica sem movimentação no sistema',entao:'Cria uma tarefa de revisão para o responsável',
  observacao:'Conta como movimentação: publicação, prazo, compromisso, documento ou alteração no processo. Repete a cada período sem movimentação.',
  cliente:false,unidade:'tarefa(s) criada(s)',
  campos:[numero('dias','Dias sem movimentação',15,365),numero('prazo_dias','Prazo para a revisão',1,60),responsavel('Responsável pela tarefa','Em branco: o responsável pelo processo.')]},
 {tipo:'PROCESSO_ENCERRADO_TAREFAS',grupo:'Prazos e processos',titulo:'Tarefas de encerramento',
  quando:'Um processo é marcado como encerrado',entao:'Cria a lista de tarefas de encerramento',
  observacao:'Vale para processos encerrados depois que a regra for ligada.',cliente:false,unidade:'processo(s) com tarefas criadas',
  campos:[{chave:'tarefas',rotulo:'Tarefas (uma por linha, até 10)',tipo:'lista'},numero('prazo_dias','Prazo das tarefas',1,60),responsavel('Responsável pelas tarefas','Em branco: o responsável pelo processo.')]},

 {tipo:'PUBLICACAO_AVISAR_RESPONSAVEL',grupo:'Publicações do DJEN',titulo:'Avisar sobre publicação nova',
  quando:'Chega uma publicação do DJEN ligada a um processo',entao:'Avisa o advogado responsável pelo processo',
  observacao:'O aviso traz só o número do processo, o tribunal e a data, sem o texto da intimação nem o nome do cliente.'+AVISO_EQUIPE,
  cliente:false,unidade:'aviso(s) enviado(s)',
  campos:[{chave:'avisar_admin_sem_processo',rotulo:'Avisar também os administradores quando a publicação não estiver ligada a processo ou o processo não tiver responsável',tipo:'booleano'}]},
 {tipo:'PUBLICACAO_TAREFA_ANALISE',grupo:'Publicações do DJEN',titulo:'Tarefa para analisar publicação',
  quando:'Chega uma publicação do DJEN',entao:'Cria a tarefa "Analisar publicação" para o responsável',
  observacao:'A tarefa lembra de ler a publicação e cadastrar o prazo; ela não calcula prazo sozinha.',cliente:false,unidade:'tarefa(s) criada(s)',
  campos:[numero('prazo_dias','Prazo da tarefa',1,30),responsavel('Responsável pela tarefa','Em branco: o responsável pelo processo.')]},
 {tipo:'PUBLICACAO_NAO_LIDA',grupo:'Publicações do DJEN',titulo:'Publicações esquecidas',
  quando:'Há publicações sem leitura há alguns dias',entao:'Avisa os administradores uma vez por dia, com a quantidade',
  observacao:AVISO_EQUIPE.trim(),cliente:false,unidade:'aviso(s) enviado(s)',campos:[numero('dias','Avisar depois de',1,30,'dias sem leitura')]},

 {tipo:'PARCELA_VENCENDO_LEMBRETE',grupo:'Financeiro',titulo:'Lembrar o cliente antes do vencimento',
  quando:'Uma receita compartilhada com o cliente está perto de vencer',entao:'Envia um lembrete por e-mail ao cliente',
  observacao:'Só para lançamentos marcados para aparecer ao cliente no portal. Um lembrete por lançamento, em dia útil e no horário comercial.',
  cliente:true,unidade:'lembrete(s) enviado(s)',campos:[numero('dias_antes','Enviar com antecedência de',1,15)]},
 {tipo:'PARCELA_ATRASADA_LEMBRETE',grupo:'Financeiro',titulo:'Lembrar o cliente de parcela atrasada',
  quando:'Uma receita compartilhada com o cliente passa do vencimento sem pagamento',entao:'Envia um lembrete educado por e-mail ao cliente',
  observacao:'Só para lançamentos marcados para aparecer ao cliente no portal e que vencerem depois que a regra for ligada. Um lembrete por lançamento, em dia útil e no horário comercial.',
  cliente:true,unidade:'lembrete(s) enviado(s)',campos:[numero('dias_atraso','Enviar depois de',1,60,'dias de atraso')]},
 {tipo:'CONTRATO_FIM_TAREFA',grupo:'Financeiro',titulo:'Renovar contrato de honorários',
  quando:'Um contrato vigente está perto da data de fim',entao:'Cria tarefa para renovar ou encerrar o contrato',
  observacao:'Uma tarefa por contrato e data de fim.',cliente:false,unidade:'tarefa(s) criada(s)',
  campos:[numero('dias_antes','Criar a tarefa com antecedência de',7,120),responsavel('Responsável pela tarefa','Em branco: o responsável pelo processo do contrato (sem processo: o administrador).')]},
 {tipo:'EXITO_COBRAR',grupo:'Financeiro',titulo:'Cobrar honorários de êxito',
  quando:'Um processo com contrato de êxito é encerrado',entao:'Cria tarefa para cobrar os honorários de êxito',
  observacao:'Vale para contratos de êxito ou mistos (ou com percentual de êxito) cujo processo for encerrado depois que a regra for ligada.',
  cliente:false,unidade:'tarefa(s) criada(s)',campos:[numero('prazo_dias','Prazo da tarefa',1,60),responsavel('Responsável pela tarefa','Em branco: o responsável pelo processo.')]},
 {tipo:'HORAS_RESUMO_MENSAL',grupo:'Financeiro',titulo:'Resumo mensal de horas',
  quando:'Começa um novo mês',entao:'Envia aos administradores as horas faturáveis do mês anterior, por cliente',
  observacao:'Mostra horas e valor (pela hora cadastrada em cada apontamento).'+AVISO_EQUIPE,cliente:false,unidade:'resumo(s) enviado(s)',
  campos:[{chave:'avisar_financeiro',rotulo:'Enviar também para quem é do Financeiro',tipo:'booleano'}]},

 {tipo:'CLIENTE_NOVO_TAREFAS',grupo:'Clientes, comercial e portal',titulo:'Tarefas para cliente novo',
  quando:'Um cliente é cadastrado',entao:'Cria a lista padrão de tarefas de entrada',
  observacao:'Vale para clientes cadastrados depois que a regra for ligada.',cliente:false,unidade:'cliente(s) com tarefas criadas',
  campos:[{chave:'tarefas',rotulo:'Tarefas (uma por linha, até 10)',tipo:'lista'},numero('prazo_dias','Prazo das tarefas',1,60),responsavel('Responsável pelas tarefas','Em branco: o administrador do escritório.')]},
 {tipo:'OPORTUNIDADE_PARADA',grupo:'Clientes, comercial e portal',titulo:'Retomar oportunidade parada',
  quando:'Uma oportunidade em aberto no funil fica sem movimentação',entao:'Cria tarefa de retorno para o responsável',
  observacao:'Repete a cada período sem movimentação. Oportunidades ganhas ou perdidas não entram. Sem responsável na oportunidade, a tarefa vai para o administrador.',cliente:false,unidade:'tarefa(s) criada(s)',
  campos:[numero('dias','Dias sem movimentação',3,90),numero('prazo_dias','Prazo da tarefa',1,30)]},
 {tipo:'DOCUMENTO_CLIENTE_AVISO',grupo:'Clientes, comercial e portal',titulo:'Avisar o cliente de documento novo',
  quando:'Um documento é compartilhado com o cliente no portal',entao:'Envia e-mail ao cliente avisando que há documento novo no portal',
  observacao:'Só para clientes com acesso ao portal. Vários documentos do mesmo cliente viram um e-mail só. Em dia útil e no horário comercial.',
  cliente:true,unidade:'cliente(s) avisado(s)',campos:[]},
 {tipo:'SOLICITACAO_PENDENTE',grupo:'Clientes, comercial e portal',titulo:'Pedido de acesso esquecido',
  quando:'Um pedido de acesso ao portal ou à equipe fica pendente',entao:'Lembra os administradores de aprovar ou recusar',
  observacao:AVISO_EQUIPE.trim(),cliente:false,unidade:'aviso(s) enviado(s)',campos:[numero('dias','Avisar depois de',1,30,'dias pendente')]},
 {tipo:'CONVITE_EXPIRADO',grupo:'Clientes, comercial e portal',titulo:'Convite do portal expirado',
  quando:'Um convite do portal expira sem ser usado',entao:'Avisa quem convidou, para reenviar',
  observacao:'Vale para convites que expirarem depois que a regra for ligada.'+AVISO_EQUIPE,cliente:false,unidade:'aviso(s) enviado(s)',campos:[]}
];

export interface AutomacaoAtiva{id:number;escritorio_id:number;tipo:TipoAutomacao;config:string|null;ativado_em:string}
export interface Dependencias{enviar:Enviador;agora:Date;baseUrl:string;emailOk:boolean;simular?:boolean;
 /** Só para testes automatizados: não depender do relógio real para o horário comercial. */
 ignorarHorario?:boolean}
export interface ResultadoRegra{feitas:number;falhas:number;aviso?:string;amostra?:string[]}
interface Pessoa{id:number;email:string;nome:string}
interface Ctx{a:AutomacaoAtiva;deps:Dependencias;r:ResultadoRegra}

// ---------- Datas e horário ----------
const pad=(n:number)=>String(n).padStart(2,'0');
export const dataHoraLocal=(d:Date)=>`${dataLocal(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const br=(s:string)=>String(s).slice(0,10).split('-').reverse().join('/');
const brHora=(s:string)=>`${br(s)} às ${String(s).slice(11,16)}`;
const limpa=(s:unknown,max=160)=>String(s??'').replace(/\s+/g,' ').trim().slice(0,max);
export const somarDias=(base:string|Date,dias:number)=>{
 const d=typeof base==='string'?new Date(Number(base.slice(0,4)),Number(base.slice(5,7))-1,Number(base.slice(8,10))):base;
 return dataLocal(new Date(d.getFullYear(),d.getMonth(),d.getDate()+dias));
};
const moeda=(v:unknown)=>Number(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const digitos=(s:unknown)=>String(s??'').replace(/\D/g,'').slice(0,12);

/** Janela de e-mail a clientes, "8-18" = das 8h às 17h59. Valor inválido volta ao padrão. */
export function horarioCliente(texto=process.env.AUTOMACOES_HORARIO_CLIENTE){
 const m=/^\s*(\d{1,2})\s*-\s*(\d{1,2})\s*$/.exec(texto||'');
 const ini=m?Number(m[1]):8,fim=m?Number(m[2]):18;
 return ini>=0&&fim<=24&&ini<fim?{ini,fim}:{ini:8,fim:18};
}
export function diaUtil(dia:string,feriados:Set<string>){
 const [y,m,d]=dia.split('-').map(Number),semana=new Date(y,m-1,d).getDay();
 return semana!==0&&semana!==6&&!feriados.has(dia);
}
export function dentroDoHorario(agora:Date,feriados:Set<string>,janela=horarioCliente()){
 return diaUtil(dataLocal(agora),feriados)&&agora.getHours()>=janela.ini&&agora.getHours()<janela.fim;
}
/** Próximo dia útil depois de "dia" (pula fim de semana e dias sem expediente do escritório). */
export function proximoDiaUtil(dia:string,feriados:Set<string>){
 let d=somarDias(dia,1);
 for(let i=0;i<15&&!diaUtil(d,feriados);i++)d=somarDias(d,1);
 return d;
}
async function feriados(escritorioId:number,de:string,ate:string){
 const r=await rows<any>("SELECT DATE_FORMAT(dia,'%Y-%m-%d') AS dia FROM dias_sem_expediente WHERE escritorio_id=? AND dia BETWEEN ? AND ?",[escritorioId,de,ate]).catch(()=>[]);
 return new Set<string>(r.map(x=>x.dia));
}
/** Regras que escrevem a clientes: fora do horário, nada é reservado (envia no próximo horário). */
async function foraDoHorario(ctx:Ctx){
 if(ctx.deps.simular||ctx.deps.ignorarHorario)return false;
 const hoje=dataLocal(ctx.deps.agora);
 if(dentroDoHorario(ctx.deps.agora,await feriados(ctx.a.escritorio_id,hoje,hoje)))return false;
 const j=horarioCliente();ctx.r.aviso=`Fora do horário comercial (dias úteis, ${j.ini}h às ${j.fim}h): envia no próximo horário`;
 return true;
}

// ---------- Ações ----------
/** Registra a ação antes de executá-la; null = já feita antes. */
async function reservar(a:AutomacaoAtiva,chave:string,descricao:string,conn?:PoolConnection):Promise<number|null>{
 const sql='INSERT IGNORE INTO automacoes_execucoes(automacao_id,escritorio_id,chave,descricao) VALUES(?,?,?,?)';
 const params=[a.id,a.escritorio_id,chave.slice(0,80),limpa(descricao,255)];
 const [r]:any=conn?await conn.execute(sql,params):[await run(sql,params)];
 return r.affectedRows?r.insertId:null;
}
async function marcarFalha(id:number,motivo:string){
 await run("UPDATE automacoes_execucoes SET situacao='FALHA',descricao=? WHERE id=?",[limpa(motivo,255),id]).catch(()=>{});
}
async function jaFeita(a:AutomacaoAtiva,chave:string){
 return (await rows('SELECT 1 FROM automacoes_execucoes WHERE automacao_id=? AND chave=? LIMIT 1',[a.id,chave.slice(0,80)])).length>0;
}
/**
 * Executa uma ação uma única vez. Em simulação só conta. Com "transacao", a reserva e as gravações
 * entram juntas (falha = nada gravado, tenta de novo na próxima rodada). Sem transação, uma falha
 * (ex.: e-mail recusado) fica registrada como FALHA e não se repete, para não mandar mensagem em dobro.
 */
async function acao(ctx:Ctx,chave:string,descricao:string,fazer:(execId:number,conn?:PoolConnection)=>Promise<void>,opcoes:{transacao?:boolean}={}){
 const {a,deps,r}=ctx;
 if(r.feitas+r.falhas>=LIMITE_POR_RODADA)return;
 if(deps.simular){
  if(await jaFeita(a,chave))return;
  r.feitas++;if((r.amostra??=[]).length<MAX_AMOSTRA)r.amostra.push(limpa(descricao,200));return;
 }
 if(opcoes.transacao){
  try{
   const feita=await emTransacao(async c=>{const id=await reservar(a,chave,descricao,c);if(!id)return false;await fazer(id,c);return true;});
   if(feita)r.feitas++;
  }catch(err){r.falhas++;console.error('[AUTOMAÇÕES] Falha em',a.tipo,chave,err instanceof Error?err.message:'erro');}
  return;
 }
 const id=await reservar(a,chave,descricao);
 if(!id)return;
 try{await fazer(id);r.feitas++;}
 catch(err){
  // Migração ainda não aplicada (ex.: tabela de avisos): desfaz a reserva para refazer depois.
  if((err as any)?.code==='ER_NO_SUCH_TABLE'){await run('DELETE FROM automacoes_execucoes WHERE id=?',[id]).catch(()=>{});r.falhas++;r.aviso='Falta aplicar uma migração das automações (veja o README)';return;}
  r.falhas++;await marcarFalha(id,`${descricao} — falha: ${err instanceof Error?err.message:'erro'}`);}
}
async function emTransacao<T>(fn:(c:PoolConnection)=>Promise<T>):Promise<T>{
 const c=await pool.getConnection();
 try{await c.beginTransaction();const r=await fn(c);await c.commit();return r;}
 catch(err){await c.rollback().catch(()=>{});throw err;}
 finally{c.release();}
}
const LINK_SEGURO=/^[a-z0-9-]+\.html(\?[A-Za-z0-9=&_.%-]*)?$/;
/** Aviso no sistema para cada pessoa e, com e-mail configurado, também por e-mail. */
async function avisarEquipe(ctx:Ctx,pessoas:Pessoa[],msg:{titulo:string;texto:string;link:string}){
 const link=LINK_SEGURO.test(msg.link)?msg.link:null;
 const unicos=[...new Map(pessoas.map(p=>[p.id,p])).values()];
 for(const p of unicos)await run('INSERT INTO avisos(escritorio_id,usuario_id,titulo,texto,link) VALUES(?,?,?,?,?)',[ctx.a.escritorio_id,p.id,limpa(msg.titulo,190),String(msg.texto).slice(0,1000),link]);
 if(!ctx.deps.emailOk)return;
 const erros:string[]=[];
 for(const p of unicos){
  try{await ctx.deps.enviar(p.email,msg.titulo,`${msg.texto}\n\n${link?`Abrir no LexManager: ${ctx.deps.baseUrl}/${link}\n\n`:''}Aviso automático configurado pelo administrador do escritório.`);}
  catch(err){erros.push(`${limpa(p.nome,40)}: ${err instanceof Error?err.message:'erro'}`);}
 }
 if(erros.length)throw Error('aviso no sistema entregue; e-mail falhou para '+erros.join('; '));
}
async function enviarCliente(ctx:Ctx,destino:string,assunto:string,texto:string){
 await ctx.deps.enviar(destino,assunto,`${texto}\n\nMensagem automática enviada pelo LexManager em nome do escritório.`);
}

// ---------- Pessoas ----------
const COLS_PESSOA='u.id,u.email,u.nome';
const EQUIPE_ATIVA="u.ativo=1 AND u.email_verificado_em IS NOT NULL AND u.papel<>'CLIENTE'";
async function pessoa(escritorioId:number,id:unknown):Promise<Pessoa|null>{
 if(!id)return null;
 const r=await rows<any>(`SELECT ${COLS_PESSOA} FROM usuarios u WHERE u.id=? AND u.escritorio_id=? AND ${EQUIPE_ATIVA} LIMIT 1`,[id,escritorioId]);
 return r[0]??null;
}
async function administradores(escritorioId:number,comFinanceiro=false):Promise<Pessoa[]>{
 return rows<any>(`SELECT ${COLS_PESSOA} FROM usuarios u WHERE u.escritorio_id=? AND ${EQUIPE_ATIVA} AND u.papel IN (${comFinanceiro?"'ADMIN','FINANCEIRO'":"'ADMIN'"}) ORDER BY u.id`,[escritorioId]);
}
/** Responsável escolhido na regra, se ainda for da equipe ativa do escritório (para tarefas). */
async function responsavelValido(escritorioId:number,id:number|null){
 if(!id)return null;
 const r=await rows("SELECT id FROM usuarios WHERE id=? AND escritorio_id=? AND ativo=1 AND papel<>'CLIENTE' LIMIT 1",[id,escritorioId]);
 return r.length?id:null;
}
async function criarTarefa(c:PoolConnection,escritorioId:number,titulo:string,descricao:string,responsavelId:number|null,entrega:string){
 // tarefas.responsavel_id é obrigatório: sem responsável definido, a tarefa vai para o primeiro administrador ativo.
 responsavelId??=(await rows<any>("SELECT id FROM usuarios WHERE escritorio_id=? AND papel='ADMIN' AND ativo=1 ORDER BY id LIMIT 1",[escritorioId]))[0]?.id??null;
 if(!responsavelId)throw Error('nenhum administrador ativo para receber a tarefa');
 await c.execute("INSERT INTO tarefas(escritorio_id,titulo,descricao,responsavel_id,prioridade,situacao,data_entrega) VALUES(?,?,?,?,'MEDIA','A_FAZER',?)",
  [escritorioId,limpa(titulo,190),descricao,responsavelId,entrega]);
}
const naoFeita=(prefixo:string,expr:string)=>`NOT EXISTS (SELECT 1 FROM automacoes_execucoes ex WHERE ex.automacao_id=? AND ex.chave=CONCAT('${prefixo}',${expr}))`;

// ---------- Regras: prazos e processos ----------

async function prazoVencido(ctx:Ctx){
 const {a,deps}=ctx,cfg=lerConfig('PRAZO_VENCIDO_AVISO',a.config),agora=dataHoraLocal(deps.agora);
 const lista=await rows<any>(`SELECT pz.id,pz.titulo,pz.data_final,pz.responsavel_id,p.numero FROM prazos pz
  LEFT JOIN processos p ON p.id=pz.processo_id AND p.escritorio_id=pz.escritorio_id
  WHERE pz.escritorio_id=? AND pz.situacao='ABERTO' AND pz.data_final<? AND pz.data_final>=DATE_SUB(?,INTERVAL 7 DAY)
   AND ${naoFeita('prazo:',"pz.id,':',DATE_FORMAT(pz.data_final,'%Y%m%d%H%i')")}
  ORDER BY pz.data_final LIMIT ${LIMITE_POR_RODADA}`,[a.escritorio_id,agora,agora,a.id]);
 const admins=cfg.avisar_admin?await administradores(a.escritorio_id):[];
 for(const pz of lista){
  const resp=await pessoa(a.escritorio_id,pz.responsavel_id),destinos=[...(resp?[resp]:[]),...admins];
  const titulo=limpa(pz.titulo,90),proc=pz.numero?` do processo ${limpa(pz.numero,40)}`:'';
  await acao(ctx,`prazo:${pz.id}:${digitos(pz.data_final)}`,`Prazo "${titulo}"${proc} vencido em ${brHora(pz.data_final)} — ${destinos.length?'aviso para '+destinos.map(d=>limpa(d.nome,30)).join(', '):'sem responsável para avisar'}`,
   async()=>{if(destinos.length)await avisarEquipe(ctx,destinos,{titulo:`Prazo vencido: ${titulo}`,
    texto:`O prazo "${titulo}"${proc} venceu em ${brHora(pz.data_final)} e continua em aberto. Confira o cumprimento e registre a conclusão ou a justificativa.`,link:'prazos.html'});});
 }
}

async function prazoResponsavelInativo(ctx:Ctx){
 const {a}=ctx;
 // Todo prazo tem responsável (campo obrigatório); o risco é ele ficar com alguém que saiu (conta desativada).
 const lista=await rows<any>(`SELECT pz.id,pz.titulo,pz.data_final,pz.responsavel_id,p.numero,u.nome AS resp_nome FROM prazos pz
  JOIN usuarios u ON u.id=pz.responsavel_id AND u.escritorio_id=pz.escritorio_id
  LEFT JOIN processos p ON p.id=pz.processo_id AND p.escritorio_id=pz.escritorio_id
  WHERE pz.escritorio_id=? AND pz.situacao='ABERTO' AND u.ativo=0 AND ${naoFeita('prazo:',"pz.id,':',pz.responsavel_id")}
  ORDER BY pz.data_final LIMIT ${LIMITE_POR_RODADA}`,[a.escritorio_id,a.id]);
 if(!lista.length)return;
 const admins=await administradores(a.escritorio_id);
 for(const pz of lista){
  const titulo=limpa(pz.titulo,90),resp=limpa(pz.resp_nome,60);
  await acao(ctx,`prazo:${pz.id}:${pz.responsavel_id}`,`Prazo "${titulo}" (vence ${brHora(pz.data_final)}) com ${resp}, conta desativada — aviso aos administradores`,
   async()=>{if(admins.length)await avisarEquipe(ctx,admins,{titulo:`Prazo com responsável desativado: ${titulo}`,
    texto:`O prazo "${titulo}"${pz.numero?` do processo ${limpa(pz.numero,40)}`:''}, que vence em ${brHora(pz.data_final)}, está com ${resp}, cuja conta foi desativada. Passe o prazo para outra pessoa da equipe.`,link:'prazos.html'});});
 }
}

async function audienciaLembrete(ctx:Ctx){
 const {a,deps}=ctx,cfg=lerConfig('AUDIENCIA_LEMBRETE',a.config),hoje=dataLocal(deps.agora);
 const fer=await feriados(a.escritorio_id,hoje,somarDias(hoje,20));
 const ate=proximoDiaUtil(hoje,fer),de=somarDias(hoje,1);
 const tipos=cfg.incluir_reunioes?"'AUDIENCIA','REUNIAO'":"'AUDIENCIA'";
 const lista=await rows<any>(`SELECT ag.id,ag.tipo,ag.inicio,ag.local,ag.titulo,ag.compartilhar_cliente,p.numero,p.responsavel_id,c.nome AS cliente_nome,c.email AS cliente_email,e.nome AS escritorio_nome
  FROM agenda ag LEFT JOIN processos p ON p.id=ag.processo_id AND p.escritorio_id=ag.escritorio_id
  LEFT JOIN clientes c ON c.id=p.cliente_id AND c.escritorio_id=ag.escritorio_id AND c.ativo=1 JOIN escritorios e ON e.id=ag.escritorio_id
  WHERE ag.escritorio_id=? AND ag.tipo IN (${tipos}) AND DATE(ag.inicio) BETWEEN ? AND ? ORDER BY ag.inicio LIMIT 200`,[a.escritorio_id,de,ate]);
 const rotulo=(t:string)=>t==='AUDIENCIA'?'Audiência':'Reunião';
 let clienteOk=false;
 if(cfg.avisar_cliente){
  if(deps.simular)clienteOk=true;
  else if(!deps.emailOk)ctx.r.aviso='Lembretes aos clientes aguardam o e-mail configurado no servidor';
  else clienteOk=!(await foraDoHorario(ctx));
 }
 for(const ag of lista){
  const quando=brHora(ag.inicio),proc=ag.numero?` · processo ${limpa(ag.numero,40)}`:'';
  const resp=await pessoa(a.escritorio_id,ag.responsavel_id),destinos=resp?[resp]:await administradores(a.escritorio_id);
  await acao(ctx,`agenda:${ag.id}:equipe:${digitos(ag.inicio)}`,`${rotulo(ag.tipo)} ${quando}${proc} — lembrete para ${destinos.map(d=>limpa(d.nome,30)).join(', ')||'ninguém'}`,
   async()=>{if(destinos.length)await avisarEquipe(ctx,destinos,{titulo:`${rotulo(ag.tipo)} ${quando}: ${limpa(ag.titulo,80)}`,
    texto:`Lembrete: ${rotulo(ag.tipo).toLowerCase()} "${limpa(ag.titulo,120)}" em ${quando}${ag.local?` · Local: ${limpa(ag.local,120)}`:''}${proc}.`,link:'agenda.html'});});
  if(!clienteOk||!Number(ag.compartilhar_cliente)||!ag.cliente_email)continue;
  const escritorio=limpa(ag.escritorio_nome,120);
  await acao(ctx,`agenda:${ag.id}:cliente:${digitos(ag.inicio)}`,`${rotulo(ag.tipo)} ${quando} — lembrete por e-mail ao cliente ${limpa(ag.cliente_nome,40)}`,
   async()=>enviarCliente(ctx,ag.cliente_email,`Lembrete: ${rotulo(ag.tipo).toLowerCase()} em ${br(ag.inicio)} — ${escritorio}`,
    [`Olá, ${limpa(ag.cliente_nome,80)}.`,'',`Lembramos que há ${ag.tipo==='AUDIENCIA'?'uma audiência':'uma reunião'} marcada para ${quando}.`,
     ...(ag.local?[`Local: ${limpa(ag.local,160)}`]:[]),...(ag.numero?[`Processo: ${limpa(ag.numero,40)}`]:[]),'','Em caso de dúvida, fale com o escritório.','',escritorio].join('\n')));
 }
}

async function processoParado(ctx:Ctx){
 const {a,deps}=ctx,cfg=lerConfig('PROCESSO_PARADO_TAREFA',a.config),hoje=dataLocal(deps.agora);
 const fixo=await responsavelValido(a.escritorio_id,cfg.responsavel_id);
 // Última movimentação: o que estiver mais recente entre criação, publicação, prazo, compromisso, documento e auditoria.
 const lista=await rows<any>(`SELECT x.* FROM (SELECT p.id,p.numero,p.titulo,p.responsavel_id,DATE(GREATEST(p.criado_em,
    COALESCE((SELECT MAX(pu.criado_em) FROM publicacoes pu WHERE pu.escritorio_id=p.escritorio_id AND pu.processo_id=p.id),p.criado_em),
    COALESCE((SELECT MAX(pz.criado_em) FROM prazos pz WHERE pz.escritorio_id=p.escritorio_id AND pz.processo_id=p.id),p.criado_em),
    COALESCE((SELECT MAX(ag.criado_em) FROM agenda ag WHERE ag.escritorio_id=p.escritorio_id AND ag.processo_id=p.id),p.criado_em),
    COALESCE((SELECT MAX(d.criado_em) FROM documentos d WHERE d.escritorio_id=p.escritorio_id AND d.processo_id=p.id),p.criado_em),
    COALESCE((SELECT MAX(au.criado_em) FROM auditoria au WHERE au.escritorio_id=p.escritorio_id AND au.entidade='processos' AND au.entidade_id=p.id),p.criado_em)
   )) AS ultima
  FROM processos p WHERE p.escritorio_id=? AND p.situacao='ATIVO') x
  WHERE x.ultima<=DATE_SUB(?,INTERVAL ? DAY) ORDER BY x.ultima,x.id`,[a.escritorio_id,hoje,cfg.dias]);
 for(const p of lista){
  const parado=diasEntre(String(p.ultima),hoje),numero=limpa(p.numero,60);
  // Uma tarefa a cada "dias" sem movimentação: aos 60, aos 120... e recomeça quando o processo se mexe.
  const chave=`processo:${p.id}:${String(p.ultima).slice(0,10)}:${Math.floor(parado/cfg.dias)}`;
  const resp=fixo??await responsavelValido(a.escritorio_id,p.responsavel_id);
  await acao(ctx,chave,`Processo ${numero} parado há ${parado} dias — tarefa de revisão`,async(_id,c)=>criarTarefa(c!,a.escritorio_id,`Revisar processo parado: ${numero}`,
   `Sem movimentação no LexManager desde ${br(p.ultima)} (${parado} dias). Confira o andamento nos autos e registre o que encontrou.\nProcesso: ${numero}${p.titulo?' — '+limpa(p.titulo,150):''}\n\nTarefa criada pela automação "Revisar processo parado".`,
   resp,somarDias(deps.agora,cfg.prazo_dias)),{transacao:true});
 }
}

/** Processo encerrado depois de a regra ser ligada (há alteração registrada na auditoria desde então). */
const ENCERRADO_DEPOIS="p.situacao='ENCERRADO' AND EXISTS (SELECT 1 FROM auditoria au WHERE au.escritorio_id=p.escritorio_id AND au.entidade='processos' AND au.entidade_id=p.id AND au.criado_em>=?)";

async function processoEncerrado(ctx:Ctx){
 const {a,deps}=ctx,cfg=lerConfig('PROCESSO_ENCERRADO_TAREFAS',a.config);
 const fixo=await responsavelValido(a.escritorio_id,cfg.responsavel_id),entrega=somarDias(deps.agora,cfg.prazo_dias);
 const lista=await rows<any>(`SELECT p.id,p.numero,p.responsavel_id FROM processos p WHERE p.escritorio_id=? AND ${ENCERRADO_DEPOIS} AND ${naoFeita('processo:',"p.id,':encerrado'")}
  ORDER BY p.id LIMIT ${LIMITE_POR_RODADA}`,[a.escritorio_id,a.ativado_em,a.id]);
 for(const p of lista){
  const numero=limpa(p.numero,60),resp=fixo??await responsavelValido(a.escritorio_id,p.responsavel_id);
  await acao(ctx,`processo:${p.id}:encerrado`,`Processo ${numero} encerrado — ${cfg.tarefas.length} tarefa(s) de encerramento`,async(_id,c)=>{
   for(const t of cfg.tarefas)await criarTarefa(c!,a.escritorio_id,`${t} — ${numero}`,`Encerramento do processo ${numero}.\n\nTarefa criada pela automação "Tarefas de encerramento".`,resp,entrega);
  },{transacao:true});
 }
}

// ---------- Regras: publicações ----------

async function publicacaoAvisar(ctx:Ctx){
 const {a}=ctx,cfg=lerConfig('PUBLICACAO_AVISAR_RESPONSAVEL',a.config);
 // Últimos 7 dias e depois de ligada: não manda um lote de avisos velhos.
 const pubs=await rows<any>(`SELECT pu.id,pu.data_disponibilizacao,pu.sigla_tribunal,pu.tipo_comunicacao,pu.numero_processo_mascara,pu.processo_id,
   p.numero AS processo_numero,p.responsavel_id
  FROM publicacoes pu LEFT JOIN processos p ON p.id=pu.processo_id AND p.escritorio_id=pu.escritorio_id
  WHERE pu.escritorio_id=? AND pu.criado_em>=? AND pu.criado_em>=DATE_SUB(NOW(),INTERVAL 7 DAY) AND ${naoFeita('publicacao:','pu.id')}
  ORDER BY pu.id LIMIT ${LIMITE_POR_RODADA}`,[a.escritorio_id,a.ativado_em,a.id]);
 let admins:Pessoa[]|null=null;
 for(const p of pubs){
  const resp=await pessoa(a.escritorio_id,p.responsavel_id);
  let destinos:Pessoa[]=resp?[resp]:[];
  if(!resp&&cfg.avisar_admin_sem_processo)destinos=admins??=await administradores(a.escritorio_id);
  const numero=limpa(p.processo_numero||p.numero_processo_mascara||'sem número',40);
  const desc=`Publicação ${numero} (${br(p.data_disponibilizacao)})`;
  await acao(ctx,`publicacao:${p.id}`,destinos.length?`${desc} — aviso para ${destinos.map(d=>limpa(d.nome,40)).join(', ')}`:`${desc} — sem responsável para avisar`,
   async()=>{if(destinos.length)await avisarEquipe(ctx,destinos,{titulo:`Nova publicação — processo ${numero}`,
    texto:[`Chegou uma publicação do DJEN${p.processo_id?' em um processo sob sua responsabilidade':' ainda sem processo ligado no sistema'}.`,
     `Processo: ${numero} · Tipo: ${limpa(p.tipo_comunicacao||'Comunicação',60)} · Tribunal: ${limpa(p.sigla_tribunal||'—',20)} · Disponibilizada em ${br(p.data_disponibilizacao)}.`,
     'Confira sempre o prazo nos autos.'].join('\n'),link:'publicacoes.html'});});
 }
}

async function publicacaoTarefa(ctx:Ctx){
 const {a,deps}=ctx,cfg=lerConfig('PUBLICACAO_TAREFA_ANALISE',a.config);
 const fixo=await responsavelValido(a.escritorio_id,cfg.responsavel_id),entrega=somarDias(deps.agora,cfg.prazo_dias);
 const pubs=await rows<any>(`SELECT pu.id,pu.data_disponibilizacao,pu.sigla_tribunal,pu.tipo_comunicacao,pu.numero_processo_mascara,p.numero AS processo_numero,p.responsavel_id
  FROM publicacoes pu LEFT JOIN processos p ON p.id=pu.processo_id AND p.escritorio_id=pu.escritorio_id
  WHERE pu.escritorio_id=? AND pu.criado_em>=? AND ${naoFeita('publicacao:','pu.id')} ORDER BY pu.id LIMIT ${LIMITE_POR_RODADA}`,[a.escritorio_id,a.ativado_em,a.id]);
 for(const p of pubs){
  const numero=limpa(p.processo_numero||p.numero_processo_mascara||'sem número',40),tipo=limpa(p.tipo_comunicacao||'Comunicação',60);
  const resp=fixo??await responsavelValido(a.escritorio_id,p.responsavel_id);
  await acao(ctx,`publicacao:${p.id}`,`Publicação ${numero} (${br(p.data_disponibilizacao)}) — tarefa de análise`,async(_id,c)=>criarTarefa(c!,a.escritorio_id,
   `Analisar publicação: ${numero} (${tipo})`,
   `Publicação do DJEN disponibilizada em ${br(p.data_disponibilizacao)} no ${limpa(p.sigla_tribunal||'tribunal',20)}. Leia em Publicações, confira o prazo nos autos e cadastre-o.\n\nTarefa criada pela automação "Tarefa para analisar publicação".`,
   resp,entrega),{transacao:true});
 }
}

async function publicacaoNaoLida(ctx:Ctx){
 const {a,deps}=ctx,cfg=lerConfig('PUBLICACAO_NAO_LIDA',a.config),hoje=dataLocal(deps.agora);
 const [{n}]=await rows<any>('SELECT COUNT(*) AS n FROM publicacoes WHERE escritorio_id=? AND lida_em IS NULL AND criado_em<=DATE_SUB(?,INTERVAL ? DAY)',[a.escritorio_id,dataHoraLocal(deps.agora),cfg.dias]);
 const total=Number(n);if(!total)return;
 const admins=await administradores(a.escritorio_id);
 await acao(ctx,`nao_lidas:${hoje}`,`${total} publicação(ões) sem leitura há mais de ${cfg.dias} dia(s) — aviso aos administradores`,
  async()=>{if(admins.length)await avisarEquipe(ctx,admins,{titulo:`${total} publicação(ões) sem leitura`,
   texto:`Há ${total} publicação(ões) do DJEN sem leitura há mais de ${cfg.dias} dia(s). Confira se os prazos foram cadastrados.`,link:'publicacoes.html'});});
}

// ---------- Regras: financeiro ----------

const LANCAMENTO_CLIENTE=`FROM lancamentos l JOIN clientes c ON c.id=l.cliente_id AND c.escritorio_id=l.escritorio_id JOIN escritorios e ON e.id=l.escritorio_id
  WHERE l.escritorio_id=? AND l.tipo='RECEITA' AND l.status='PENDENTE' AND l.compartilhar_cliente=1 AND c.ativo=1 AND c.email IS NOT NULL AND c.email<>''`;

async function lembretesCobranca(ctx:Ctx,lista:any[],texto:(l:any)=>string,assunto:string){
 for(const l of lista){
  const escritorio=limpa(l.escritorio_nome,120);
  await acao(ctx,`lancamento:${l.id}`,`Lembrete a ${limpa(l.cliente_nome,60)}: ${limpa(l.descricao,60)} (${moeda(l.valor)}, venc. ${br(l.vencimento)})`,
   async()=>enviarCliente(ctx,l.cliente_email,`${assunto} — ${escritorio}`,[`Olá, ${limpa(l.cliente_nome,80)}.`,'',texto(l),'',
    'Se o pagamento já foi feito, por favor desconsidere esta mensagem. Em caso de dúvida, fale com o escritório.','',escritorio].join('\n')));
 }
}

async function parcelaVencendo(ctx:Ctx){
 const {a,deps}=ctx;
 if(!deps.emailOk&&!deps.simular){ctx.r.aviso='E-mail não configurado no servidor';return;}
 if(await foraDoHorario(ctx))return;
 const cfg=lerConfig('PARCELA_VENCENDO_LEMBRETE',a.config),hoje=dataLocal(deps.agora);
 const lista=await rows<any>(`SELECT l.id,l.descricao,l.valor,l.vencimento,c.nome AS cliente_nome,c.email AS cliente_email,e.nome AS escritorio_nome ${LANCAMENTO_CLIENTE}
   AND l.vencimento BETWEEN ? AND ? AND ${naoFeita('lancamento:','l.id')} ORDER BY l.vencimento,l.id LIMIT ${LIMITE_POR_RODADA}`,[a.escritorio_id,hoje,somarDias(hoje,cfg.dias_antes),a.id]);
 await lembretesCobranca(ctx,lista,l=>`Lembramos que o pagamento abaixo vence em ${br(l.vencimento)}:\n${limpa(l.descricao,160)} — ${moeda(l.valor)}.`,'Lembrete de vencimento');
}

async function parcelaAtrasada(ctx:Ctx){
 const {a,deps}=ctx;
 if(!deps.emailOk&&!deps.simular){ctx.r.aviso='E-mail não configurado no servidor';return;}
 if(await foraDoHorario(ctx))return;
 const cfg=lerConfig('PARCELA_ATRASADA_LEMBRETE',a.config),hoje=dataLocal(deps.agora);
 // Só lançamentos cujo lembrete "cai" depois de a regra ser ligada.
 const lista=await rows<any>(`SELECT l.id,l.descricao,l.valor,l.vencimento,c.nome AS cliente_nome,c.email AS cliente_email,e.nome AS escritorio_nome ${LANCAMENTO_CLIENTE}
   AND l.vencimento<=DATE_SUB(?,INTERVAL ? DAY) AND DATE_ADD(l.vencimento,INTERVAL ? DAY)>=DATE(?) AND ${naoFeita('lancamento:','l.id')}
  ORDER BY l.vencimento,l.id LIMIT ${LIMITE_POR_RODADA}`,[a.escritorio_id,hoje,cfg.dias_atraso,cfg.dias_atraso,a.ativado_em,a.id]);
 await lembretesCobranca(ctx,lista,l=>`Consta em aberto o seguinte pagamento:\n${limpa(l.descricao,160)} — ${moeda(l.valor)} — vencimento em ${br(l.vencimento)}.`,'Lembrete de pagamento');
}

async function contratoFim(ctx:Ctx){
 const {a,deps}=ctx,cfg=lerConfig('CONTRATO_FIM_TAREFA',a.config),hoje=dataLocal(deps.agora);
 const fixo=await responsavelValido(a.escritorio_id,cfg.responsavel_id);
 const lista=await rows<any>(`SELECT ct.id,ct.titulo,ct.numero,ct.fim,c.nome AS cliente_nome,p.responsavel_id FROM contratos ct
  LEFT JOIN clientes c ON c.id=ct.cliente_id AND c.escritorio_id=ct.escritorio_id LEFT JOIN processos p ON p.id=ct.processo_id AND p.escritorio_id=ct.escritorio_id
  WHERE ct.escritorio_id=? AND ct.situacao='VIGENTE' AND ct.fim BETWEEN ? AND ? AND ${naoFeita('contrato:',"ct.id,':fim:',DATE_FORMAT(ct.fim,'%Y%m%d')")}
  ORDER BY ct.fim LIMIT ${LIMITE_POR_RODADA}`,[a.escritorio_id,hoje,somarDias(hoje,cfg.dias_antes),a.id]);
 for(const ct of lista){
  const nome=limpa(ct.titulo,90)+(ct.numero?` (${limpa(ct.numero,30)})`:''),resp=fixo??await responsavelValido(a.escritorio_id,ct.responsavel_id);
  const entrega=String(ct.fim).slice(0,10)<somarDias(hoje,7)?String(ct.fim).slice(0,10):somarDias(ct.fim,-7);
  await acao(ctx,`contrato:${ct.id}:fim:${digitos(ct.fim).slice(0,8)}`,`Contrato ${nome} termina em ${br(ct.fim)} — tarefa de renovação`,async(_id,c)=>criarTarefa(c!,a.escritorio_id,
   `Renovar ou encerrar contrato: ${nome}`,`O contrato de honorários ${nome}${ct.cliente_nome?` com ${limpa(ct.cliente_nome,80)}`:''} termina em ${br(ct.fim)}. Combine a renovação ou o encerramento com o cliente.\n\nTarefa criada pela automação "Renovar contrato de honorários".`,
   resp,entrega),{transacao:true});
 }
}

async function exitoCobrar(ctx:Ctx){
 const {a,deps}=ctx,cfg=lerConfig('EXITO_COBRAR',a.config);
 const fixo=await responsavelValido(a.escritorio_id,cfg.responsavel_id),entrega=somarDias(deps.agora,cfg.prazo_dias);
 const lista=await rows<any>(`SELECT ct.id,ct.titulo,ct.numero,ct.percentual_exito,p.numero AS processo_numero,p.responsavel_id FROM contratos ct
  JOIN processos p ON p.id=ct.processo_id AND p.escritorio_id=ct.escritorio_id
  WHERE ct.escritorio_id=? AND ct.situacao='VIGENTE' AND (ct.tipo IN ('EXITO','MISTO') OR COALESCE(ct.percentual_exito,0)>0) AND ${ENCERRADO_DEPOIS}
   AND ${naoFeita('contrato:',"ct.id,':exito'")} ORDER BY ct.id LIMIT ${LIMITE_POR_RODADA}`,[a.escritorio_id,a.ativado_em,a.id]);
 for(const ct of lista){
  const nome=limpa(ct.titulo,90)+(ct.numero?` (${limpa(ct.numero,30)})`:''),resp=fixo??await responsavelValido(a.escritorio_id,ct.responsavel_id);
  await acao(ctx,`contrato:${ct.id}:exito`,`Processo ${limpa(ct.processo_numero,40)} encerrado — cobrar êxito do contrato ${nome}`,async(_id,c)=>criarTarefa(c!,a.escritorio_id,
   `Cobrar honorários de êxito: ${nome}`,`O processo ${limpa(ct.processo_numero,40)} foi encerrado. Apure o resultado${Number(ct.percentual_exito)>0?` e calcule os ${Number(ct.percentual_exito)}% de êxito`:''} previstos no contrato ${nome} e lance a cobrança no Financeiro.\n\nTarefa criada pela automação "Cobrar honorários de êxito".`,
   resp,entrega),{transacao:true});
 }
}

async function horasResumo(ctx:Ctx){
 const {a,deps}=ctx,cfg=lerConfig('HORAS_RESUMO_MENSAL',a.config);
 const inicioMes=new Date(deps.agora.getFullYear(),deps.agora.getMonth()-1,1),fimMes=new Date(deps.agora.getFullYear(),deps.agora.getMonth(),0);
 const de=dataLocal(inicioMes),ate=dataLocal(fimMes),mes=de.slice(0,7),rotuloMes=`${de.slice(5,7)}/${de.slice(0,4)}`;
 // Só o mês que terminou depois de a regra ser ligada (não manda resumo antigo no dia em que é ligada).
 if(!deps.simular&&somarDias(ate,1)<String(a.ativado_em).slice(0,10))return;
 const linhas=await rows<any>(`SELECT COALESCE(c.nome,'Sem cliente') AS cliente,SUM(ap.minutos) AS minutos,SUM(ap.minutos/60*COALESCE(ap.valor_hora,0)) AS valor
  FROM apontamentos ap LEFT JOIN clientes c ON c.id=ap.cliente_id AND c.escritorio_id=ap.escritorio_id
  WHERE ap.escritorio_id=? AND ap.faturavel=1 AND ap.data BETWEEN ? AND ? GROUP BY c.id,c.nome ORDER BY minutos DESC`,[a.escritorio_id,de,ate]);
 const horas=(m:unknown)=>(Number(m)/60).toLocaleString('pt-BR',{maximumFractionDigits:1});
 const totalMin=linhas.reduce((s,l)=>s+Number(l.minutos),0),totalValor=linhas.reduce((s,l)=>s+Number(l.valor),0);
 const destinos=await administradores(a.escritorio_id,cfg.avisar_financeiro);
 await acao(ctx,`mes:${mes}`,`Resumo de horas de ${rotuloMes}: ${horas(totalMin)} h faturáveis (${moeda(totalValor)})`,async()=>{
  if(!destinos.length)return;
  const detalhe=linhas.length?linhas.slice(0,30).map(l=>`• ${limpa(l.cliente,60)}: ${horas(l.minutos)} h — ${moeda(l.valor)}`).join('\n')+(linhas.length>30?`\n• e mais ${linhas.length-30} cliente(s)`:''):'Nenhuma hora faturável lançada no mês.';
  await avisarEquipe(ctx,destinos,{titulo:`Horas faturáveis de ${rotuloMes}: ${horas(totalMin)} h`,
   texto:`Resumo das horas faturáveis de ${rotuloMes}: ${horas(totalMin)} h, ${moeda(totalValor)} pela hora cadastrada.\n${detalhe}`,link:'horas.html'});
 });
}

// ---------- Regras: clientes, comercial e portal ----------

async function clienteNovo(ctx:Ctx){
 const {a,deps}=ctx,cfg=lerConfig('CLIENTE_NOVO_TAREFAS',a.config);
 const resp=await responsavelValido(a.escritorio_id,cfg.responsavel_id),entrega=somarDias(deps.agora,cfg.prazo_dias);
 const lista=await rows<any>(`SELECT c.id,c.nome FROM clientes c WHERE c.escritorio_id=? AND c.ativo=1 AND c.criado_em>=? AND ${naoFeita('cliente:','c.id')}
  ORDER BY c.id LIMIT ${LIMITE_POR_RODADA}`,[a.escritorio_id,a.ativado_em,a.id]);
 for(const c of lista){
  const nome=limpa(c.nome,60);
  await acao(ctx,`cliente:${c.id}`,`Cliente ${nome} — ${cfg.tarefas.length} tarefa(s) criada(s)`,async(_id,conn)=>{
   for(const t of cfg.tarefas)await criarTarefa(conn!,a.escritorio_id,`${t} — ${nome}`,`Tarefa de entrada do cliente ${nome}.\n\nCriada pela automação "Tarefas para cliente novo".`,resp,entrega);
  },{transacao:true});
 }
}

async function oportunidadeParada(ctx:Ctx){
 const {a,deps}=ctx,cfg=lerConfig('OPORTUNIDADE_PARADA',a.config),hoje=dataLocal(deps.agora);
 const lista=await rows<any>(`SELECT x.* FROM (SELECT o.id,o.titulo,o.contato,o.previsao,o.responsavel_id,c.nome AS cliente_nome,DATE(GREATEST(o.criado_em,
    COALESCE((SELECT MAX(au.criado_em) FROM auditoria au WHERE au.escritorio_id=o.escritorio_id AND au.entidade='oportunidades' AND au.entidade_id=o.id),o.criado_em))) AS ultima
  FROM oportunidades o LEFT JOIN clientes c ON c.id=o.cliente_id AND c.escritorio_id=o.escritorio_id
  WHERE o.escritorio_id=? AND o.situacao IN ('PROSPECCAO','PROPOSTA','NEGOCIACAO')) x
  WHERE x.ultima<=DATE_SUB(?,INTERVAL ? DAY) ORDER BY x.ultima,x.id`,[a.escritorio_id,hoje,cfg.dias]);
 for(const o of lista){
  const parado=diasEntre(String(o.ultima),hoje),titulo=limpa(o.titulo,90);
  const resp=await responsavelValido(a.escritorio_id,o.responsavel_id);
  await acao(ctx,`oportunidade:${o.id}:${String(o.ultima).slice(0,10)}:${Math.floor(parado/cfg.dias)}`,`Oportunidade "${titulo}" parada há ${parado} dias — tarefa de retorno`,
   async(_id,c)=>criarTarefa(c!,a.escritorio_id,`Retomar contato: ${titulo}`,
    `A oportunidade "${titulo}"${o.cliente_nome?` (${limpa(o.cliente_nome,80)})`:''} está sem movimentação há ${parado} dias.${o.contato?` Contato: ${limpa(o.contato,120)}.`:''}${o.previsao&&String(o.previsao).slice(0,10)<hoje?` A previsão de fechamento (${br(o.previsao)}) já passou.`:''}\nAtualize o funil depois do contato.\n\nTarefa criada pela automação "Retomar oportunidade parada".`,
    resp,somarDias(deps.agora,cfg.prazo_dias)),{transacao:true});
 }
}

async function documentoCliente(ctx:Ctx){
 const {a,deps}=ctx;
 if(!deps.emailOk&&!deps.simular){ctx.r.aviso='E-mail não configurado no servidor';return;}
 if(await foraDoHorario(ctx))return;
 // Documento compartilhado depois de ligada: enviado já compartilhado, ou compartilhado depois (auditoria).
 const docs=await rows<any>(`SELECT d.id,d.nome_original,u.id AS usuario_id,u.email,u.nome,e.nome AS escritorio_nome FROM documentos d
  JOIN processos p ON p.id=d.processo_id AND p.escritorio_id=d.escritorio_id
  JOIN usuarios u ON u.escritorio_id=d.escritorio_id AND u.papel='CLIENTE' AND u.cliente_id=p.cliente_id AND u.ativo=1 AND u.email_verificado_em IS NOT NULL
  JOIN escritorios e ON e.id=d.escritorio_id
  WHERE d.escritorio_id=? AND d.compartilhar_cliente=1 AND (d.criado_em>=? OR EXISTS (SELECT 1 FROM auditoria au WHERE au.escritorio_id=d.escritorio_id AND au.acao='COMPARTILHAR_CLIENTE' AND au.entidade='documentos' AND au.entidade_id=d.id AND au.criado_em>=?))
   AND ${naoFeita('documento:',"d.id,':',u.id")} ORDER BY u.id,d.id LIMIT 200`,[a.escritorio_id,a.ativado_em,a.ativado_em,a.id]);
 const porCliente=new Map<number,any[]>();
 for(const d of docs)(porCliente.get(d.usuario_id)??porCliente.set(d.usuario_id,[]).get(d.usuario_id)!).push(d);
 for(const lista of porCliente.values()){
  const u=lista[0],escritorio=limpa(u.escritorio_nome,120),nomes=lista.map(d=>`• ${limpa(d.nome_original,120)}`);
  // Uma ação (e um e-mail) por cliente; as chaves dos demais documentos são gravadas junto.
  await acao(ctx,`documento:${lista[0].id}:${u.id}`,`${lista.length} documento(s) novo(s) no portal — aviso a ${limpa(u.nome,60)}`,async(execId)=>{
   for(const d of lista.slice(1))await reservar(ctx.a,`documento:${d.id}:${u.id}`,`Documento incluído no aviso #${execId}`);
   await enviarCliente(ctx,u.email,`Documento novo no portal — ${escritorio}`,[`Olá, ${limpa(u.nome,80)}.`,'',
    `O escritório disponibilizou ${lista.length===1?'um documento novo':`${lista.length} documentos novos`} para você no portal do cliente:`,...nomes.slice(0,10),...(nomes.length>10?[`• e mais ${nomes.length-10}`]:[]),'',
    `Acesse: ${deps.baseUrl}/portal.html`,'',escritorio].join('\n'));
  });
 }
}

async function solicitacaoPendente(ctx:Ctx){
 const {a,deps}=ctx,cfg=lerConfig('SOLICITACAO_PENDENTE',a.config);
 const lista=await rows<any>(`SELECT s.id,s.tipo,s.solicitado_em,u.nome FROM solicitacoes_acesso s LEFT JOIN usuarios u ON u.id=s.usuario_id AND u.escritorio_id=s.escritorio_id
  WHERE s.escritorio_id=? AND s.status='PENDENTE' AND s.solicitado_em<=DATE_SUB(?,INTERVAL ? DAY) AND ${naoFeita('solicitacao:','s.id')}
  ORDER BY s.id LIMIT ${LIMITE_POR_RODADA}`,[a.escritorio_id,dataHoraLocal(deps.agora),cfg.dias,a.id]);
 if(!lista.length)return;
 const admins=await administradores(a.escritorio_id);
 for(const s of lista){
  const quem=limpa(s.nome||'Uma pessoa',60),tipo=s.tipo==='CLIENTE'?'ao portal do cliente':'à equipe';
  await acao(ctx,`solicitacao:${s.id}`,`Pedido de acesso ${tipo} de ${quem} pendente desde ${br(s.solicitado_em)}`,
   async()=>{if(admins.length)await avisarEquipe(ctx,admins,{titulo:`Pedido de acesso pendente: ${quem}`,
    texto:`${quem} pediu acesso ${tipo} em ${br(s.solicitado_em)} e o pedido ainda aguarda aprovação ou recusa.`,link:'aprovacoes.html'});});
 }
}

async function conviteExpirado(ctx:Ctx){
 const {a,deps}=ctx;
 const lista=await rows<any>(`SELECT cv.id,cv.expira_em,cv.criado_por,c.nome AS cliente_nome FROM convites_clientes cv
  LEFT JOIN clientes c ON c.id=cv.cliente_id AND c.escritorio_id=cv.escritorio_id
  WHERE cv.escritorio_id=? AND cv.utilizado_em IS NULL AND cv.revogado_em IS NULL AND cv.expira_em<? AND cv.expira_em>=? AND ${naoFeita('convite:','cv.id')}
  ORDER BY cv.id LIMIT ${LIMITE_POR_RODADA}`,[a.escritorio_id,dataHoraLocal(deps.agora),a.ativado_em,a.id]);
 for(const cv of lista){
  const quem=await pessoa(a.escritorio_id,cv.criado_por),destinos=quem?[quem]:await administradores(a.escritorio_id),cliente=limpa(cv.cliente_nome||'cliente',80);
  await acao(ctx,`convite:${cv.id}`,`Convite do portal para ${cliente} expirou em ${br(cv.expira_em)} — aviso para ${destinos.map(d=>limpa(d.nome,30)).join(', ')||'ninguém'}`,
   async()=>{if(destinos.length)await avisarEquipe(ctx,destinos,{titulo:`Convite do portal expirou: ${cliente}`,
    texto:`O convite de acesso ao portal enviado para ${cliente} expirou em ${brHora(cv.expira_em)} sem ser usado. Se ainda for o caso, envie um novo convite.`,link:'portal-admin.html'});});
 }
}

const REGRAS:Record<TipoAutomacao,(ctx:Ctx)=>Promise<void>>={
 PRAZO_VENCIDO_AVISO:prazoVencido,PRAZO_RESPONSAVEL_INATIVO:prazoResponsavelInativo,PROCESSO_PARADO_TAREFA:processoParado,
 PROCESSO_ENCERRADO_TAREFAS:processoEncerrado,AUDIENCIA_LEMBRETE:audienciaLembrete,
 PUBLICACAO_AVISAR_RESPONSAVEL:publicacaoAvisar,PUBLICACAO_TAREFA_ANALISE:publicacaoTarefa,PUBLICACAO_NAO_LIDA:publicacaoNaoLida,
 PARCELA_VENCENDO_LEMBRETE:parcelaVencendo,PARCELA_ATRASADA_LEMBRETE:parcelaAtrasada,CONTRATO_FIM_TAREFA:contratoFim,EXITO_COBRAR:exitoCobrar,
 HORAS_RESUMO_MENSAL:horasResumo,CLIENTE_NOVO_TAREFAS:clienteNovo,OPORTUNIDADE_PARADA:oportunidadeParada,
 DOCUMENTO_CLIENTE_AVISO:documentoCliente,SOLICITACAO_PENDENTE:solicitacaoPendente,CONVITE_EXPIRADO:conviteExpirado
};

/** Roda uma regra (ou a simula, com deps.simular). */
export async function rodarRegra(a:AutomacaoAtiva,deps:Dependencias):Promise<ResultadoRegra>{
 const ctx:Ctx={a,deps,r:{feitas:0,falhas:0}};
 await REGRAS[a.tipo](ctx);
 return ctx.r;
}

/** Frase curta gravada em ultimo_resultado. */
export function resumoResultado(tipo:TipoAutomacao,r:ResultadoRegra){
 const unidade=CATALOGO.find(c=>c.tipo===tipo)!.unidade;
 const partes=[];
 if(r.feitas)partes.push(`${r.feitas} ${unidade}`);
 if(r.falhas)partes.push(`${r.falhas} falha(s)`);
 if(r.aviso)partes.push(r.aviso);
 return partes.length?partes.join('; '):'Nada a fazer';
}

export function dependenciasPadrao(agora=new Date()):Dependencias{
 return {enviar:enviarTexto,agora,baseUrl:urlPublica(),emailOk:emailConfigurado()};
}

/** Roda as regras ligadas (de um escritório ou de todos com assinatura em dia). Exige a trava. */
async function executarRegras(escritorioId:number|null,deps:Dependencias){
 const filtro=escritorioId?' AND a.escritorio_id=?':'';
 // Temporário, para testes: AUTOMACOES_IGNORAR_ASSINATURA=true roda as regras mesmo sem assinatura em dia.
 const assinatura=process.env.AUTOMACOES_IGNORAR_ASSINATURA==='true'?'':" AND s.status NOT IN ('SUSPENSA','CANCELADA','ATRASADA') AND (s.data_fim IS NULL OR s.data_fim>=NOW())";
 const ativas=await rows<any>(`SELECT a.id,a.escritorio_id,a.tipo,a.config,a.ativado_em FROM automacoes a
  JOIN assinaturas s ON s.id=(SELECT MAX(s2.id) FROM assinaturas s2 WHERE s2.escritorio_id=a.escritorio_id)
  WHERE a.ativo=1 AND a.ativado_em IS NOT NULL${assinatura}${filtro}
  ORDER BY a.escritorio_id,a.id`,escritorioId?[escritorioId]:[]);
 const resultados:{tipo:TipoAutomacao;escritorio_id:number;resultado:ResultadoRegra}[]=[];
 for(const a of ativas as AutomacaoAtiva[]){
  if(!(TIPOS as readonly string[]).includes(a.tipo))continue;
  let r:ResultadoRegra;
  try{r=await rodarRegra(a,deps);}
  catch(err){console.error('[AUTOMAÇÕES] Erro na regra',a.tipo,a.id,err instanceof Error?err.message:'erro');r={feitas:0,falhas:1,aviso:'Erro ao executar a regra; veja o log do servidor'};}
  await run('UPDATE automacoes SET ultima_execucao_em=NOW(),ultimo_resultado=? WHERE id=?',[resumoResultado(a.tipo,r).slice(0,255),a.id]);
  resultados.push({tipo:a.tipo,escritorio_id:a.escritorio_id,resultado:r});
 }
 return resultados;
}

const TRAVA='lexmanager_automacoes';
/** Roda com a trava do MySQL (uma rodada por vez em todas as instâncias). null = outra rodada em andamento. */
export async function executarComTrava(escritorioId:number|null,deps:Dependencias=dependenciasPadrao()){
 const conn=await pool.getConnection();
 try{
  // A trava leva o nome do banco: bancos diferentes no mesmo MySQL (ex.: testes) não se bloqueiam.
  const [[l]]:any=await conn.query('SELECT GET_LOCK(CONCAT(?,DATABASE()),0) AS ok',[TRAVA+':']);
  if(Number(l.ok)!==1)return null;
  try{return await executarRegras(escritorioId,deps);}
  finally{await conn.query('SELECT RELEASE_LOCK(CONCAT(?,DATABASE()))',[TRAVA+':']).catch(()=>{});}
 }finally{conn.release();}
}

/** Liga a rodada periódica (chamado no boot do servidor). */
export function iniciarAutomacoes(){
 if(process.env.AUTOMACOES_ATIVAS==='false'){console.log('[AUTOMAÇÕES] Desligadas por AUTOMACOES_ATIVAS=false');return ()=>{};}
 let emAndamento:Promise<void>|undefined,parado=false,avisouTabela=false;
 const executar=async()=>{
  try{
   const r=await executarComTrava(null);
   const feitas=r?.reduce((s,x)=>s+x.resultado.feitas,0)||0,falhas=r?.reduce((s,x)=>s+x.resultado.falhas,0)||0;
   if(feitas||falhas)console.log(`[AUTOMAÇÕES] ${feitas} ação(ões) feita(s), ${falhas} falha(s)`);
  }catch(err:any){
   if(err?.code==='ER_NO_SUCH_TABLE'){if(!avisouTabela)console.warn('[AUTOMAÇÕES] Aguardando as migrações das automações (veja o README)');avisouTabela=true;return;}
   console.error('[AUTOMAÇÕES] Erro na rodada:',err instanceof Error?err.message:'erro');
  }
 };
 const ciclo=()=>{if(parado||emAndamento)return;emAndamento=executar().finally(()=>{emAndamento=undefined;});};
 const primeiro=setTimeout(ciclo,2*60_000);primeiro.unref();
 const intervalo=setInterval(ciclo,INTERVALO);intervalo.unref();
 console.log('[AUTOMAÇÕES] Ativas (rodada a cada 15 minutos)');
 return async()=>{parado=true;clearTimeout(primeiro);clearInterval(intervalo);await emAndamento;};
}
