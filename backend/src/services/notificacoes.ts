import {rows,run} from '../config/database.js';
import {emailConfigurado,enviarTexto,urlPublica} from './email.js';

// Resumo diário por e-mail: prazos, compromissos e tarefas próximos do vencimento.
// Um único e-mail por usuário e dia; a tabela notificacoes_enviadas impede duplicidade
// mesmo com reinício do servidor ou duas instâncias. É um lembrete de apoio: não substitui
// a conferência dos prazos nos autos. O e-mail não traz nome de cliente nem descrição do caso.

export const TIPO_RESUMO='RESUMO_DIARIO';
const DIAS_PRAZO=3;      // prazos que vencem nos próximos N dias (mais os vencidos recentes)
const DIAS_AGENDA=2;     // compromissos de hoje até daqui a N dias
const DIAS_TAREFA=2;
const DIAS_VENCIDOS=30;  // prazos/tarefas vencidos há mais tempo não entram mais no resumo

export interface PrazoAviso{titulo:string;data_final:string;numero:string}
export interface CompromissoAviso{titulo:string;tipo:string;inicio:string;local:string|null;numero:string|null}
export interface TarefaAviso{titulo:string;data_entrega:string}
export interface ItensResumo{prazos:PrazoAviso[];agenda:CompromissoAviso[];tarefas:TarefaAviso[]}
export type Enviador=(destino:string,assunto:string,mensagem:string)=>Promise<void>;

const pad=(n:number)=>String(n).padStart(2,'0');
/** AAAA-MM-DD no fuso do servidor. */
export const dataLocal=(d:Date)=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const meiaNoite=(d:Date,somar=0)=>dataLocal(new Date(d.getFullYear(),d.getMonth(),d.getDate()+somar))+' 00:00:00';
/** Dias de calendário de a até b (AAAA-MM-DD); negativo quando b já passou. Sem fuso. */
export function diasEntre(a:string,b:string){
 const [ay,am,ad]=a.slice(0,10).split('-').map(Number),[by,bm,bd]=b.slice(0,10).split('-').map(Number);
 return Math.round((Date.UTC(by,bm-1,bd)-Date.UTC(ay,am-1,ad))/86400000);
}
const limpa=(s:unknown)=>String(s??'').replace(/\s+/g,' ').trim().slice(0,140);
const hora=(s:string)=>s.slice(11,16);
const br=(s:string)=>s.slice(0,10).split('-').reverse().join('/');
const plural=(n:number,um:string,varios:string)=>`${n} ${n===1?um:varios}`;
const TIPOS:Record<string,string>={AUDIENCIA:'Audiência',REUNIAO:'Reunião',DILIGENCIA:'Diligência',OUTRO:'Compromisso'};

function quando(dias:number){
 if(dias<0)return `VENCIDO há ${plural(-dias,'dia','dias')}`;
 if(dias===0)return 'VENCE HOJE';
 if(dias===1)return 'vence amanhã';
 return `vence em ${dias} dias`;
}
function quandoCompromisso(dias:number){return dias===0?'Hoje':dias===1?'Amanhã':`Em ${dias} dias`;}

/** Monta o e-mail do dia. Devolve null quando não há nada a avisar. */
export function montarResumo(nome:string,itens:ItensResumo,hoje:string,baseUrl:string):{assunto:string;texto:string;total:number}|null{
 const {prazos,agenda,tarefas}=itens;
 const total=prazos.length+agenda.length+tarefas.length;
 if(!total)return null;
 const [a,m,d]=hoje.split('-').map(Number);
 const diaSemana=new Date(a,m-1,d).toLocaleDateString('pt-BR',{weekday:'long'});
 const urgente=prazos.some(p=>diasEntre(hoje,p.data_final)<=0);
 const partes=[
  prazos.length?plural(prazos.length,'prazo','prazos'):'',
  agenda.length?plural(agenda.length,'compromisso','compromissos'):'',
  tarefas.length?plural(tarefas.length,'tarefa','tarefas'):''
 ].filter(Boolean);
 const assunto=`LexManager — ${urgente?'ATENÇÃO: ':''}${partes.join(' · ')} (${br(hoje).slice(0,5)})`;
 const linhas:string[]=[`Olá, ${limpa(nome).split(' ')[0]||'tudo bem'}.`,'',`Resumo de ${diaSemana}, ${br(hoje)}:`];
 if(prazos.length){
  linhas.push('','PRAZOS');
  for(const p of prazos)linhas.push(` • ${quando(diasEntre(hoje,p.data_final))} — ${limpa(p.titulo)} · Processo ${limpa(p.numero)} · ${br(p.data_final)} ${hora(p.data_final)}`);
 }
 if(agenda.length){
  linhas.push('','COMPROMISSOS');
  for(const c of agenda)linhas.push(` • ${quandoCompromisso(diasEntre(hoje,c.inicio))} ${hora(c.inicio)} — ${TIPOS[c.tipo]||'Compromisso'}: ${limpa(c.titulo)}${c.numero?` · Processo ${limpa(c.numero)}`:''}${c.local?` · Local: ${limpa(c.local)}`:''}`);
 }
 if(tarefas.length){
  linhas.push('','TAREFAS');
  for(const t of tarefas)linhas.push(` • ${quando(diasEntre(hoje,t.data_entrega)).replace('VENCE HOJE','entrega hoje').replace('vence','entrega').replace('VENCIDO','ATRASADA')} — ${limpa(t.titulo)}`);
 }
 linhas.push('',`Abrir o sistema: ${baseUrl}/${prazos.length?'prazos':agenda.length?'agenda':'tarefas'}.html`,'',
  'Este é um lembrete automático de apoio. Confira sempre os prazos nos autos e nos canais oficiais do tribunal.',
  `Para não receber mais este resumo, desligue “Avisos por e-mail” em Meu perfil: ${baseUrl}/perfil.html`);
 return {assunto,texto:linhas.join('\n'),total};
}

interface Destinatario{id:number;escritorio_id:number;nome:string;email:string;papel:string}

async function buscarItens(u:Destinatario,agora:Date):Promise<ItensResumo>{
 const admin=u.papel==='ADMIN'?1:0;
 // Mesma regra de sigilo da API: processo sigiloso só para o responsável do processo e o administrador.
 const prazos=await rows<any>(`SELECT r.titulo,r.data_final,p.numero FROM prazos r
   JOIN processos p ON p.escritorio_id=r.escritorio_id AND p.id=r.processo_id
   WHERE r.escritorio_id=? AND r.responsavel_id=? AND r.situacao='ABERTO'
     AND r.data_final>=? AND r.data_final<? AND (p.sigilo=0 OR p.responsavel_id=? OR ?=1)
   ORDER BY r.data_final LIMIT 50`,[u.escritorio_id,u.id,meiaNoite(agora,-DIAS_VENCIDOS),meiaNoite(agora,DIAS_PRAZO+1),u.id,admin]);
 const agenda=await rows<any>(`SELECT a.titulo,a.tipo,a.inicio,a.local,p.numero FROM agenda a
   LEFT JOIN processos p ON p.escritorio_id=a.escritorio_id AND p.id=a.processo_id
   WHERE a.escritorio_id=? AND a.inicio>=? AND a.inicio<?
     AND (a.processo_id IS NULL OR p.sigilo=0 OR p.responsavel_id=? OR ?=1)
     ${u.papel==='ESTAGIARIO'?'AND p.responsavel_id=?':''}
   ORDER BY a.inicio LIMIT 30`,[u.escritorio_id,meiaNoite(agora),meiaNoite(agora,DIAS_AGENDA+1),u.id,admin,...(u.papel==='ESTAGIARIO'?[u.id]:[])]);
 const tarefas=await rows<any>(`SELECT t.titulo,t.data_entrega FROM tarefas t
   WHERE t.escritorio_id=? AND t.responsavel_id=? AND t.situacao<>'CONCLUIDA' AND t.data_entrega IS NOT NULL
     AND t.data_entrega>=? AND t.data_entrega<? ORDER BY t.data_entrega LIMIT 30`,[u.escritorio_id,u.id,meiaNoite(agora,-DIAS_VENCIDOS),meiaNoite(agora,DIAS_TAREFA+1)]);
 return {prazos,agenda,tarefas};
}

export interface ResultadoResumo{candidatos:number;enviados:number;falhas:number;ignorado?:string}

/** Envia o resumo do dia a quem ainda não recebeu. Seguro para rodar várias vezes ao dia. */
export async function executarResumoDiario(opcoes:{enviar:Enviador;agora?:Date;baseUrl?:string;fimDeSemana?:boolean}):Promise<ResultadoResumo>{
 const agora=opcoes.agora??new Date(),hoje=dataLocal(agora),baseUrl=opcoes.baseUrl??urlPublica();
 const dow=agora.getDay();
 if(!opcoes.fimDeSemana&&(dow===0||dow===6))return {candidatos:0,enviados:0,falhas:0,ignorado:'fim de semana'};
 const usuarios=await rows<any>(`SELECT u.id,u.escritorio_id,u.nome,u.email,u.papel FROM usuarios u
   JOIN assinaturas s ON s.id=(SELECT MAX(s2.id) FROM assinaturas s2 WHERE s2.escritorio_id=u.escritorio_id)
   WHERE u.ativo=1 AND u.email_verificado_em IS NOT NULL AND u.notificacoes_email=1
     AND u.papel IN ('ADMIN','ADVOGADO','ESTAGIARIO','SECRETARIA')
     AND s.status NOT IN ('SUSPENSA','CANCELADA','ATRASADA')
     AND (s.data_fim IS NULL OR s.data_fim>=NOW())
     AND NOT EXISTS (SELECT 1 FROM notificacoes_enviadas n WHERE n.usuario_id=u.id AND n.tipo=? AND n.dia=?)`,[TIPO_RESUMO,hoje]);
 let enviados=0,falhas=0;
 for(const u of usuarios as Destinatario[]){
  // Reserva o dia antes de enviar: outra instância não repete e o resultado fica registrado.
  const reserva=await run('INSERT IGNORE INTO notificacoes_enviadas(usuario_id,tipo,dia,itens) VALUES(?,?,?,0)',[u.id,TIPO_RESUMO,hoje]);
  if(!reserva.affectedRows)continue;
  let entregue=false;
  try{
   const resumo=montarResumo(u.nome,await buscarItens(u,agora),hoje,baseUrl);
   if(!resumo)continue; // nada a avisar hoje; o dia fica registrado com 0 itens
   await opcoes.enviar(u.email,resumo.assunto,resumo.texto);
   entregue=true;
   await run('UPDATE notificacoes_enviadas SET itens=? WHERE id=?',[resumo.total,reserva.insertId]);
   enviados++;
  }catch(err){
   // Falha de envio: libera a reserva para uma nova tentativa no próximo ciclo.
   if(!entregue)await run('DELETE FROM notificacoes_enviadas WHERE id=?',[reserva.insertId]).catch(()=>{});
   falhas++;console.error(entregue?'[NOTIFICAÇÕES] Resumo entregue; falha ao registrar resultado do usuário':'[NOTIFICAÇÕES] Falha ao enviar resumo ao usuário',u.id,err instanceof Error?err.message:'erro');
  }
 }
 return {candidatos:usuarios.length,enviados,falhas};
}

/** A coluna de preferência e a tabela de controle existem (migração aplicada)? */
export async function estruturaPronta(){
 const r=await rows<any>(`SELECT
   (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='usuarios' AND COLUMN_NAME='notificacoes_email') AS coluna,
   (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='notificacoes_enviadas') AS tabela`);
 return Number(r[0]?.coluna)===1&&Number(r[0]?.tabela)===1;
}

/** Liga o resumo diário (chamado no boot do servidor). */
export async function iniciarNotificacoes(){
 if(process.env.NOTIFICACOES_ATIVAS==='false'){console.log('[NOTIFICAÇÕES] Desligadas por NOTIFICACOES_ATIVAS=false');return;}
 if(!emailConfigurado()){console.log('[NOTIFICAÇÕES] Resumo diário desativado: configure o envio de e-mail (SMTP ou Resend) no .env');return;}
 try{
  if(!(await estruturaPronta())){console.warn('[NOTIFICAÇÕES] Resumo diário desativado: execute database/lexmanager_completo_revisado_2026_11_07.sql no MySQL');return;}
 }catch(err){console.warn('[NOTIFICAÇÕES] Não foi possível verificar o banco:',err instanceof Error?err.message:err);return;}
 const configurada=Number(process.env.NOTIFICACOES_HORA);
 const horaInicio=Number.isInteger(configurada)&&configurada>=0&&configurada<=23&&process.env.NOTIFICACOES_HORA!==undefined&&process.env.NOTIFICACOES_HORA!==''?configurada:8;
 const fimDeSemana=process.env.NOTIFICACOES_FIM_DE_SEMANA==='true';
 let emAndamento:Promise<void>|undefined;
 let parado=false;
 const executar=async()=>{
  const agora=new Date();
  if(agora.getHours()<horaInicio)return;
  try{
   const r=await executarResumoDiario({enviar:enviarTexto,agora,fimDeSemana});
   if(r.enviados||r.falhas)console.log(`[NOTIFICAÇÕES] Resumo diário: ${r.enviados} enviado(s), ${r.falhas} falha(s)`);
  }catch(err){console.error('[NOTIFICAÇÕES] Erro no ciclo:',err instanceof Error?err.message:'erro');}
 };
 const ciclo=()=>{if(parado||emAndamento)return;emAndamento=executar().finally(()=>{emAndamento=undefined;});};
 const primeiro=setTimeout(ciclo,60_000);primeiro.unref();
 const intervalo=setInterval(ciclo,30*60_000);intervalo.unref();
 console.log(`[NOTIFICAÇÕES] Resumo diário ativo (a partir das ${horaInicio}h${fimDeSemana?'':', exceto fins de semana'})`);
 return async()=>{parado=true;clearTimeout(primeiro);clearInterval(intervalo);await emAndamento;};
}
