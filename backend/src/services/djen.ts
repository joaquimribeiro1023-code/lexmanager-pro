import {pool,rows,run} from '../config/database.js';
import type {PoolConnection} from 'mysql2/promise';

// Publicações do Diário de Justiça Eletrônico Nacional (DJEN), pela API pública do CNJ
// (https://comunicaapi.pje.jus.br). Não exige chave. Limite observado: 20 requisições por janela,
// por isso as consultas são feitas em sequência, com pausa entre páginas.
// É um apoio: não substitui a leitura do Diário nem a conferência nos autos.
export const DJEN_API='https://comunicaapi.pje.jus.br/api/v1/comunicacao';
// DJEN_API_URL existe só para os testes apontarem a um servidor local falso.
const enderecoApi=()=>process.env.DJEN_API_URL||DJEN_API;
const POR_PAGINA=100,MAX_PAGINAS=20,PAUSA_MS=3500,TIMEOUT_MS=20_000;
const DIAS_PRIMEIRA_BUSCA=30,DIAS_SOBREPOSICAO=2;

export type ComunicacaoDjen={
 id:number;data_disponibilizacao:string;siglaTribunal?:string;tipoComunicacao?:string;tipoDocumento?:string;
 nomeOrgao?:string;nomeClasse?:string;numero_processo?:string;numeroprocessocommascara?:string;texto?:string;link?:string;
 destinatarios?:Array<{nome?:string;polo?:string}>;destinatarioadvogados?:Array<{advogado?:{nome?:string;numero_oab?:string;uf_oab?:string}}>;
};

// ---------- Texto: o DJEN entrega HTML; guardamos texto puro (a tela exibe sempre escapado) ----------
const ENTIDADES:Record<string,string>={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ordm:'º',ordf:'ª',sect:'§',deg:'°',
 ndash:'–',mdash:'—',hellip:'…',laquo:'«',raquo:'»',ldquo:'“',rdquo:'”',lsquo:'‘',rsquo:'’',middot:'·',bull:'•',copy:'©',reg:'®',
 szlig:'ß',euro:'€',para:'¶',frac12:'½',sup2:'²',sup3:'³',times:'×',divide:'÷'};
// Letras acentuadas: áÁ àÀ âÂ ãÃ äÄ ç é ê í ó ô õ ú ü ñ etc.
for(const [base,acentos] of Object.entries({a:'acute:á,grave:à,circ:â,tilde:ã,uml:ä',e:'acute:é,grave:è,circ:ê,uml:ë',i:'acute:í,grave:ì,circ:î,uml:ï',
 o:'acute:ó,grave:ò,circ:ô,tilde:õ,uml:ö',u:'acute:ú,grave:ù,circ:û,uml:ü',c:'cedil:ç',n:'tilde:ñ',y:'acute:ý,uml:ÿ'})){
 for(const par of acentos.split(',')){const [nome,letra]=par.split(':');ENTIDADES[base+nome]=letra;ENTIDADES[base.toUpperCase()+nome]=letra.toUpperCase();}
}
export function decodificarEntidades(t:string){
 return t.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,8});/gi,(m,c:string)=>{
  if(c[0]==='#'){const n=c[1]==='x'||c[1]==='X'?parseInt(c.slice(2),16):parseInt(c.slice(1),10);return n>0&&n<0x110000&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):'';}
  return ENTIDADES[c]??ENTIDADES[c.toLowerCase()]??m;
 });
}
export function htmlParaTexto(html:string){
 const semBlocos=String(html||'').slice(0,400_000)
  .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi,' ')
  .replace(/<br\s*\/?>/gi,'\n').replace(/<\/(p|div|section|tr|li|h\d|header|footer|article|table)>/gi,'\n').replace(/<\/t[dh]>/gi,' ')
  .replace(/<[^>]*>/g,'');
 return decodificarEntidades(semBlocos).replace(/ /g,' ').replace(/[ \t]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim().slice(0,60_000);
}
export const soDigitos=(v:unknown)=>String(v??'').replace(/\D/g,'');
// Link "abrir no tribunal": só https em domínio .jus.br (o valor vem de terceiro).
export function linkSeguro(v:unknown){
 try{const u=new URL(String(v||''));return u.protocol==='https:'&&/(^|\.)jus\.br$/i.test(u.hostname)?u.toString().slice(0,1000):null;}catch{return null;}
}
const corta=(v:unknown,n:number)=>{const s=String(v??'').trim();return s?s.slice(0,n):null;};
export function normalizarComunicacao(c:ComunicacaoDjen){
 const digitos=soDigitos(c.numero_processo).slice(0,25);
 return {
  djen_id:Number(c.id),
  data_disponibilizacao:String(c.data_disponibilizacao||'').slice(0,10),
  sigla_tribunal:corta(c.siglaTribunal,20),tipo_comunicacao:corta(c.tipoComunicacao,80),tipo_documento:corta(c.tipoDocumento,120),
  orgao:corta(c.nomeOrgao,255),classe:corta(c.nomeClasse,255),
  numero_processo:digitos||null,numero_processo_mascara:corta(c.numeroprocessocommascara,30),
  partes:corta((c.destinatarios||[]).map(d=>`${d.nome||''}${d.polo?` (${d.polo==='A'?'ativo':d.polo==='P'?'passivo':d.polo})`:''}`).filter(Boolean).join('; '),1000),
  advogados:corta((c.destinatarioadvogados||[]).map(a=>a.advogado?`${a.advogado.nome||''} (OAB ${a.advogado.numero_oab||''}/${a.advogado.uf_oab||''})`:'').filter(Boolean).join('; '),1000),
  texto:htmlParaTexto(c.texto||'')||'(sem texto)',
  link:linkSeguro(c.link)
 };
}

// ---------- Consulta à API ----------
type Buscar=(url:string,init:{signal:AbortSignal;headers:Record<string,string>})=>Promise<{ok:boolean;status:number;json():Promise<any>}>;
const esperar=(ms:number)=>new Promise(r=>setTimeout(r,ms));
type OpcoesBusca={buscar?:Buscar;pausa?:number;paginaInicial?:number;maxPaginas?:number;aoReceberPagina?:(itens:ComunicacaoDjen[],pagina:number,temProxima:boolean)=>Promise<number|void>};
export async function buscarPorOab({numeroOab,ufOab,de,ate}:{numeroOab:string;ufOab:string;de:string;ate:string},
 {buscar=fetch as unknown as Buscar,pausa=PAUSA_MS,paginaInicial=1,maxPaginas=MAX_PAGINAS,aoReceberPagina}:OpcoesBusca={}){
 if(!Number.isSafeInteger(paginaInicial)||paginaInicial<1)throw new RangeError('Invalid initial page.');
 if(!Number.isSafeInteger(maxPaginas)||maxPaginas<1||maxPaginas>MAX_PAGINAS)throw new RangeError('Invalid page limit.');
 const itens:ComunicacaoDjen[]=[];
 let novas=0;
 for(let pagina=paginaInicial;pagina<paginaInicial+maxPaginas;pagina++){
  const qs=new URLSearchParams({numeroOab,ufOab,dataDisponibilizacaoInicio:de,dataDisponibilizacaoFim:ate,itensPorPagina:String(POR_PAGINA),pagina:String(pagina)});
  const ctl=new AbortController(),t=setTimeout(()=>ctl.abort(),TIMEOUT_MS);
  let resp;
  try{resp=await buscar(`${enderecoApi()}?${qs}`,{signal:ctl.signal,headers:{Accept:'application/json','User-Agent':'LexManager/1.0 (consulta DJEN)'}});}
  catch(err){throw Error((err as Error)?.name==='AbortError'?'O DJEN demorou para responder.':'Não foi possível acessar o DJEN.');}
  finally{clearTimeout(t);}
  if(resp.status===429)throw Error('O DJEN limitou as consultas. Nova tentativa na próxima rodada.');
  if(!resp.ok)throw Error(`O DJEN respondeu com erro ${resp.status}.`);
  const corpo=await resp.json();
  const lista=Array.isArray(corpo?.items)?corpo.items:[];
  const validos=lista.filter((c:any)=>Number.isSafeInteger(Number(c?.id))&&/^\d{4}-\d{2}-\d{2}/.test(String(c?.data_disponibilizacao||'')));
  if(aoReceberPagina)novas+=Number(await aoReceberPagina(validos,pagina,lista.length>=POR_PAGINA)||0);
  else itens.push(...validos);
  if(lista.length<POR_PAGINA)return {itens,novas,completo:true,proximaPagina:pagina};
  if(pausa)await esperar(pausa);
 }
 return {itens,novas,completo:false,proximaPagina:paginaInicial+maxPaginas};
}

// ---------- Gravação ----------
const iso=(d:Date)=>d.toISOString().slice(0,10);
export function janelaBusca(sincronizadoAte:string|Date|null,hoje=new Date()){
 const ate=iso(hoje);
 let de:Date;
 if(sincronizadoAte){de=new Date(String(sincronizadoAte instanceof Date?iso(sincronizadoAte):sincronizadoAte).slice(0,10)+'T12:00:00Z');de.setUTCDate(de.getUTCDate()-DIAS_SOBREPOSICAO);}
 else{de=new Date(ate+'T12:00:00Z');de.setUTCDate(de.getUTCDate()-DIAS_PRIMEIRA_BUSCA);}
 return {de:iso(de),ate};
}

/** Busca as publicações de uma OAB monitorada e grava as novas. Devolve quantas entraram. */
type TermoSincronizacao={id:number;escritorio_id:number;numero_oab:string;uf_oab:string;sincronizado_ate:any;busca_de?:string|null;busca_ate?:string|null;pagina_pendente?:number};
type OpcoesSincronizacao={buscar?:Buscar;pausa?:number;hoje?:Date;maxPaginas?:number};

async function gravarPagina(termo:TermoSincronizacao,de:string,ate:string,pagina:number,itens:ComunicacaoDjen[],temProxima:boolean){
 const conn=await pool.getConnection();let novas=0;
 try{
  await conn.beginTransaction();
  for(const c of itens){
   const p=normalizarComunicacao(c);
   const [r]=await conn.execute<any>(`INSERT IGNORE INTO publicacoes(escritorio_id,termo_id,djen_id,data_disponibilizacao,sigla_tribunal,tipo_comunicacao,tipo_documento,orgao,classe,
     numero_processo,numero_processo_mascara,processo_id,partes,advogados,texto,link)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,
     (SELECT pr.id FROM processos pr WHERE pr.escritorio_id=? AND ?<>'' AND REGEXP_REPLACE(pr.numero,'[^0-9]','')=? ORDER BY pr.id LIMIT 1),
     ?,?,?,?)`,
    [termo.escritorio_id,termo.id,p.djen_id,p.data_disponibilizacao,p.sigla_tribunal,p.tipo_comunicacao,p.tipo_documento,p.orgao,p.classe,
     p.numero_processo,p.numero_processo_mascara,termo.escritorio_id,p.numero_processo||'',p.numero_processo||'',p.partes,p.advogados,p.texto,p.link]);
   novas+=r.affectedRows;
  }
  if(temProxima){
   await conn.execute('UPDATE djen_termos SET busca_de=?,busca_ate=?,pagina_pendente=?,ultima_consulta_em=NOW(),ultimo_erro=NULL WHERE id=? AND ativo=1',[de,ate,pagina+1,termo.id]);
  }else{
   await conn.execute('UPDATE djen_termos SET sincronizado_ate=?,busca_de=NULL,busca_ate=NULL,pagina_pendente=1,ultima_consulta_em=NOW(),ultimo_erro=NULL WHERE id=? AND ativo=1',[ate,termo.id]);
  }
  await conn.commit();return novas;
 }catch(err){await conn.rollback();throw err;}finally{conn.release();}
}

/** Busca e grava cada page before requesting the next, preserving a recoverable cursor. */
export async function sincronizarTermo(termo:TermoSincronizacao,opcoes:OpcoesSincronizacao={}){
 const retomando=Boolean(termo.busca_de&&termo.busca_ate&&Number.isSafeInteger(Number(termo.pagina_pendente))&&Number(termo.pagina_pendente)>1);
 const janela=retomando?{de:String(termo.busca_de).slice(0,10),ate:String(termo.busca_ate).slice(0,10)}:janelaBusca(termo.sincronizado_ate,opcoes.hoje);
 const paginaInicial=retomando?Number(termo.pagina_pendente):1;
 try{
  const inicializada=await run('UPDATE djen_termos SET busca_de=?,busca_ate=?,pagina_pendente=?,ultimo_erro=NULL WHERE id=? AND ativo=1',[janela.de,janela.ate,paginaInicial,termo.id]);
  if(!inicializada.affectedRows)return {novas:0,erro:null as string|null};
  const {novas,completo,proximaPagina}=await buscarPorOab({numeroOab:termo.numero_oab,ufOab:termo.uf_oab,...janela},{...opcoes,paginaInicial,
   aoReceberPagina:(itens,pagina,temProxima)=>gravarPagina(termo,janela.de,janela.ate,pagina,itens,temProxima)});
  if(!completo){
   const msg=`Busca parcial; retomada na pagina ${proximaPagina}.`;
   await run('UPDATE djen_termos SET ultima_consulta_em=NOW(),ultimo_erro=? WHERE id=? AND ativo=1',[msg,termo.id]);
   return {novas,erro:msg};
  }
  return {novas,erro:null as string|null};
 }catch(err){
  const msg=String((err as Error)?.message||'Falha na consulta ao DJEN.').slice(0,255);
  await run('UPDATE djen_termos SET ultima_consulta_em=NOW(),ultimo_erro=? WHERE id=? AND ativo=1',[msg,termo.id]);
  return {novas:0,erro:msg};
 }
}

/** Liga ao processo as publicações que chegaram antes de o processo ser cadastrado. */
export async function vincularPendentes(escritorioId:number){
 await run(`UPDATE publicacoes pu JOIN processos pr ON pr.escritorio_id=pu.escritorio_id AND REGEXP_REPLACE(pr.numero,'[^0-9]','')=pu.numero_processo
  SET pu.processo_id=pr.id WHERE pu.escritorio_id=? AND pu.processo_id IS NULL AND pu.numero_processo IS NOT NULL`,[escritorioId]);
}

export async function sincronizarEscritorio(escritorioId:number,opcoes:OpcoesSincronizacao={}){
 const termos=await rows('SELECT id,escritorio_id,numero_oab,uf_oab,sincronizado_ate,busca_de,busca_ate,pagina_pendente FROM djen_termos WHERE escritorio_id=? AND ativo=1 ORDER BY id',[escritorioId]);
 let novas=0;const erros:string[]=[];
 for(const t of termos){const r=await sincronizarTermo(t as any,opcoes);novas+=r.novas;if(r.erro)erros.push(`OAB ${t.numero_oab}/${t.uf_oab}: ${r.erro}`);}
 await vincularPendentes(escritorioId);
 return {termos:termos.length,novas,erros};
}

// ---------- Rodada automática ----------
// A cada 6 horas, para cada OAB ativa ainda não consultada há 5 horas. Uma trava no MySQL impede
// duas instâncias de consultarem ao mesmo tempo. Sem OAB cadastrada, nenhuma chamada sai do servidor.
export async function adquirirTravaDjen():Promise<PoolConnection|null>{
 const conn=await pool.getConnection();
 try{
  const [[trava]]=await conn.query<any[]>("SELECT GET_LOCK('lexmanager_djen',0) AS ok");
  if(Number(trava?.ok)!==1){conn.release();return null;}
  return conn;
 }catch(err){conn.release();throw err;}
}
export async function liberarTravaDjen(conn:PoolConnection){
 try{await conn.query("SELECT RELEASE_LOCK('lexmanager_djen')");}finally{conn.release();}
}

async function rodada(){
 const conn=await adquirirTravaDjen();
 if(!conn)return;
 try{
  const termos=await rows('SELECT id,escritorio_id,numero_oab,uf_oab,sincronizado_ate,busca_de,busca_ate,pagina_pendente FROM djen_termos WHERE ativo=1 AND ((busca_de IS NOT NULL AND busca_ate IS NOT NULL) OR ultima_consulta_em IS NULL OR ultima_consulta_em<DATE_SUB(NOW(),INTERVAL 5 HOUR)) ORDER BY busca_de IS NULL,ultima_consulta_em IS NOT NULL,ultima_consulta_em LIMIT 200');
  const escritorios=new Set<number>();let novas=0;
  for(const t of termos){const r=await sincronizarTermo(t as any);novas+=r.novas;escritorios.add(Number(t.escritorio_id));await esperar(PAUSA_MS);}
  for(const e of escritorios)await vincularPendentes(e);
  if(termos.length)console.log(`[DJEN] ${termos.length} OAB(s) consultada(s), ${novas} publicacao(oes) nova(s).`);
 }finally{await liberarTravaDjen(conn);}
}
export function iniciarSincronizacaoDjen(){
 if(process.env.DJEN_SINCRONIZACAO_ATIVA==='false'){console.log('[DJEN] Busca automática desligada por DJEN_SINCRONIZACAO_ATIVA=false');return async()=>{};}
 let emAndamento:Promise<void>|undefined,parado=false;
 const ciclo=()=>{
  if(parado||emAndamento)return;
  emAndamento=rodada().catch(err=>{
   // Antes da migração, a tabela não existe: fica quieto até ela ser aplicada.
   if((err as any)?.code!=='ER_NO_SUCH_TABLE')console.error('[DJEN] Erro na rodada:',err instanceof Error?err.message:'erro');
  }).finally(()=>{emAndamento=undefined;});
 };
 const primeiro=setTimeout(ciclo,90_000);primeiro.unref();
 const intervalo=setInterval(ciclo,6*60*60_000);intervalo.unref();
 return async()=>{parado=true;clearTimeout(primeiro);clearInterval(intervalo);await emAndamento;};
}
