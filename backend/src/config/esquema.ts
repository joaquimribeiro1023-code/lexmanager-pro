import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {backendDir} from './ambiente.js';
import {pool} from './database.js';

export const esquema = JSON.parse(readFileSync(join(backendDir, 'schema.json'), 'utf8')) as Record<string, string[]>;
export async function verificarEsquema(): Promise<string[]> {
  const [colunas] = await pool.query<any[]>(`SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE()`);
  const presentes = new Set(colunas.map(c => `${c.TABLE_NAME}.${c.COLUMN_NAME}`));
  return Object.entries(esquema).flatMap(([tabela, nomes]) => nomes.filter(n => !presentes.has(`${tabela}.${n}`)).map(n => `${tabela}.${n}`));
}
