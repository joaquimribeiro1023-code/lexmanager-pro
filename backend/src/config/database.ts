import './ambiente.js';
import {readFileSync} from 'node:fs';
import mysql, { type RowDataPacket, type ResultSetHeader } from 'mysql2/promise';

// MySQL 8 (caching_sha2_password) sem TLS precisa da chave pública RSA do servidor no primeiro login.
// Pedir essa chave pela rede deixa alguém no caminho trocá-la e descobrir a senha, então só é permitido quando:
//  1) DB_SERVER_PUBLIC_KEY_FILE aponta a chave fixada (recomendado; a chave é pública, não é segredo);
//  2) o MySQL está na própria máquina (127.0.0.1, localhost ou ::1), sem rede no caminho;
//  3) DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true, só para rede privada isolada (ex.: rede interna do Docker).
// Com DB_SSL=true nada disso é necessário.
export function chaveServidorMysql(env:NodeJS.ProcessEnv=process.env):{serverPublicKey?:string;allowPublicKeyRetrieval?:boolean}{
  if(env.DB_SSL==='true')return {};
  const arquivo=env.DB_SERVER_PUBLIC_KEY_FILE?.trim();
  if(arquivo)return {serverPublicKey:readFileSync(arquivo,'utf8')};
  const host=(env.DB_HOST?.trim()||'127.0.0.1').toLowerCase();
  if(['127.0.0.1','localhost','::1'].includes(host)||env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL==='true')return {allowPublicKeyRetrieval:true};
  return {};
}
export const pool = mysql.createPool({
  host: process.env.DB_HOST?.trim() || '127.0.0.1', port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER?.trim() || (process.env.NODE_ENV==='production'?'':'root'), password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME?.trim() || 'lexmanager_express',
  ...(process.env.DB_SSL === 'true' ? {ssl: {
    rejectUnauthorized: true,
    verifyIdentity: true,
    ...(process.env.DB_SSL_CA_FILE ? {ca: readFileSync(process.env.DB_SSL_CA_FILE, 'utf8')} : {})
  }} : {}),
  ...chaveServidorMysql(),
  waitForConnections: true, connectionLimit: Number(process.env.DB_POOL_SIZE||10), queueLimit: 100, connectTimeout: 10000, enableKeepAlive:true, timezone: 'local', dateStrings: true, decimalNumbers: false
});
// Recebe valores de fontes variadas, mas só encaminha tipos aceitos pelo mysql2.
// Evita casts inseguros de unknown[] e rejeita undefined/objetos.
export type SqlValue = string | number | boolean | Date | Buffer | null;
export function sqlParams(params: readonly unknown[] = []): SqlValue[] {
  return params.map((value): SqlValue => {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
    if (Buffer.isBuffer(value)) return value;
    throw new TypeError('Parametro de consulta MySQL invalido');
  });
}

export async function rows<T extends RowDataPacket = RowDataPacket>(sql:string, params:unknown[]=[]):Promise<T[]> {
  const [result] = await pool.execute<T[]>(sql, sqlParams(params));
  return result;
}
export async function run(sql:string, params:unknown[]=[]):Promise<ResultSetHeader> {
  const [result] = await pool.execute<ResultSetHeader>(sql, sqlParams(params));
  return result;
}
