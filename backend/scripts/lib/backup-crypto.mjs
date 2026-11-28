import {constants, createReadStream, createWriteStream, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, chmodSync, writeFileSync, unlinkSync} from 'node:fs';
import {appendFile, open, unlink} from 'node:fs/promises';
import {createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID} from 'node:crypto';
import {dirname, isAbsolute, relative, resolve} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {Writable} from 'node:stream';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const MAGIC = Buffer.from('LEXMANAGER-AES256GCM-1\n', 'ascii');
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const forbiddenSecrets = fileURLToPath(new URL('../../../deploy/secrets', import.meta.url));
const publicFrontend = fileURLToPath(new URL('../../../frontend', import.meta.url));

function inside(root, target) {
  const part = relative(resolve(root), resolve(target));
  return !part || (!part.startsWith('..') && !isAbsolute(part));
}
export function assertNoLinks(path) {
  let current = resolve(path);
  while (true) {
    if (existsSync(current) && lstatSync(current).isSymbolicLink()) throw Error('Links não são permitidos nos caminhos de backup.');
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
}
export function assertKeyOutside(keyFile, roots = []) {
  if (!keyFile || !isAbsolute(keyFile)) throw Error('BACKUP_ENCRYPTION_KEY_FILE deve apontar a um arquivo absoluto fora do backup e de deploy/secrets.');
  assertNoLinks(keyFile);
  const canonical = realpathSync(keyFile);
  for (const root of [forbiddenSecrets,publicFrontend, ...roots]) {
    assertNoLinks(root);
    const actual = existsSync(root) ? realpathSync(root) : resolve(root);
    if (inside(actual, canonical)) throw Error('A chave de backup deve ficar separada dos backups, de deploy/secrets e do frontend público.');
  }
}
export function loadBackupKey(keyFile = process.env.BACKUP_ENCRYPTION_KEY_FILE, roots = []) {
  try {
    assertKeyOutside(keyFile, roots);
    const stat = lstatSync(keyFile);
    if (!stat.isFile() || stat.size > 256) throw Error();
    if (process.platform !== 'win32' && (stat.mode & 0o077)) throw Error('Permissões da chave de backup devem ser 0600 (chmod 600).');
    if (process.platform === 'win32') assertPrivatePermissions(keyFile);
    const text = readFileSync(keyFile, 'utf8').trim();
    if (!/^[a-fA-F0-9]{64}$/.test(text)) throw Error();
    return Buffer.from(text, 'hex');
  } catch (error) {
    if (error instanceof Error && /^(BACKUP_|A chave|Links|Permissões)/.test(error.message)) throw error;
    throw Error('Chave de backup indisponível ou inválida; use arquivo com 64 caracteres hexadecimais.');
  }
}
function privateAcl(path,directory) {
  const command = `$ErrorActionPreference='Stop'; $owner=[Security.Principal.WindowsIdentity]::GetCurrent().User; $acl=New-Object System.Security.AccessControl.${directory?'DirectorySecurity':'FileSecurity'}; $acl.SetAccessRuleProtection($true,$false); $acl.SetOwner($owner); foreach($sid in @($owner,[Security.Principal.SecurityIdentifier]::new('S-1-5-18'))){$rule=[Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl',${directory?"'ContainerInherit,ObjectInherit','None',":''}'Allow'); [void]$acl.AddAccessRule($rule)}; Set-Acl -LiteralPath $env:LEX_BACKUP_PRIVATE_PATH -AclObject $acl`;
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{env:{...process.env,LEX_BACKUP_PRIVATE_PATH:resolve(path)},windowsHide:true,stdio:'ignore'});
  if(result.status!==0)throw Error('Não foi possível restringir a ACL do arquivo de backup.');
}
function assertPrivatePermissions(path) {
  const command = `$ErrorActionPreference='Stop'; $allowed=@([Security.Principal.WindowsIdentity]::GetCurrent().User.Value,'S-1-5-18','S-1-5-32-544'); foreach($entry in (Get-Acl -LiteralPath $env:LEX_BACKUP_PRIVATE_PATH).Access){if($entry.AccessControlType -eq 'Allow' -and $entry.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -notin $allowed){throw 'Permissões amplas'}}`;
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{env:{...process.env,LEX_BACKUP_PRIVATE_PATH:resolve(path)},windowsHide:true,stdio:'ignore'});
  if(result.status!==0)throw Error('Permissões de backup devem permitir somente operador, SYSTEM e administradores. Use diretório dedicado protegido.');
}
function assertPrivateDirectory(directory) {
  assertNoLinks(directory);
  const stat=lstatSync(directory);
  if(!stat.isDirectory())throw Error('Diretório privado de backup inválido.');
  if(process.platform==='win32')assertPrivatePermissions(directory);
  else if(stat.mode & 0o077)throw Error('Permissões do diretório de backup devem ser 0700. Use diretório dedicado protegido.');
}
export function protectDirectory(directory) {
  assertNoLinks(directory);
  if (!lstatSync(directory).isDirectory()) throw Error('Diretório privado de backup inválido.');
  if (process.platform !== 'win32') { chmodSync(directory, 0o700); return; }
  privateAcl(directory,true);
}
export function createPrivateDirectory(directory) {
  assertNoLinks(directory);
  if(existsSync(directory)){assertPrivateDirectory(directory);return;}
  mkdirSync(directory, {recursive:true, mode:0o700});
  protectDirectory(directory);
}
export function generateKeyFile(keyFile) {
  if (!keyFile || !isAbsolute(keyFile)) throw Error('Informe o caminho absoluto de uma chave nova.');
  assertNoLinks(keyFile);
  if (inside(forbiddenSecrets, keyFile)||inside(publicFrontend,keyFile)) throw Error('A chave de backup não pode ficar em deploy/secrets ou no frontend público.');
  createPrivateDirectory(dirname(keyFile));
  writeFileSync(keyFile, randomBytes(32).toString('hex')+'\n', {flag:'wx',mode:0o600});
  if(process.platform==='win32'){
    try{privateAcl(keyFile,false);}catch(error){try{unlinkSync(keyFile);}catch{}throw error;}
  }
}
function header(context) {
  if (!/^[a-zA-Z0-9_.-]{1,128}$/.test(context)) throw Error('Tipo de arquivo do backup inválido.');
  const label = Buffer.from(context, 'ascii'), size = Buffer.alloc(2);
  size.writeUInt16BE(label.length);
  return Buffer.concat([MAGIC, randomBytes(IV_LENGTH), size, label]);
}
async function readHeader(source, context) {
  assertNoLinks(source);
  const file = await open(source, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const stat = await file.stat(), prefix = Buffer.alloc(MAGIC.length+IV_LENGTH+2);
    if (!stat.isFile() || stat.size < prefix.length+1+TAG_LENGTH) throw Error('Arquivo de backup cifrado inválido.');
    const read = await file.read(prefix, 0, prefix.length, 0);
    if (read.bytesRead !== prefix.length || !prefix.subarray(0,MAGIC.length).equals(MAGIC)) throw Error('Formato de backup cifrado inválido.');
    const length = prefix.readUInt16BE(prefix.length-2);
    if (length < 1 || length > 128 || stat.size < prefix.length+length+TAG_LENGTH) throw Error('Cabeçalho de backup inválido.');
    const suffix = Buffer.alloc(length);
    if ((await file.read(suffix,0,length,prefix.length)).bytesRead !== length || suffix.toString('ascii') !== context) throw Error('Tipo de arquivo do backup não corresponde ao esperado.');
    const tag = Buffer.alloc(TAG_LENGTH);
    if ((await file.read(tag,0,TAG_LENGTH,stat.size-TAG_LENGTH)).bytesRead !== TAG_LENGTH) throw Error('Tag de backup ausente.');
    return {aad:Buffer.concat([prefix,suffix]), iv:prefix.subarray(MAGIC.length,MAGIC.length+IV_LENGTH),tag,start:prefix.length+length,end:stat.size-TAG_LENGTH-1};
  } finally { await file.close(); }
}
async function publish(staged, destination) {
  // Exclusive creation preserves any existing destination, including a concurrent creator.
  const target=await open(destination,'wx',0o600);
  let complete=false;
  try{await pipeline(createReadStream(staged),target.createWriteStream());complete=true;}
  finally{await target.close().catch(()=>{});if(!complete)await unlink(destination).catch(()=>{});}
}
export async function encryptStream(input, destination, key, context) {
  assertNoLinks(destination);
  if (existsSync(destination)) throw Error('O arquivo de destino já existe.');
  assertPrivateDirectory(dirname(destination));
  const staged = resolve(dirname(destination),'.crypto-'+randomUUID()+'.tmp');
  const aad = header(context), cipher = createCipheriv('aes-256-gcm',key,aad.subarray(MAGIC.length,MAGIC.length+IV_LENGTH));
  cipher.setAAD(aad);
  try {
    const output = createWriteStream(staged,{flags:'wx',mode:0o600});
    output.write(aad);
    await pipeline(typeof input==='function'?input():input,cipher,output);
    await appendFile(staged,cipher.getAuthTag());
    await publish(staged,destination);
  } finally { await unlink(staged).catch(()=>{}); }
}
export async function encryptFile(source,destination,key,context) {
  assertNoLinks(source);
  if (!lstatSync(source).isFile()) throw Error('Arquivo de origem inválido.');
  await encryptStream(()=>createReadStream(source),destination,key,context);
}
async function decipher(source,key,context,output) {
  const info = await readHeader(source,context), decoder = createDecipheriv('aes-256-gcm',key,info.iv);
  decoder.setAAD(info.aad); decoder.setAuthTag(info.tag);
  const input = info.end >= info.start ? createReadStream(source,{start:info.start,end:info.end}) : (await import('node:stream')).Readable.from([]);
  await pipeline(input,decoder,typeof output==='function'?output():output);
}
export async function verifyEncryptedFile(source,key,context) {
  try { await decipher(source,key,context,new Writable({write(_chunk,_encoding,done){done();}})); }
  catch { throw Error('Autenticação do backup falhou: arquivo alterado, tipo incorreto ou chave inválida.'); }
}
export async function decryptFile(source,destination,key,context) {
  assertNoLinks(destination);
  if (existsSync(destination)) throw Error('O arquivo de destino já existe.');
  assertPrivateDirectory(dirname(destination));
  const staged=resolve(dirname(destination),'.crypto-'+randomUUID()+'.tmp');
  try {
    // Partial plaintext stays in a restricted staging file; publish only after GCM final verifies the tag.
    await decipher(source,key,context,()=>createWriteStream(staged,{flags:'wx',mode:0o600}));
    await publish(staged,destination);
  } catch (error) {
    if (error?.code === 'EEXIST') throw Error('O arquivo de destino já existe.');
    throw Error('Autenticação do backup falhou: arquivo alterado, tipo incorreto ou chave inválida.');
  } finally { await unlink(staged).catch(()=>{}); }
}
export async function hashFile(file) {
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(file))hash.update(chunk);
  return hash.digest('hex');
}
