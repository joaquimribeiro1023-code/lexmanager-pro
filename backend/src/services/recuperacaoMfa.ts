import type {PoolConnection,ResultSetHeader} from 'mysql2/promise';
import {hashCodigoRecuperacao} from './mfa.js';

type Executor=Pick<PoolConnection,'execute'>;

/** Chamar na mesma transação que bloqueia o usuário com SELECT ... FOR UPDATE. */
export async function substituirCodigosRecuperacao(conexao:Executor,usuarioId:number,codigos:readonly string[]){
 const hashes=codigos.map(codigo=>hashCodigoRecuperacao(usuarioId,codigo));
 if(!hashes.length||hashes.some(hash=>!hash)||new Set(hashes).size!==hashes.length)throw new Error('Códigos de recuperação inválidos');
 await conexao.execute('DELETE FROM mfa_codigos_recuperacao WHERE usuario_id=?',[usuarioId]);
 await conexao.execute(`INSERT INTO mfa_codigos_recuperacao(usuario_id,codigo_hash) VALUES ${hashes.map(()=>'(?,?)').join(',')}`,
  hashes.flatMap(hash=>[usuarioId,hash]));
}

/** O UPDATE condicional consome uma única vez, inclusive em tentativas simultâneas. */
export async function consumirCodigoRecuperacao(conexao:Executor,usuarioId:number,codigo:string){
 const hash=hashCodigoRecuperacao(usuarioId,codigo);
 if(!hash)return false;
 const [resultado]=await conexao.execute<ResultSetHeader>(
  'UPDATE mfa_codigos_recuperacao SET usado_em=NOW() WHERE usuario_id=? AND codigo_hash=? AND usado_em IS NULL',
  [usuarioId,hash]);
 return resultado.affectedRows===1;
}
