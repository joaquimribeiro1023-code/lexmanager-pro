import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, cpSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {readSecrets} from '../container/secrets.mjs';

const deploy = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const project = dirname(deploy);
const psQuote = value => `'${value.replaceAll("'", "''")}'`;

test('secret loader reads required and empty optional files without echoing credentials', () => {
  const loaded = readSecrets({DB_PASSWORD_FILE:'/db',RESEND_API_KEY_FILE:'/resend'}, path => path === '/db' ? 'fake-password\n' : '');
  assert.equal(loaded.DB_PASSWORD, 'fake-password');
  assert.ok(!('DB_PASSWORD_FILE' in loaded));
  assert.ok(!('RESEND_API_KEY' in loaded));
  assert.throws(() => readSecrets({DB_PASSWORD:'private-value',DB_PASSWORD_FILE:'/db'}), error => !error.message.includes('private-value'));
  assert.throws(() => readSecrets({JWT_SECRET_FILE:'/path'}, () => {throw Error('private-value');}), error => error.message.includes('JWT_SECRET_FILE') && !error.message.includes('private-value'));
});

test('setup preserves keys across reruns and creates no application credentials in the image context', () => {
  const fixture = mkdtempSync(join(tmpdir(),'lexmanager-deploy-test-'));
  try {
    cpSync(join(deploy,'setup.mjs'),join(fixture,'setup.mjs'));
    cpSync(join(deploy,'production.env.example'),join(fixture,'production.env.example'));
    const first = spawnSync(process.execPath,[join(fixture,'setup.mjs')],{encoding:'utf8'});
    assert.equal(first.status,0,first.stderr);
    const secrets = join(fixture,'secrets');
    const originals = Object.fromEntries(readdirSync(secrets).map(name => [name,readFileSync(join(secrets,name),'utf8')]));
    assert.match(originals['jwt_secret.txt'],/^[a-f0-9]{64}\n$/);
    assert.match(originals['mfa_encryption_key.txt'],/^[a-f0-9]{64}\n$/);
    assert.notEqual(originals['jwt_secret.txt'],originals['mfa_encryption_key.txt']);
    writeFileSync(join(fixture,'production.env'),'CUSTOM_KEEP=true\n');
    const second = spawnSync(process.execPath,[join(fixture,'setup.mjs')],{encoding:'utf8'});
    assert.equal(second.status,0,second.stderr);
    assert.equal(readFileSync(join(fixture,'production.env'),'utf8'),'CUSTOM_KEEP=true\n');
    for (const [name,value] of Object.entries(originals)) assert.equal(readFileSync(join(secrets,name),'utf8'),value);
  } finally {
    assert.ok(fixture.startsWith(join(tmpdir(),'lexmanager-deploy-test-')));
    rmSync(fixture,{recursive:true,force:true});
  }
});

test('PowerShell rejects sibling-prefix traversal and removal of its root', {skip:process.platform !== 'win32'}, () => {
  const helper = join(project,'scripts','backup_common.ps1');
  const command = `
    $ErrorActionPreference='Stop'
    . ${psQuote(helper)}
    $testRoot=Join-Path $env:TEMP 'lexmanager-path-fixture'
    $safe=Assert-LexChildPath $testRoot (Join-Path $testRoot 'sub')
    if (-not $safe.EndsWith('sub')) { throw 'safe child rejected' }
    foreach ($bad in @($testRoot, ($testRoot + '-sibling\\file'), (Join-Path $testRoot '..\\outside'))) {
      $blocked=$false
      try { [void](Assert-LexChildPath $testRoot $bad) } catch { $blocked=$true }
      if (-not $blocked) { throw 'unsafe path accepted' }
    }
  `;
  const result = spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-Command',command],{encoding:'utf8',windowsHide:true});
  assert.equal(result.status,0,result.stderr);
});

test('all PowerShell maintenance scripts parse without executing them', {skip:process.platform !== 'win32'}, () => {
  const command = `
    $errorsFound=@()
    foreach ($script in Get-ChildItem -LiteralPath ${psQuote(join(project,'scripts'))} -Filter '*.ps1') {
      $tokens=$null
      $parseErrors=$null
      [void][Management.Automation.Language.Parser]::ParseFile($script.FullName,[ref]$tokens,[ref]$parseErrors)
      $errorsFound += $parseErrors
    }
    if ($errorsFound.Count) { $errorsFound | ForEach-Object { Write-Error $_.Message }; exit 1 }
  `;
  const result = spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{encoding:'utf8',windowsHide:true});
  assert.equal(result.status,0,result.stderr);
});

test('PowerShell refuses junctions before traversing or deleting a backup tree', {skip:process.platform !== 'win32'}, () => {
  const fixture = mkdtempSync(join(tmpdir(),'lexmanager-junction-test-'));
  const root = join(fixture,'backups');
  const outside = join(fixture,'outside');
  mkdirSync(root);
  mkdirSync(outside);
  writeFileSync(join(outside,'keep.txt'),'preserve');
  try {
    symlinkSync(outside,join(root,'junction'),'junction');
    const command = `
      $ErrorActionPreference='Stop'
      . ${psQuote(join(project,'scripts','backup_common.ps1'))}
      $blocked=0
      try { [void](Assert-LexChildPath ${psQuote(root)} ${psQuote(join(root,'junction','keep.txt'))}) } catch { $blocked++ }
      try { Assert-LexSafeTree ${psQuote(root)} } catch { $blocked++ }
      if ($blocked -ne 2) { throw 'junction protection failed' }
    `;
    const result = spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-Command',command],{encoding:'utf8',windowsHide:true});
    assert.equal(result.status,0,result.stderr);
    assert.equal(readFileSync(join(outside,'keep.txt'),'utf8'),'preserve');
  } finally {
    assert.ok(fixture.startsWith(join(tmpdir(),'lexmanager-junction-test-')));
    rmSync(fixture,{recursive:true,force:true});
  }
});
