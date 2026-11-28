import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,readdirSync,existsSync,rmSync,chmodSync,statSync} from 'node:fs';
import {join,relative,isAbsolute} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createPrivateDirectory,generateKeyFile,loadBackupKey,encryptFile,decryptFile,verifyEncryptedFile,hashFile} from '../../backend/scripts/lib/backup-crypto.mjs';

async function fixture(run){
  const root=mkdtempSync(join(tmpdir(),'lexmanager-crypto-test-'));
  const keys=join(root,'keys'),backups=join(root,'backups');
  createPrivateDirectory(keys);createPrivateDirectory(backups);
  const keyFile=join(keys,'backup.key');generateKeyFile(keyFile);
  try{await run({root,keys,backups,keyFile,key:loadBackupKey(keyFile,[backups])});}
  finally{
    const part=relative(tmpdir(),root);
    assert.ok(part&&!part.startsWith('..')&&!isAbsolute(part)&&root.includes('lexmanager-crypto-test-'));
    rmSync(root,{recursive:true,force:true});
  }
}

test('backup cifrado recupera conteúdo binário e vazio sem publicar conteúdo legível',async()=>fixture(async({root,backups,key})=>{
  for(const data of [Buffer.alloc(0),Buffer.concat([Buffer.from('registro-ficticio-privado\n'),randomBytes(260000)])]){
    const input=join(root,'input'),encrypted=join(backups,'backup.enc'),restored=join(backups,'restored');
    writeFileSync(input,data);
    await encryptFile(input,encrypted,key,'banco.sql.gz');
    await verifyEncryptedFile(encrypted,key,'banco.sql.gz');
    if(data.length)assert.ok(!readFileSync(encrypted).includes(Buffer.from('registro-ficticio-privado')));
    await decryptFile(encrypted,restored,key,'banco.sql.gz');
    assert.deepEqual(readFileSync(restored),data);
    assert.equal((await hashFile(encrypted)).length,64);
    rmSync(encrypted);rmSync(restored);
  }
}));

test('chave incorreta, adulteração e troca do tipo de arquivo falham sem publicar plaintext',async()=>fixture(async({root,backups,key})=>{
  const input=join(root,'input'),encrypted=join(backups,'backup.enc'),output=join(backups,'restored');
  writeFileSync(input,'apenas dados ficticios');
  await encryptFile(input,encrypted,key,'banco.sql.gz');
  await assert.rejects(decryptFile(encrypted,output,randomBytes(32),'banco.sql.gz'),/Autenticação/);
  assert.ok(!existsSync(output));
  await assert.rejects(decryptFile(encrypted,output,key,'documentos.tar.gz'),/Autenticação/);
  const corrupted=readFileSync(encrypted);corrupted[corrupted.length-1]^=1;writeFileSync(encrypted,corrupted);
  await assert.rejects(verifyEncryptedFile(encrypted,key,'banco.sql.gz'),/Autenticação/);
  await assert.rejects(decryptFile(encrypted,output,key,'banco.sql.gz'),/Autenticação/);
  assert.ok(!existsSync(output));
  assert.deepEqual(readdirSync(backups),['backup.enc']);
}));

test('truncamento e cabeçalho inválido não deixam arquivo temporário nem saída',async()=>fixture(async({backups,key})=>{
  const encrypted=join(backups,'bad.enc'),output=join(backups,'restored');
  writeFileSync(encrypted,Buffer.alloc(12));
  await assert.rejects(decryptFile(encrypted,output,key,'banco.sql.gz'),/Autenticação/);
  assert.deepEqual(readdirSync(backups),['bad.enc']);
}));

test('chave fica fora do backup e nunca substitui chave ou destino existente',async()=>fixture(async({root,backups,keyFile,key})=>{
  assert.throws(()=>loadBackupKey('',[backups]),/BACKUP_ENCRYPTION_KEY_FILE/);
  const original=readFileSync(keyFile);
  assert.throws(()=>generateKeyFile(keyFile));assert.deepEqual(readFileSync(keyFile),original);
  assert.throws(()=>loadBackupKey(keyFile,[root]),/separada/);
  const input=join(root,'input'),encrypted=join(backups,'backup.enc');writeFileSync(input,'fixture');writeFileSync(encrypted,'preservar');
  await assert.rejects(encryptFile(input,encrypted,key,'banco.sql.gz'),/já existe/);
  assert.equal(readFileSync(encrypted,'utf8'),'preservar');
}));

test('mesmo arquivo recebe nonces distintos e chave Linux com permissões amplas é recusada',async()=>fixture(async({root,backups,keyFile,key})=>{
  const input=join(root,'input'),first=join(backups,'one.enc'),second=join(backups,'two.enc');writeFileSync(input,'fixture');
  await encryptFile(input,first,key,'banco.sql.gz');await encryptFile(input,second,key,'banco.sql.gz');
  assert.notDeepEqual(readFileSync(first),readFileSync(second));
  if(process.platform!=='win32'){
    assert.equal(statSync(keyFile).mode&0o777,0o600);chmodSync(keyFile,0o644);
    assert.throws(()=>loadBackupKey(keyFile,[backups]),/Permissões/);
  }
}));

test('CLI sem chave recusa antes de consumir entrada e nunca mostra seu conteúdo',()=>{
  const cli=fileURLToPath(new URL('../../backend/scripts/backup-crypto.mjs',import.meta.url));
  const env={...process.env};delete env.BACKUP_ENCRYPTION_KEY_FILE;
  const result=spawnSync(process.execPath,[cli,'check-key',tmpdir()],{env,encoding:'utf8'});
  assert.notEqual(result.status,0);assert.match(result.stderr,/BACKUP_ENCRYPTION_KEY_FILE/);
  assert.equal(result.stdout,'');
});
