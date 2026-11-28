import fs from 'node:fs';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {createHash,randomBytes} from 'node:crypto';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import {backendDir,conexaoBanco} from './lib/ambiente.mjs';
import {separarSql,sqlParaBanco} from './lib/sql.mjs';
import {loadBackupKey,createPrivateDirectory,decryptFile,assertNoLinks} from './lib/backup-crypto.mjs';

// Restaura SOMENTE em banco novo de teste. Não toca nos documentos nem no banco de uso.
const root=path.resolve(backendDir,'.migration-backups');
const rawArgs=process.argv.slice(2),permitirLegado=rawArgs.includes('--permitir-legado');
const args=rawArgs.filter(arg=>arg!=='--permitir-legado');
let dir;
if(args.length===1&&args[0]==='--ultimo'){
  const dirs=fs.readdirSync(root,{withFileTypes:true}).filter(d=>d.isDirectory()&&!d.isSymbolicLink()&&fs.existsSync(path.join(root,d.name,'SHA256SUMS.txt'))).map(d=>d.name).sort();
  if(dirs.length)dir=path.join(root,dirs.at(-1));
}else if(args.length===2&&args[0]==='--pasta')dir=path.resolve(args[1]);
if(!dir)throw Error('Uso: npm run backup:verificar -- --ultimo | --pasta DIRETORIO [--permitir-legado]');
const realRoot=fs.realpathSync(root),realDir=fs.realpathSync(dir),relative=path.relative(realRoot,realDir);
if(!relative||relative.startsWith('..')||path.isAbsolute(relative))throw Error('Selecione uma cópia dentro de backend/.migration-backups.');
assertNoLinks(root);assertNoLinks(realDir);
const encrypted=fs.existsSync(path.join(realDir,'banco.sql.gz.enc'));
if(!encrypted&&!permitirLegado)throw Error('Snapshot antigo sem criptografia: use --permitir-legado explicitamente.');
const name=encrypted?'banco.sql.gz.enc':'banco.sql.gz';
const file=path.join(realDir,name);
if(fs.lstatSync(file).isSymbolicLink())throw Error('Snapshot não pode ser link simbólico.');
let zipped=fs.readFileSync(file);const hash=createHash('sha256').update(zipped).digest('hex');
const manifest=fs.readFileSync(path.join(realDir,'SHA256SUMS.txt'),'utf8').trim();
if(manifest!==`${hash}  ${name}`)throw Error('Checksum do snapshot inválido.');
if(encrypted){
  const key=loadBackupKey(process.env.BACKUP_ENCRYPTION_KEY_FILE,[root]);
  const staging=path.join(realDir,'.verification_'+randomBytes(8).toString('hex'));
  createPrivateDirectory(staging);
  try{
    const plain=path.join(staging,'banco.sql.gz');
    await decryptFile(file,plain,key,'banco.sql.gz');
    zipped=fs.readFileSync(plain);
  }finally{
    const stagedRelative=path.relative(realDir,staging);
    if(stagedRelative&&!stagedRelative.startsWith('..')&&!path.isAbsolute(stagedRelative)&&path.basename(staging).startsWith('.verification_'))fs.rmSync(staging,{recursive:true,force:true});
  }
}
const adminFile=path.join(backendDir,'.env.migracao');
const adminEnv=fs.existsSync(adminFile)?dotenv.parse(fs.readFileSync(adminFile)):{};
const config={...conexaoBanco(),...(adminEnv.DB_USER?{user:adminEnv.DB_USER,password:adminEnv.DB_PASSWORD}:{}),database:undefined};
const connection=await mysql.createConnection(config);
const banco='lexmanager_teste_restore_'+randomBytes(6).toString('hex');
let created=false;
try{
  await connection.query(`CREATE DATABASE \`${banco}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);created=true;
  await connection.query(`USE \`${banco}\``);
  await connection.query('SET FOREIGN_KEY_CHECKS=0');
  const statements=separarSql(gunzipSync(zipped).toString('utf8'));
  for(let i=0;i<statements.length;i++){
    try{await connection.query(sqlParaBanco(statements[i],banco));}
    catch(error){throw Error(`Restauração de teste falhou na instrução ${i+1}: ${error.code||'SQL_ERROR'}`);}
  }
  await connection.query('SET FOREIGN_KEY_CHECKS=1');
  const [tables]=await connection.execute('SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=?',[banco]);
  const names=new Set(tables.map(t=>t.TABLE_NAME));
  for(const required of ['usuarios','escritorios','clientes','processos','documentos','auditoria'])if(!names.has(required))throw Error('Snapshot não contém as tabelas principais.');
  for(const table of tables){
    if(!/^[A-Za-z0-9_]+$/.test(table.TABLE_NAME))throw Error('Nome de tabela inesperado no snapshot.');
    const [result]=await connection.query(`CHECK TABLE \`${banco}\`.\`${table.TABLE_NAME}\``);
    if(result.some(r=>r.Msg_type==='error'))throw Error('Falha de integridade na cópia restaurada.');
  }
  fs.writeFileSync(path.join(realDir,'verificacao.json'),JSON.stringify({verificadoEm:new Date().toISOString(),checksum:hash,tabelas:tables.length,restauracaoBanco:'aprovada',documentos:'não incluídos neste snapshot de migração'},null,2)+'\n',{mode:0o600});
  console.log(`Snapshot restaurado e verificado em banco separado: ${tables.length} tabelas. Banco temporário será removido.`);
}catch(error){console.error('VERIFICAÇÃO:',error.code||error.message);process.exitCode=1;}
finally{
  if(created&&/^lexmanager_teste_restore_[a-f0-9]{12}$/.test(banco))await connection.query(`DROP DATABASE \`${banco}\``);
  await connection.end();
}
