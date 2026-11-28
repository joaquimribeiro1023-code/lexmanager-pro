import {randomBytes} from 'node:crypto';
import {chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, writeFileSync, constants} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const directory = dirname(fileURLToPath(import.meta.url));
const secretDirectory = join(directory, 'secrets');
if (existsSync(secretDirectory) && lstatSync(secretDirectory).isSymbolicLink()) throw Error('deploy/secrets não pode ser link simbólico.');
mkdirSync(secretDirectory, {recursive: true, mode: 0o700});
chmodSync(secretDirectory, 0o700);
const generated = ['mysql_root_password','mysql_app_password','mysql_backup_password','jwt_secret','mfa_encryption_key'];
const external = ['smtp_password','resend_api_key','mp_access_token','mp_webhook_secret','datajud_api_key'];
for (const name of [...generated, ...external]) {
  const path = join(secretDirectory, `${name}.txt`);
  if (existsSync(path)) {
    if (!lstatSync(path).isFile() || lstatSync(path).isSymbolicLink()) throw Error(`Arquivo de segredo inválido: ${name}`);
    continue;
  }
  // Parent directory is 0700. The mounted individual file must be readable by UID 1000
  // because standalone Compose bind secrets do not implement uid/gid/mode remapping.
  writeFileSync(path, generated.includes(name) ? randomBytes(32).toString('hex') + '\n' : '', {flag: 'wx', mode: 0o644});
}
const env = join(directory, 'production.env');
if (!existsSync(env)) copyFileSync(join(directory,'production.env.example'), env, constants.COPYFILE_EXCL);
console.log('Arquivos locais preparados; nenhum segredo existente foi trocado.');
console.log('Preencha deploy/production.env, um provedor de e-mail e os dados legais antes de iniciar.');
console.log('Guarde deploy/secrets em backup protegido. Em Windows, restrinja a ACL dessa pasta ao seu usuário.');
