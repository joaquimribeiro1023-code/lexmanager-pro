import {readFileSync} from 'node:fs';

const permitted = [
  'DB_PASSWORD', 'JWT_SECRET', 'MFA_ENCRYPTION_KEY', 'SMTP_PASSWORD',
  'RESEND_API_KEY', 'MP_ACCESS_TOKEN', 'MP_WEBHOOK_SECRET', 'DATAJUD_API_KEY'
];

export function readSecrets(environment, readFile = readFileSync) {
  const result = {...environment};
  for (const name of permitted) {
    const path = environment[`${name}_FILE`];
    if (!path) continue;
    if (environment[name]) throw Error(`Configure somente ${name}_FILE para o contêiner`);
    let value;
    try { value = readFile(path, 'utf8').replace(/\r?\n$/, ''); }
    catch { throw Error(`Não foi possível ler ${name}_FILE`); }
    if (value) result[name] = value;
    else delete result[name];
    delete result[`${name}_FILE`];
  }
  return result;
}
