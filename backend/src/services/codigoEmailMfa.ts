import {createHash,randomBytes,randomInt,timingSafeEqual} from 'node:crypto';
import {rows} from '../config/database.js';
import {enviarTexto,emailConfigurado} from './email.js';

// Verificação em duas etapas por e-mail (mesmas regras do painel administrativo do site institucional):
// um código de 6 dígitos por conta, guardado só como hash e só na memória do servidor;
// vale 10 minutos e uma única vez; 5 tentativas erradas descartam o código; um novo envio
// só é aceito 60 segundos depois do anterior. Os erros também contam no bloqueio de segundo
// fator da conta (10 em 15 minutos, em limitesAutenticacao.ts), de qualquer endereço.
// Reiniciar o servidor descarta os códigos pendentes: basta pedir outro.
// Em mais de uma instância da aplicação, use afinidade de sessão ou um único processo.
const VALIDADE_MS=10*60_000,INTERVALO_REENVIO_MS=60_000,LIMITE_TENTATIVAS=5,LIMITE_DESAFIOS=5000;
interface Desafio{sal:string;hash:Buffer;expira:number;enviadoEm:number;tentativas:number;enviando:boolean}
const desafios=new Map<number,Desafio>();
const hashCodigo=(sal:string,codigo:string)=>createHash('sha256').update(`mfa-email:${sal}:${codigo}`).digest();
export type ResultadoEnvio='enviado'|'aguarde'|'falhou';

function limparVencidos(agora:number){for(const [id,d] of desafios)if(d.expira<=agora&&!d.enviando)desafios.delete(id);}

/** Segundos até um novo envio ser aceito (0 = pode enviar). */
export function esperaNovoCodigoEmail(usuarioId:number,agora=Date.now()):number{
 const d=desafios.get(usuarioId);
 return d&&d.expira>agora?Math.max(0,Math.ceil((d.enviadoEm+INTERVALO_REENVIO_MS-agora)/1000)):0;
}

/** Gera e envia um código. Substituir o desafio já invalida o código anterior. */
let ultimoErro:unknown;
/** Erro da última falha de envio (para diagnóstico com diagnosticarErroEmail; nunca devolvido cru ao navegador). */
export function ultimoErroEnvioCodigo(){return ultimoErro;}
type Remetente=(destino:string,assunto:string,texto:string)=>Promise<void>;
let remetentePadrao:Remetente=enviarTexto;
/** Somente para testes automatizados: captura a mensagem em vez de enviar e-mail. */
export function definirRemetenteCodigoEmail(fn?:Remetente){remetentePadrao=fn||enviarTexto;}
export async function enviarCodigoEmail(usuarioId:number,email:string,nomeEscritorio='LexManager',
 enviar:Remetente=remetentePadrao,agora=Date.now()):Promise<ResultadoEnvio>{
 limparVencidos(agora);
 const anterior=desafios.get(usuarioId);
 if(anterior&&(anterior.enviando||esperaNovoCodigoEmail(usuarioId,agora)>0))return 'aguarde';
 if(!anterior&&desafios.size>=LIMITE_DESAFIOS)return 'falhou';
 const codigo=String(randomInt(1_000_000)).padStart(6,'0'),sal=randomBytes(16).toString('hex');
 const desafio:Desafio={sal,hash:hashCodigo(sal,codigo),expira:agora+VALIDADE_MS,enviadoEm:agora,tentativas:0,enviando:true};
 desafios.set(usuarioId,desafio);
 try{
  await enviar(email,`Código de verificação — ${nomeEscritorio}`,
   `Seu código de verificação para entrar no LexManager (${nomeEscritorio}):\n\n${codigo}\n\n`+
   'Ele vale por 10 minutos e só pode ser usado uma vez.\n\n'+
   'Se não foi você quem pediu este código, alguém digitou a sua senha corretamente: entre no sistema e troque a senha em Meu perfil.\n');
  desafio.enviando=false;return 'enviado';
 }catch(erro){
  // O código nunca chegou: não vale e não impede uma nova tentativa.
  ultimoErro=erro;
  if(desafios.get(usuarioId)===desafio)desafios.delete(usuarioId);
  return 'falhou';
 }
}

/** Confere e consome o código. Errar 5 vezes descarta o desafio. */
export function conferirCodigoEmail(usuarioId:number,codigo:string|undefined,agora=Date.now()):boolean{
 const limpo=String(codigo||'').replace(/\s+/g,'');
 const d=desafios.get(usuarioId);
 if(!d||d.enviando||!/^\d{6}$/.test(limpo))return false;
 if(d.expira<=agora){desafios.delete(usuarioId);return false;}
 if(timingSafeEqual(d.hash,hashCodigo(d.sal,limpo))){desafios.delete(usuarioId);return true;}
 if(++d.tentativas>=LIMITE_TENTATIVAS)desafios.delete(usuarioId);
 return false;
}

export function descartarCodigoEmail(usuarioId?:number){if(usuarioId===undefined)desafios.clear();else desafios.delete(usuarioId);}

/** j***@gmail.com — mostra para onde o código foi sem expor o endereço inteiro. */
export function mascararEmail(email:string){
 const [nome,dominio]=String(email).split('@');
 if(!dominio)return '***';
 return `${nome.slice(0,1)}${'*'.repeat(Math.max(2,Math.min(6,nome.length-1)))}@${dominio}`;
}

// A coluna usuarios.mfa_email vem de database/migracao_mfa_email_2026_11_17.sql. Enquanto a
// migração não roda, o recurso fica indisponível em vez de derrubar o login.
let colunaConfirmada=false,ultimaConsulta=0;
export async function mfaEmailDisponivel():Promise<boolean>{
 if(colunaConfirmada)return true;
 if(Date.now()-ultimaConsulta<60_000)return false;
 ultimaConsulta=Date.now();
 try{
  const r=await rows<any>("SELECT COUNT(*) AS total FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='usuarios' AND COLUMN_NAME='mfa_email'");
  colunaConfirmada=Number(r[0]?.total)===1;
 }catch{colunaConfirmada=false;}
 return colunaConfirmada;
}
export function redefinirDeteccaoMfaEmail(valor?:boolean){colunaConfirmada=valor===true;ultimaConsulta=valor===false?Date.now():0;}
export {emailConfigurado};
