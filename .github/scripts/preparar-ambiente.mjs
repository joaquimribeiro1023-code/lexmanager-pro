import {randomBytes} from 'node:crypto';
import {appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const projeto = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** Only test fixtures are written; private environment files are neither opened nor replaced. */
export function prepararAmbienteCi(env = process.env, raiz = projeto) {
  if (env.CI !== 'true' || env.GITHUB_ACTIONS !== 'true' || !env.RUNNER_TEMP || !env.GITHUB_ENV)
    throw Error('Preparação exclusiva do GitHub Actions; RUNNER_TEMP e GITHUB_ENV são obrigatórios.');
  const privados = readdirSync(join(raiz, 'backend')).filter(nome => nome.startsWith('.env') && !nome.endsWith('.example'));
  if (privados.length) throw Error('CI exige checkout sem arquivos de ambiente privados no backend.');
  if (!existsSync(env.RUNNER_TEMP)) throw Error('Diretório temporário do runner indisponível.');
  const temporario = mkdtempSync(join(env.RUNNER_TEMP, 'lexmanager-ci-'));
  const arquivo = join(temporario, '.env');
  const documentos = join(temporario, 'documentos');
  mkdirSync(documentos, {mode: 0o700});
  writeFileSync(arquivo, '# Ambiente vazio e descartável da integração contínua.\n', {mode: 0o600});
  const valores = {
    DOTENV_CONFIG_PATH: arquivo, STORAGE_DIR: documentos,
    JWT_SECRET: randomBytes(48).toString('hex'), MFA_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
    APP_PUBLIC_URL: 'http://localhost:3001', NODE_ENV: 'test', DB_SSL: 'false', TRUST_PROXY: '0',
    NOTIFICACOES_ATIVAS: 'false', COBRANCA_CONCILIACAO_ATIVA: 'false', DEV_AUTO_VERIFY_EMAIL: 'false',
    EMAIL_FROM: '', SMTP_HOST: '', SMTP_USER: '', SMTP_PASSWORD: '', RESEND_API_KEY: '',
    MP_ACCESS_TOKEN: '', MP_WEBHOOK_SECRET: '', DATAJUD_API_KEY: '', CLAMSCAN_PATH: ''
  };
  for (const nome of Object.keys(env)) if (nome.endsWith('_FILE')) valores[nome] = '';
  for (const valor of Object.values(valores)) if (/[\r\n]/.test(valor)) throw Error('Valor de ambiente inválido para o runner.');
  appendFileSync(env.GITHUB_ENV, Object.entries(valores).map(([nome, valor]) => `${nome}=${valor}\n`).join(''), {encoding: 'utf8', mode: 0o600});
  return {temporario, arquivo};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  prepararAmbienteCi();
  console.log('Ambiente de CI isolado: arquivo vazio, armazenamento temporário e provedores externos desativados.');
}
