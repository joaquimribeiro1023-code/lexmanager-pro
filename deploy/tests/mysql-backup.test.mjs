import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const helper = fileURLToPath(new URL('../../scripts/backup_common.ps1', import.meta.url));
const psQuote = value => `'${value.replaceAll("'", "''")}'`;

test('backup e restauracao preservam TLS e CA do MySQL sem colocar senha nos argumentos', {skip: process.platform !== 'win32'}, () => {
  const command = `
    $ErrorActionPreference='Stop'
    . ${psQuote(helper)}
    $cfg=[pscustomobject]@{host='db.example.invalid';port=3306;ssl=$true;sslCa='C:\\certificados com espaco\\ca.pem';password='nunca-em-argumentos'}
    $secure=@(Get-LexMySqlConnectionArguments $cfg 'backup_user')
    $cfg.ssl=$false
    $local=@(Get-LexMySqlConnectionArguments $cfg 'restore_user')
    $cfg.port=3306.5
    $blocked=$false
    try { [void](Get-LexMySqlConnectionArguments $cfg 'fixture') } catch { $blocked=$true }
    @{secure=$secure;local=$local;invalidPortBlocked=$blocked} | ConvertTo-Json -Compress
  `;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command],
    {encoding: 'utf8', windowsHide: true});
  assert.equal(result.status, 0, result.stderr);
  const parsed = JSON.parse(result.stdout.trim());
  assert.deepEqual(parsed.secure, ['--host=db.example.invalid', '--port=3306', '--user=backup_user', '--default-character-set=utf8mb4',
    '--ssl-mode=VERIFY_IDENTITY', '--ssl-ca=C:\\certificados com espaco\\ca.pem']);
  assert.deepEqual(parsed.local, ['--host=db.example.invalid', '--port=3306', '--user=restore_user', '--default-character-set=utf8mb4']);
  assert.equal(parsed.invalidPortBlocked, true);
  assert.ok(!result.stdout.includes('nunca-em-argumentos'));
});
