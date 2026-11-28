import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readSecrets} from './secrets.mjs';

try {
  const loaded = readSecrets(process.env);
  // Remove *_FILE after loading so a second loader does not reject the pair.
  for (const name of Object.keys(process.env)) {
    if (name.endsWith('_FILE') && !(name in loaded)) delete process.env[name];
  }
  Object.assign(process.env, loaded);
  const target = process.argv[2] || 'dist/server.js';
  process.argv = [process.argv[0], resolve(target), ...process.argv.slice(3)];
  await import(pathToFileURL(resolve(target)).href);
} catch (error) {
  // Startup errors must not echo secret values, SQL or authentication URLs.
  console.error('[CONTAINER] Inicialização recusada:', error instanceof Error ? error.message : 'erro');
  process.exitCode = 1;
}
