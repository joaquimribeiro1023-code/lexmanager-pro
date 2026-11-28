import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, relative, isAbsolute} from 'node:path';
import {prepararAmbienteCi} from '../../.github/scripts/preparar-ambiente.mjs';
import {hostContaTeste} from './helpers/mysql-fixture.mjs';

function fixture(executar) {
  const dir = mkdtempSync(join(tmpdir(), 'lexmanager-ci-test-'));
  const backend = join(dir, 'backend');
  const temporarios = join(dir, 'runner');
  mkdirSync(backend); mkdirSync(temporarios);
  writeFileSync(join(backend, '.env.example'), '# modelo público\n');
  const env = {CI: 'true', GITHUB_ACTIONS: 'true', RUNNER_TEMP: temporarios, GITHUB_ENV: join(dir, 'github-env'),
    SMTP_PASSWORD: 'fixture-a-descartar', SMTP_PASSWORD_FILE: 'arquivo-que-nao-deve-ser-lido', MP_ACCESS_TOKEN: 'fixture-a-descartar'};
  try { executar({dir, backend, env}); }
  finally {
    assert.ok(dir.startsWith(join(tmpdir(), 'lexmanager-ci-test-')));
    rmSync(dir, {recursive: true, force: true});
  }
}

test('CI usa arquivo vazio e armazenamento temporário, troca chaves e desliga provedores externos', () => fixture(({dir, backend, env}) => {
  const primeiro = prepararAmbienteCi(env, dir);
  const valores = Object.fromEntries(readFileSync(env.GITHUB_ENV, 'utf8').trimEnd().split('\n').map(linha => {
    const separador = linha.indexOf('='); return [linha.slice(0, separador), linha.slice(separador + 1)];
  }));
  assert.match(valores.JWT_SECRET, /^[a-f0-9]{96}$/);
  assert.match(valores.MFA_ENCRYPTION_KEY, /^[a-f0-9]{64}$/);
  assert.notEqual(valores.JWT_SECRET, valores.MFA_ENCRYPTION_KEY);
  for (const nome of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_PASSWORD_FILE', 'RESEND_API_KEY', 'MP_ACCESS_TOKEN', 'MP_WEBHOOK_SECRET', 'DATAJUD_API_KEY'])
    assert.equal(valores[nome], '', nome);
  assert.equal(valores.NOTIFICACOES_ATIVAS, 'false');
  assert.equal(valores.COBRANCA_CONCILIACAO_ATIVA, 'false');
  assert.equal(valores.DOTENV_CONFIG_PATH, primeiro.arquivo);
  assert.equal(readFileSync(primeiro.arquivo, 'utf8').startsWith('# Ambiente vazio'), true);
  assert.equal(existsSync(join(backend, '.env')), false);
  const dentro = relative(env.RUNNER_TEMP, primeiro.temporario);
  assert.ok(dentro && !dentro.startsWith('..') && !isAbsolute(dentro));
  assert.ok(!readFileSync(env.GITHUB_ENV, 'utf8').includes('fixture-a-descartar'));
}));

test('CI recusa configuração privada no checkout e execução fora do Actions sem ler ou substituir conteúdo', () => fixture(({dir, backend, env}) => {
  assert.throws(() => prepararAmbienteCi({...env, GITHUB_ACTIONS: 'false'}, dir), /exclusiva do GitHub Actions/);
  assert.equal(existsSync(env.GITHUB_ENV), false);
  for (const nome of ['.env', '.env2', '.env.migracao']) {
    const arquivo = join(backend, nome);
    writeFileSync(arquivo, 'fixture preservada\n');
    assert.throws(() => prepararAmbienteCi(env, dir), /sem arquivos de ambiente privados/);
    assert.equal(readFileSync(arquivo, 'utf8'), 'fixture preservada\n');
    rmSync(arquivo);
  }
  assert.equal(existsSync(env.GITHUB_ENV), false);
}));

test('contas MySQL temporárias mantêm localhost e só aceitam wildcard explícito no CI isolado', () => {
  assert.equal(hostContaTeste({}), 'localhost');
  assert.equal(hostContaTeste({E2E_DB_ACCOUNT_HOST: 'localhost'}), 'localhost');
  assert.equal(hostContaTeste({E2E_DB_ACCOUNT_HOST: '%', CI: 'true', GITHUB_ACTIONS: 'true'}), '%');
  for (const env of [{E2E_DB_ACCOUNT_HOST: '%'}, {E2E_DB_ACCOUNT_HOST: '%', CI: 'true'},
    {E2E_DB_ACCOUNT_HOST: "localhost' OR 1=1", CI: 'true', GITHUB_ACTIONS: 'true'}, {E2E_DB_ACCOUNT_HOST: 'example.invalid'}])
    assert.throws(() => hostContaTeste(env), /E2E_DB_ACCOUNT_HOST/);
});
