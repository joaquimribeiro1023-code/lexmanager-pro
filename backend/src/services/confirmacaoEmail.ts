import {createHmac,randomInt} from 'node:crypto';
import {pool,run} from '../config/database.js';
import {criarToken,hashToken,enviarConfirmacao,enviarConviteEquipe,enviarCodigoConfirmacao} from './email.js';
import {reservarTokenEmail,invalidarTokenNaoEnviado} from './limitesAutenticacao.js';
import {diagnosticarErroEmail} from './erroEmail.js';

// Confirmação do dono do escritório por código de 6 dígitos (decisão do usuário, 18/11/2026).
// O código fica em verificacoes_email.token_hash como HMAC (usuário + código), sem migração:
// vale 10 minutos, uma vez; 5 erros invalidam o código atual (ver POST /auth/confirmar-codigo).
export const VALIDADE_CODIGO_MINUTOS=10;
export const LIMITE_ERROS_CODIGO=5;
export function hashCodigoConfirmacao(usuarioId:number,codigo:string){
 return createHmac('sha256',process.env.JWT_SECRET||'').update(`confirmacao-email\0${usuarioId}\0${codigo}`).digest('hex');
}
export function novoCodigoConfirmacao(){return String(randomInt(1_000_000)).padStart(6,'0');}

export interface ResultadoConfirmacao{link?:string;codigo?:string}

/**
 * Solicita confirmação de uma conta pendente sem revelar sua existência.
 * Cadastro repetido e reenvio usam a mesma quota; nunca alteram senha ou perfil.
 * Dono de escritório recebe código; cliente e convidado continuam recebendo link.
 * O link/código retornado só pode ser exposto pelo chamador no desenvolvimento local.
 */
export async function solicitarConfirmacaoPendente(email:string):Promise<ResultadoConfirmacao|undefined>{
 const c=await pool.getConnection();
 let destino:{usuarioId:number;nome:string;nomeEscritorio:string;pendenteCliente:boolean;convite:boolean;dono:boolean;segredo:string;hash:string}|undefined;
 let tabela:'recuperacoes_senha'|'verificacoes_email'='verificacoes_email';
 try{
  await c.beginTransaction();
  const [r]=await c.execute<any[]>(`SELECT id,nome,escritorio_id,email_verificado_em,ativo,papel,
   EXISTS(SELECT 1 FROM solicitacoes_acesso s WHERE s.usuario_id=usuarios.id AND s.tipo='CLIENTE' AND s.dados_cliente IS NOT NULL AND s.status='PENDENTE') AS pendente_cliente,
   (papel<>'CLIENTE' AND EXISTS(SELECT 1 FROM recuperacoes_senha p WHERE p.usuario_id=usuarios.id)
    AND NOT EXISTS(SELECT 1 FROM solicitacoes_acesso s WHERE s.usuario_id=usuarios.id)) AS convite_equipe,
   EXISTS(SELECT 1 FROM solicitacoes_acesso s WHERE s.usuario_id=usuarios.id) AS tem_solicitacao
   FROM usuarios WHERE email=? LIMIT 1 FOR UPDATE`,[email]);
  if(!r.length||r[0].email_verificado_em||(!r[0].ativo&&!r[0].pendente_cliente)){await c.rollback();return undefined;}
  const convite=Boolean(r[0].convite_equipe);tabela=convite?'recuperacoes_senha':'verificacoes_email';
  const dono=!convite&&!Number(r[0].tem_solicitacao)&&r[0].papel==='ADMIN';
  const segredo=dono?novoCodigoConfirmacao():criarToken();
  const hash=dono?hashCodigoConfirmacao(Number(r[0].id),segredo):hashToken(segredo);
  if(!(await reservarTokenEmail(c,r[0].id,tabela,hash,convite?48:24,dono?VALIDADE_CODIGO_MINUTOS:undefined))){await c.rollback();return undefined;}
  const [escritorio]=convite||dono?await c.execute<any[]>('SELECT nome FROM escritorios WHERE id=?',[r[0].escritorio_id]):[[]];
  destino={usuarioId:r[0].id,nome:r[0].nome,nomeEscritorio:escritorio[0]?.nome||'seu escritório',pendenteCliente:Boolean(r[0].pendente_cliente),convite,dono,segredo,hash};
  await c.commit();
 }catch(err){await c.rollback();throw err;}finally{c.release();}
 // SMTP/HTTP externo sempre depois de liberar conexão e locks do banco.
 try{
  if(destino!.dono){
   const codigo=await enviarCodigoConfirmacao(email,destino!.segredo,destino!.nomeEscritorio);
   // Entregue o novo código, os anteriores deixam de valer (só o e-mail mais recente conta).
   await run('UPDATE verificacoes_email SET usado_em=NOW() WHERE usuario_id=? AND usado_em IS NULL AND token_hash<>?',[destino!.usuarioId,destino!.hash]);
   return {codigo};
  }
  return {link:destino!.convite
   ?await enviarConviteEquipe(email,destino!.segredo,destino!.nome,destino!.nomeEscritorio)
   :await enviarConfirmacao(email,destino!.segredo,destino!.pendenteCliente)};
 }catch(err){
  await invalidarTokenNaoEnviado(tabela,destino!.usuarioId,destino!.hash);
  console.error('[EMAIL CONFIRMACAO-PENDENTE]',diagnosticarErroEmail(err).registro);
  return undefined;
 }
}
