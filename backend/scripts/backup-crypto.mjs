import {resolve} from 'node:path';
import {loadBackupKey,generateKeyFile,encryptFile,encryptStream,decryptFile,verifyEncryptedFile} from './lib/backup-crypto.mjs';

try {
  const [action,...args]=process.argv.slice(2);
  if (action==='gerar-chave' && args.length===1) {
    generateKeyFile(args[0]);
    console.log('Chave nova criada em arquivo protegido; guarde uma cópia separada dos backups.');
  } else if (action==='check-key' && args.length>=1) {
    loadBackupKey(process.env.BACKUP_ENCRYPTION_KEY_FILE,args.map(path=>resolve(path)));
  } else if (action==='encrypt' && args.length===3) {
    const [source,destination,context]=args,key=loadBackupKey(process.env.BACKUP_ENCRYPTION_KEY_FILE,[resolve(destination,'..')]);
    await encryptFile(source,destination,key,context);
  } else if (action==='encrypt-stdin' && args.length===2) {
    const [destination,context]=args,key=loadBackupKey(process.env.BACKUP_ENCRYPTION_KEY_FILE,[resolve(destination,'..')]);
    await encryptStream(process.stdin,destination,key,context);
  } else if (action==='decrypt' && args.length===3) {
    const [source,destination,context]=args,key=loadBackupKey(process.env.BACKUP_ENCRYPTION_KEY_FILE,[resolve(source,'..'),resolve(destination,'..')]);
    await decryptFile(source,destination,key,context);
  } else if (action==='verify' && args.length===2) {
    const [source,context]=args,key=loadBackupKey(process.env.BACKUP_ENCRYPTION_KEY_FILE,[resolve(source,'..')]);
    await verifyEncryptedFile(source,key,context);
  } else throw Error('Uso: backup-crypto.mjs gerar-chave CAMINHO | check-key PASTAS... | encrypt ORIGEM DESTINO TIPO | encrypt-stdin DESTINO TIPO | decrypt ORIGEM DESTINO TIPO | verify ORIGEM TIPO');
} catch (error) {
  // Never echo key values, provider errors, plaintext or SQL.
  console.error('BACKUP CRIPTOGRAFIA:',error instanceof Error?error.message:'Falha de criptografia.');
  process.exitCode=1;
}
