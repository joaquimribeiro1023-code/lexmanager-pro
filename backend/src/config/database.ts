import './ambiente.js';
import {readFileSync} from 'node:fs';
import mysql, { type RowDataPacket, type ResultSetHeader } from 'mysql2/promise';

export const pool = mysql.createPool({
  host: process.env.DB_HOST?.trim() || '127.0.0.1', port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER?.trim() || (process.env.NODE_ENV==='production'?'':'root'), password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME?.trim() || 'lexmanager_express',
  ...(process.env.DB_SSL === 'true' ? {ssl: {
    rejectUnauthorized: true,
    verifyIdentity: true,
    ...(process.env.DB_SSL_CA_FILE ? {ca: readFileSync(process.env.DB_SSL_CA_FILE, 'utf8')} : {})
  }} : {}),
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
