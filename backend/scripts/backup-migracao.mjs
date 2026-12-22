import {existsSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {createGzip} from 'node:zlib';
import {backendDir,conexaoAdministrativa} from './lib/ambiente.mjs';
import {loadBackupKey,createPrivateDirectory,encryptStream,hashFile} from './lib/backup-crypto.mjs';

const config=conexaoAdministrativa();
if(!/^[A-Za-z0-9_]{1,64}$/.test(config.database))throw Error('DB_NAME inválido.');
const backupRoot=join(backendDir,'.migration-backups');
// Refuse missing/insecure key before starting mysqldump.
const key=loadBackupKey(process.env.BACKUP_ENCRYPTION_KEY_FILE,[backupRoot]);
const windows='C:/Program Files/MySQL/MySQL Server 8.0/bin/mysqldump.exe';
const executable=process.env.MYSQLDUMP_PATH||(process.platform==='win32'&&existsSync(windows)?windows:'mysqldump');
createPrivateDirectory(backupRoot);
const dir=join(backupRoot,new Date().toISOString().replace(/[:.]/g,'-'));
createPrivateDirectory(dir);
const file=join(dir,'banco.sql.gz.enc');
const args=[`--host=${config.host}`,`--port=${config.port}`,`--user=${config.user}`,'--single-transaction','--routines','--triggers','--events','--hex-blob','--set-gtid-purged=OFF','--no-tablespaces',config.database];
if(process.env.DB_SSL==='true')args.unshift('--ssl-mode=VERIFY_IDENTITY',...(process.env.DB_SSL_CA_FILE?[`--ssl-ca=${process.env.DB_SSL_CA_FILE}`]:[]));
const child=spawn(executable,args,{shell:false,env:{...process.env,MYSQL_PWD:config.password},stdio:['ignore','pipe','pipe']});
child.stderr.resume();
const completion=new Promise((resolve,reject)=>{child.once('error',()=>reject(Error('mysqldump indisponível. Configure MYSQLDUMP_PATH.')));child.once('close',code=>code===0?resolve():reject(Error('mysqldump falhou; nenhuma migração deve ser aplicada.')));});
const compressed=child.stdout.pipe(createGzip());
child.stdout.once('error',error=>compressed.destroy(error));
const encrypted=encryptStream(compressed,file,key,'banco.sql.gz');
try{
  await Promise.all([encrypted,completion]);
  const hash=await hashFile(file);
  writeFileSync(join(dir,'SHA256SUMS.txt'),`${hash}  banco.sql.gz.enc\n`,{mode:0o600});
  console.log('Snapshot do banco criado em',dir);
  console.log('Esse snapshot protege a atualização do banco. O backup operacional também deve incluir documentos e chaves.');
}catch(error){child.kill();compressed.destroy();await encrypted.catch(()=>{});console.error('BACKUP:',error.message);process.exitCode=1;}
