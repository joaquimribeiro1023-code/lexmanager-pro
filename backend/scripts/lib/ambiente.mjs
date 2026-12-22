import dotenv from 'dotenv';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve, join} from 'node:path';

export const backendDir = fileURLToPath(new URL('../../', import.meta.url));
export const arquivoAmbiente = process.env.DOTENV_CONFIG_PATH ? resolve(process.env.DOTENV_CONFIG_PATH) : join(backendDir, '.env');
dotenv.config({path: arquivoAmbiente});
for (const nome of ['DB_PASSWORD','JWT_SECRET','MFA_ENCRYPTION_KEY','SMTP_PASSWORD','RESEND_API_KEY','MP_ACCESS_TOKEN','MP_WEBHOOK_SECRET','DATAJUD_API_KEY']) {
  if (process.env[`${nome}_FILE`] && !process.env[nome]) process.env[nome] = readFileSync(process.env[`${nome}_FILE`], 'utf8').replace(/\r?\n$/, '');
}
// Conta administrativa (cria tabelas, faz backup): fica em backend/.env.migracao, fora do git.
// O servidor usa só DB_USER do .env, com SELECT/INSERT/UPDATE/DELETE. Sem o arquivo, vale o .env.
export const arquivoAdministrativo = join(backendDir, '.env.migracao');
export function conexaoAdministrativa(overrides = {}) {
  let admin = {};
  try {admin = dotenv.parse(readFileSync(arquivoAdministrativo));} catch {}
  return conexaoBanco({...(admin.DB_USER ? {user: admin.DB_USER.trim(), password: admin.DB_PASSWORD || ''} : {}), ...overrides});
}
export function conexaoBanco(overrides = {}) {
  return {
    host: process.env.DB_HOST?.trim() || '127.0.0.1', port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER?.trim(), password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME?.trim() || 'lexmanager_express', connectTimeout: 10000,
    ...(process.env.DB_SSL === 'true' ? {
      ssl: {
        rejectUnauthorized: true,
        verifyIdentity: true,
        ...(process.env.DB_SSL_CA_FILE
          ? {ca: readFileSync(process.env.DB_SSL_CA_FILE, 'utf8')}
          : {})
      }
    } : {}),
    ...overrides
  };
}
