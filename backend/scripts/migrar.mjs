import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import mysql from 'mysql2/promise';
import {backendDir, conexaoAdministrativa} from './lib/ambiente.mjs';
import {separarSql, sqlParaBanco} from './lib/sql.mjs';

// O consolidado revisado de 07/11/2026 substitui o instalador de 2026 e as quatro
// migrações posteriores (notificações, MFA, cobrança, autocadastro), que não estão
// mais em database/. Bancos com o histórico antigo continuam reconhecidos.
export const arquivosMigracao = ['lexmanager_completo_revisado_2026_11_07.sql', 'migracao_mfa_email_2026_11_17.sql', 'migracao_honorarios_horas_crm_2026_11_23.sql', 'migracao_favoritos_menu_2026_11_26.sql', 'migracao_publicacoes_djen_2026_12_02.sql', 'migracao_djen_cursor_2026_12_03.sql', 'migracao_automacoes_2026_12_21.sql', 'migracao_avisos_2026_12_21.sql'];
const basesReconhecidas = ['lexmanager_completo_revisado_2026_11_07.sql', 'lexmanager_completo_2026.sql'];

export async function aplicarMigracoes({arquivos = [], instalar = false, status = false, config = conexaoAdministrativa(), log = console.log} = {}) {
  const banco = config.database;
  if (!/^[A-Za-z0-9_]{1,64}$/.test(banco || '')) throw Error('DB_NAME inválido.');
  if (!status && !instalar && !arquivos.length) throw Error('Selecione --instalar (banco vazio) ou --arquivo NOME.sql. Faça backup antes de atualizar.');
  for (const arquivo of arquivos) if (!arquivosMigracao.includes(arquivo)) throw Error('Arquivo de migração não permitido.');
  const connection = await mysql.createConnection({...config, database: undefined, multipleStatements: false});
  const lockName='lex_migrar_'+createHash('sha256').update(banco).digest('hex').slice(0,48);
  let locked = false;
  try {
    const [lock] = await connection.query('SELECT GET_LOCK(?,10) AS obtido', [lockName]);
    if (Number(lock[0].obtido) !== 1) throw Error('Outra migração está em execução.');
    locked = true;
    if (status) {
      const [t] = await connection.query("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=? AND TABLE_NAME='esquema_migracoes'", [banco]);
      if (!t.length) {log('Histórico de migrações ainda não registrado. Use o diagnóstico para conferir o esquema.'); return;}
      const [historico] = await connection.query(`SELECT arquivo,aplicado_em FROM \`${banco}\`.esquema_migracoes ORDER BY aplicado_em,arquivo`);
      for (const item of historico) log(`${item.arquivo}: aplicado`);
      return;
    }
    const [tabelas] = await connection.query("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=? AND TABLE_NAME<>'esquema_migracoes'", [banco]);
    const [hist] = await connection.query("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=? AND TABLE_NAME='esquema_migracoes'", [banco]);
    if (instalar && tabelas.length && !hist.length) throw Error('Banco existente sem histórico: não é uma instalação nova. Faça backup e escolha as migrações com --arquivo.');
    await connection.query(`CREATE DATABASE IF NOT EXISTS \`${banco}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await connection.query(`USE \`${banco}\``);
    await connection.query(`CREATE TABLE IF NOT EXISTS esquema_migracoes (arquivo VARCHAR(150) PRIMARY KEY, checksum CHAR(64) NOT NULL, aplicado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB`);
    if (instalar && tabelas.length) {
      const [base] = await connection.query('SELECT arquivo FROM esquema_migracoes WHERE arquivo IN (?)', [basesReconhecidas]);
      if (!base.length) throw Error('Instalação base não registrada; use --arquivo explicitamente para atualizar este banco.');
    }
    for (const arquivo of instalar ? arquivosMigracao : arquivos) {
      const source = readFileSync(join(backendDir, '..', 'database', arquivo), 'utf8');
      const checksum = createHash('sha256').update(source.replace(/\r\n/g, '\n')).digest('hex');
      const [aplicado] = await connection.execute('SELECT checksum FROM esquema_migracoes WHERE arquivo=?', [arquivo]);
      if (aplicado.length) {
        if (aplicado[0].checksum !== checksum) throw Error(`Migração registrada foi alterada: ${arquivo}. Crie uma nova migração.`);
        log(`${arquivo}: já aplicado`); continue;
      }
      log(`${arquivo}: aplicando`);
      // DDL MySQL faz commit implícito. Uma falha não desfaz passos anteriores;
      // os scripts permitidos verificam os objetos antes de criá-los novamente.
      const statements = separarSql(source);
      for (let i = 0; i < statements.length; i++) {
        try {await connection.query(sqlParaBanco(statements[i], banco));}
        catch (error) {throw Error(`${arquivo}, instrução ${i + 1}: ${error.code || 'SQL_ERROR'}. Nenhuma migração posterior foi aplicada.`);}
      }
      await connection.execute('INSERT INTO esquema_migracoes(arquivo,checksum) VALUES(?,?)', [arquivo, checksum]);
      log(`${arquivo}: concluído`);
    }
  } finally {
    if (locked) await connection.query('SELECT RELEASE_LOCK(?)', [lockName]).catch(() => {});
    await connection.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), arquivos = [];
  try {
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--arquivo') {if (!args[i + 1]) throw Error('Informe o nome depois de --arquivo.'); arquivos.push(args[++i]);}
      else if (!['--instalar', '--status'].includes(args[i])) throw Error('Uso: npm run migrar -- --instalar | --status | --arquivo NOME.sql (repetível)');
    }
    if (args.includes('--status') && (args.includes('--instalar') || arquivos.length)) throw Error('--status não aplica migrações.');
    if (args.includes('--instalar') && arquivos.length) throw Error('Escolha --instalar ou --arquivo.');
    await aplicarMigracoes({arquivos, instalar: args.includes('--instalar'), status: args.includes('--status')});
  } catch (error) {console.error('MIGRAÇÃO:', error.code || error.message); process.exitCode = 1;}
}
