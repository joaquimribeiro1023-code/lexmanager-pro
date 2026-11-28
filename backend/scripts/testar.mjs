import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import ts from 'typescript';

const workspace = fs.realpathSync(fileURLToPath(new URL('../', import.meta.url)));
const output = fs.mkdtempSync(path.join(workspace, '.test-output-'));
try {
  const config = ts.readConfigFile(path.join(workspace, 'tsconfig.json'), ts.sys.readFile);
  if (config.error) throw Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
  const parsed = ts.parseJsonConfigFileContent({...config.config,
    compilerOptions: {...config.config.compilerOptions, rootDir: '.', outDir: output, noEmitOnError: true},
    include: ['src/**/*.ts', 'tests/**/*.test.ts']}, ts.sys, workspace);
  const program = ts.createProgram(parsed.fileNames, parsed.options);
  const diagnostics = ts.getPreEmitDiagnostics(program);
  if (diagnostics.length) {
    console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, {getCanonicalFileName: f => f, getCurrentDirectory: () => workspace, getNewLine: () => '\n'}));
    process.exitCode = 1;
  } else {
    program.emit();
    const build = spawnSync(process.execPath, [path.join(workspace, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.json'], {cwd: workspace, encoding: 'utf8'});
    if (build.status !== 0) throw Error(build.stderr || build.stdout || build.error?.message || 'Build falhou.');
    const testDir = path.join(output, 'tests');
    const tests = fs.readdirSync(testDir).filter(f => f.endsWith('.test.js')).map(f => path.join(testDir, f));
    const originals = path.join(workspace, 'tests');
    tests.push(...fs.readdirSync(originals).filter(f => f.endsWith('.test.mjs') && !f.startsWith('e2e-')).map(f => path.join(originals, f)));
    // A suíte unitária não carrega credenciais reais do .env, mesmo quando a
    // instalação local já possui SMTP/banco configurados. Testes SMTP definem
    // explicitamente o servidor falso; testes MySQL reais são outro comando.
    const ambienteVazio=path.join(output,'.env.unitario');
    fs.writeFileSync(ambienteVazio,'# Ambiente isolado da suíte unitária.\n',{mode:0o600});
    const envTestes={...process.env};
    for(const nome of Object.keys(envTestes)){
      if(nome.endsWith('_FILE')||/^(DB_|SMTP_|RESEND_|MP_|DATAJUD_)/.test(nome)||['EMAIL_FROM','JWT_SECRET','MFA_ENCRYPTION_KEY'].includes(nome))delete envTestes[nome];
    }
    Object.assign(envTestes,{NODE_ENV:'test',DOTENV_CONFIG_PATH:ambienteVazio,
      DB_HOST:'127.0.0.1',DB_PORT:'1',DB_NAME:'lexmanager_teste_unitario',DB_USER:'fixture',DB_PASSWORD:'fixture',
      JWT_SECRET:'chave-fixture-apenas-para-testes-'.repeat(2),MFA_ENCRYPTION_KEY:'a'.repeat(64),
      APP_PUBLIC_URL:'http://localhost:3001',STORAGE_DIR:path.join(output,'documentos'),
      NOTIFICACOES_ATIVAS:'false',COBRANCA_CONCILIACAO_ATIVA:'false',LIMITE_FUNCIONARIOS_ATIVO:'true'});
    const result = spawnSync(process.execPath, ['--test', ...tests], {cwd: workspace, env:envTestes, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024});
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  }
} catch (error) {console.error(error.message); process.exitCode = 1;}
finally {
  const relative = path.relative(workspace, output);
  if (!relative.startsWith('..') && !path.isAbsolute(relative) && path.basename(output).startsWith('.test-output-')) fs.rmSync(output, {recursive: true, force: true});
}
