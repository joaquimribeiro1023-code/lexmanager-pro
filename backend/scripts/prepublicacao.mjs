import {mkdtemp, writeFile, unlink, rmdir, access} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {problemasAmbiente, diretorioDocumentos} from '../dist/config/ambiente.js';
import {problemasDocumentosLegais, lerDocumentoLegal} from '../dist/services/documentosLegais.js';
import {verificarEsquema} from '../dist/config/esquema.js';
import {pool} from '../dist/config/database.js';

let falhas = 0;
const falha = mensagem => {falhas++; console.log('[PENDENTE]', mensagem);};
console.log('PRÉ-PUBLICAÇÃO — verifica configuração e recursos; não publica nem envia e-mails.');
for (const erro of problemasAmbiente({...process.env, NODE_ENV: 'production'})) falha(erro);
for (const erro of problemasDocumentosLegais()) falha(erro);
for (const nome of ['termos','privacidade']) if (/<mark class="preencher">/.test(lerDocumentoLegal(nome))) falha(`${nome}: há campos públicos sem preenchimento.`);
try {
  const faltam = await verificarEsquema();
  if (faltam.length) for (const item of faltam) falha(`Esquema: ${item}`);
  else console.log('[OK] Esquema do MySQL.');
} catch (error) {falha(`Conexão MySQL: ${error.code || 'indisponível'}`);}
try {
  await access(diretorioDocumentos, constants.W_OK);
  const dir = await mkdtemp(join(diretorioDocumentos, '.preflight-'));
  try {const file = join(dir, 'escrita'); await writeFile(file, 'teste'); await unlink(file);}
  finally {await rmdir(dir);}
  console.log('[OK] Diretório privado permite escrita. Persistência deve ser comprovada após deploy.');
} catch {falha('Diretório privado indisponível ou sem permissão de escrita.');}
if (process.env.CLAMSCAN_PATH) {
  try {
    await new Promise((resolve, reject) => {
      const child = spawn(process.env.CLAMSCAN_PATH, ['--version'], {shell:false, stdio:'ignore'});
      const timeout = setTimeout(() => {child.kill(); reject(Error());}, 15000);
      child.once('error', () => {clearTimeout(timeout); reject(Error());});
      child.once('close', code => {clearTimeout(timeout); code === 0 ? resolve() : reject(Error());});
    });
    console.log('[OK] Executável do scanner. Faça também o teste de análise de arquivo no servidor.');
  } catch {falha('Scanner não executou corretamente.');}
}
if (process.env.MP_ACCESS_TOKEN || process.env.MP_WEBHOOK_SECRET) {
  if (!process.env.MP_ACCESS_TOKEN || !process.env.MP_WEBHOOK_SECRET) falha('Credenciais Mercado Pago incompletas.');
  const [planos] = await pool.query('SELECT COUNT(*) AS total FROM planos WHERE ativo=1 AND preco_mensal<=0').catch(() => [[{total:0}]]);
  if (Number(planos[0].total)) falha('Há planos ativos sem preço comercial.');
  console.log('[VALIDAR] Pagamentos e webhooks reais precisam de homologação no provedor.');
}
console.log('[VALIDAR] HTTPS público, entrega de e-mail, backup/restauração, persistência, testes entre escritórios e atendimento operacional.');
await pool.end();
console.log(falhas ? `RESULTADO: ${falhas} pendência(s) de configuração. Nenhuma publicação foi realizada.` : 'RESULTADO: verificações locais aprovadas; conclua a homologação operacional.');
process.exitCode = falhas ? 1 : 0;
