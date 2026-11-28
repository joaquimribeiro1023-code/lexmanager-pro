import {createHmac} from 'node:crypto';
import type {Request} from 'express';
import type {PoolConnection} from 'mysql2/promise';
import {pool,rows,run} from '../config/database.js';

interface Conta {id:number;escritorio_id:number;falhas_login?:number}
type Conexao=Pick<PoolConnection,'execute'>;

// Os registros existentes de auditoria/tokens compartilham os limites entre
// instâncias. Nunca persistir senha, e-mail ou IP em claro nesses eventos.
export function origemAutenticacao(req:Request):string {
  return createHmac('sha256',process.env.JWT_SECRET || '')
    .update('login-origem\0').update(req.ip || req.socket.remoteAddress || 'desconhecida').digest('hex');
}

export async function origemLoginLimitada(conta:Conta,origem:string):Promise<boolean> {
  const r=await rows(`SELECT COUNT(*) AS total FROM auditoria
    WHERE escritorio_id=? AND usuario_id=? AND acao IN ('FALHA_LOGIN_SENHA','FALHA_LOGIN_MFA')
      AND criado_em>DATE_SUB(NOW(),INTERVAL 15 MINUTE)
      AND JSON_UNQUOTE(JSON_EXTRACT(detalhes,'$.origem'))=?`,[conta.escritorio_id,conta.id,origem]);
  return Number(r[0]?.total || 0)>=5;
}

export async function registrarFalhaLogin(conta:Conta,origem:string,segundoFator=false):Promise<void> {
  const c=await pool.getConnection();
  try {
    await c.beginTransaction();
    // Serializa as falhas da conta, inclusive entre processos da aplicação.
    await c.execute('SELECT id FROM usuarios WHERE id=? AND escritorio_id=? FOR UPDATE',[conta.id,conta.escritorio_id]);
    await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',
      [conta.escritorio_id,conta.id,segundoFator?'FALHA_LOGIN_MFA':'FALHA_LOGIN_SENHA','usuarios',conta.id,JSON.stringify({origem})]);
    if(segundoFator){
      // Um bloqueio global de segundo fator exige que a senha já tenha sido
      // comprovada. Senhas erradas de terceiros não bloqueiam o titular.
      const [r]=await c.execute<any[]>(`SELECT COUNT(*) AS total FROM auditoria
        WHERE escritorio_id=? AND usuario_id=? AND acao='FALHA_LOGIN_MFA'
          AND criado_em>DATE_SUB(NOW(),INTERVAL 15 MINUTE)`,[conta.escritorio_id,conta.id]);
      if(Number(r[0]?.total || 0)>=10)await c.execute('UPDATE usuarios SET bloqueado_ate=DATE_ADD(NOW(),INTERVAL 15 MINUTE) WHERE id=? AND escritorio_id=?',[conta.id,conta.escritorio_id]);
    }else{
      await c.execute('UPDATE usuarios SET falhas_login=LEAST(falhas_login+1,100) WHERE id=? AND escritorio_id=?',[conta.id,conta.escritorio_id]);
    }
    await c.commit();
  }catch(erro){await c.rollback();throw erro;}finally{c.release();}
  // A espera ocorre depois de liberar conexão e locks. O atraso global é
  // limitado e só afeta senhas incorretas, preservando o acesso legítimo.
  if(!segundoFator){
    const atraso=Math.min(1000,Math.max(0,Number(conta.falhas_login || 0))*100);
    if(atraso)await new Promise<void>(resolve=>setTimeout(resolve,atraso));
  }
}

// Chamar sob SELECT ... FOR UPDATE do usuário. Contar também os tokens usados
// mantém o limite após falhas de entrega e impede concorrência distribuída.
export async function reservarTokenEmail(c:Conexao,usuarioId:number,tabela:'recuperacoes_senha'|'verificacoes_email',hash:string,horas:1|24|48,minutos?:10):Promise<boolean> {
  const registros:any[]=[];
  for(const familia of ['recuperacoes_senha','verificacoes_email'] as const){
    // Leitura atual do InnoDB, após o lock do usuário. COUNT/UNION sem locking
    // read poderia reutilizar um snapshot anterior à espera em REPEATABLE READ.
    // Cinco linhas por família bastam para rejeitar o limite sem ler histórico.
    const [r]=await c.execute<any[]>(`SELECT id,(criado_em>DATE_SUB(NOW(),INTERVAL 2 MINUTE)) AS recente
      FROM ${familia} WHERE usuario_id=? AND criado_em>DATE_SUB(NOW(),INTERVAL 1 HOUR)
      ORDER BY id DESC LIMIT 5 FOR UPDATE`,[usuarioId]);
    registros.push(...r);
  }
  if(registros.length>=5 || registros.some(r=>Number(r.recente)>0))return false;
  // Tabela e intervalo são escolhidos pelo código, nunca pela requisição.
  await c.execute(`INSERT INTO ${tabela}(usuario_id,token_hash,expira_em) VALUES(?,?,DATE_ADD(NOW(),INTERVAL ${minutos?minutos+' MINUTE':horas+' HOUR'}))`,[usuarioId,hash]);
  return true;
}

export async function invalidarTokenNaoEnviado(tabela:'recuperacoes_senha'|'verificacoes_email',usuarioId:number,hash:string):Promise<void> {
  // Preserva todos os links anteriores: só a reserva desta tentativa falhou.
  await run(`UPDATE ${tabela} SET usado_em=NOW() WHERE usuario_id=? AND token_hash=? AND usado_em IS NULL`,[usuarioId,hash]);
}
