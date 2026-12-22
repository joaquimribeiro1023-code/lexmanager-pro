
import {problemasAmbiente, diretorioDocumentos, origemPublica, diagnosticarEnderecoPublico} from './config/ambiente.js';

import express from 'express';
import {segurancaHttp} from './config/segurancaHttp.js';
import {frontendEstatico} from './config/frontendEstatico.js';
import rateLimit from 'express-rate-limit';

import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ZodError } from './config/validacao.js';
import {access} from 'node:fs/promises';
import {constants} from 'node:fs';
import {spawn} from 'node:child_process';
import { RegraNegocioError } from './utils/common.js';

import auth from './routes/auth.js';
import crud from './routes/crud.js';
import dashboard from './routes/dashboard.js';
import administracao from './routes/administracao.js';
import usuarios from './routes/usuarios.js';
import documentos from './routes/documentos.js';
import assinaturas from './routes/assinaturas.js';
import portal from './routes/portal.js';
import aprovacoes from './routes/aprovacoes.js';
import calculoPrazos from './routes/calculoPrazos.js';
import tribunais from './routes/tribunais.js';
import cobranca from './routes/cobranca.js';
import legislacao from './routes/legislacao.js';
import relatorios from './routes/relatorios.js';
import preferencias from './routes/preferencias.js';
import publicacoes from './routes/publicacoes.js';
import automacoes from './routes/automacoes.js';
import avisos from './routes/avisos.js';
import {iniciarAutomacoes} from './services/automacoes.js';
import {iniciarSincronizacaoDjen} from './services/djen.js';
import {iniciarNotificacoes} from './services/notificacoes.js';
import {iniciarConciliacaoCobranca} from './services/conciliacaoCobranca.js';
import {verificarEsquema} from './config/esquema.js';
import {lerDocumentoLegal, problemasDocumentosLegais} from './services/documentosLegais.js';

import { pool } from './config/database.js';

// ==========================================
// INICIALIZAÇÃO DO SERVIDOR
// ==========================================

const app = express();
let encerrando = false;
const pararServicos: Array<() => void | Promise<void>> = [];

const port = Number(process.env.PORT || 3001);

// ==========================================
// ORIGENS PERMITIDAS
// ==========================================

const allowedOrigins = new Set([
  `http://localhost:${port}`,
  `http://127.0.0.1:${port}`,
  // Origem do Go Live permitida apenas no desenvolvimento local.
  ...(process.env.NODE_ENV === 'development'
    ? ['http://127.0.0.1:5500', 'http://localhost:5500',
       'http://127.0.0.1:5501', 'http://localhost:5501',
       // .vscode/settings.json usa a 5502 para não colidir com o OfficeManager (5501).
       'http://127.0.0.1:5502', 'http://localhost:5502']
    : []),
  ...(
    process.env.APP_PUBLIC_URL
      ? [origemPublica()]
      : []
  )
]);

app.disable('x-powered-by');
app.use((req, res, next) => {
  const inicio = performance.now();
  res.once('finish', () => {
    if (res.statusCode >= 500 || process.env.NODE_ENV === 'production') {
      console.log(JSON.stringify({evento:'http',metodo:req.method,rota:req.route?.path || 'http',status:res.statusCode,duracaoMs:Math.round(performance.now()-inicio)}));
    }
  });
  next();
});

app.set(
  'trust proxy',
  process.env.TRUST_PROXY === '1' ? 1 : false
);

// ==========================================
// SEGURANÇA HTTP
// ==========================================

app.use(segurancaHttp());

// Recursos do navegador que o sistema não usa ficam desligados.
app.use((_req, res, next) => {
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()'
  );
  next();
});

// ==========================================
// PROTEÇÃO CONTRA REQUISIÇÕES INDEVIDAS
// ==========================================

app.use((req, res, next) => {

  if (
    ['GET', 'HEAD', 'OPTIONS'].includes(req.method)
  ) {
    return next();
  }

  // Mercado Pago envia eventos servidor-servidor, sem cabeçalho X-Lex-Request.
  // A rota é autenticada por HMAC antes de executar qualquer alteração.
  if (req.method === 'POST' && req.path === '/api/v1/cobranca/webhook') return next();

  const origin = req.headers.origin;

  if (origin && !allowedOrigins.has(origin)) {
    return void res.status(403).json({
      erro: 'Origem não autorizada'
    });
  }

  if (req.headers['x-lex-request'] !== '1') {
    return void res.status(403).json({
      erro: 'Requisição não autorizada (CSRF)'
    });
  }

  if (req.headers['sec-fetch-site'] === 'cross-site') {
    return void res.status(403).json({
      erro: 'Origem externa bloqueada'
    });
  }

  next();
});

// ==========================================
// CONFIGURAÇÃO JSON
// ==========================================

app.use(
  express.json({
    limit: '200kb'
  })
);

// ==========================================
// CACHE DA API
// ==========================================

app.use('/api/v1', (_req, res, next) => {

  res.setHeader('Cache-Control', 'no-store');

  next();

});

// ==========================================
// LIMITADOR DE REQUISIÇÕES
// ==========================================

app.use(
  '/api/v1',
  rateLimit({
    windowMs: 5 * 60_000,

    limit: 300,

    standardHeaders: 'draft-7',

    legacyHeaders: false,

    message: {
      erro: 'Muitas solicitações. Tente novamente depois.'
    }
  })
);

// ==========================================
// HEALTH CHECK - ROTA PÚBLICA
// VERIFICA CONEXÃO COM O MYSQL
// ==========================================

// IMPORTANTE:
// Esta rota precisa ficar ANTES das rotas
// que exigem autenticação.

app.get('/api/v1/health', async (_req, res) => {

  res.setHeader('X-Lex-Instance', 'health-v4-validado');

  try {

    await pool.query('SELECT 1');

    return void res.status(200).json({
      status: 'ok',
      diagnostico: 'health-v4-validado'
    });

  } catch (error) {

    console.error(
      '[HEALTH MYSQL]',
      error instanceof Error
        ? error.message
        : error
    );

    return void res.status(503).json({
      status: 'indisponivel',
      diagnostico: 'health-v4-validado'
    });

  }

});

// Readiness: informa somente se as tabelas essenciais estão presentes.
// Não retorna dados de clientes nem detalhes internos do SQL ao público.
app.get('/api/v1/ready', async (_req, res) => {
  try {
    if (encerrando) return void res.status(503).json({status:'indisponivel'});
    const faltando = await verificarEsquema();
    if (faltando.length) {
      return void res.status(503).json({status:'indisponivel',codigo:'ESTRUTURA_INCOMPLETA'});
    }
    await access(diretorioDocumentos, constants.W_OK);
    return void res.json({status:'ok'});
  } catch (error) {
    console.error('[READY]', error instanceof Error ? error.message : error);
    return void res.status(503).json({status:'indisponivel'});
  }
});

// ==========================================
// ROTAS DE AUTENTICAÇÃO
// ==========================================

app.use('/api/v1/auth', auth);

// ==========================================
// ROTAS DO DASHBOARD
// ==========================================

app.use('/api/v1/dashboard', dashboard);
app.use('/api/v1/administracao', administracao);

// ==========================================
// USUÁRIOS E PERMISSÕES
// ==========================================

app.use('/api/v1/usuarios', usuarios);
app.use('/api/v1/aprovacoes', aprovacoes);

// ==========================================
// DOCUMENTOS JURÍDICOS
// ==========================================

app.use('/api/v1/documentos', documentos);

// ==========================================
// ASSINATURAS
// ==========================================

app.use('/api/v1/assinatura', assinaturas);
app.use('/api/v1/cobranca', cobranca);
app.use('/api/v1/prazos-calculo', calculoPrazos);
app.use('/api/v1/tribunais', tribunais);
app.use('/api/v1/legislacao', legislacao);
app.use('/api/v1/relatorios', relatorios);
app.use('/api/v1/preferencias', preferencias);
app.use('/api/v1/publicacoes', publicacoes);
app.use('/api/v1/automacoes', automacoes);
app.use('/api/v1/avisos', avisos);

// ==========================================
// PORTAL DO CLIENTE
// ==========================================

app.use('/api/v1/portal', portal);

// ==========================================
// CRUD DO SISTEMA
// ==========================================

// Esta rota deve continuar depois
// da verificação de saúde do sistema.

app.use('/api/v1', crud);

// Rota de API inexistente (depois da autenticação do crud): JSON em vez da página HTML.
app.use('/api/v1', (_req, res) => {
  res.status(404).json({ erro: 'Rota não encontrada' });
});

// ==========================================
// FRONTEND HTML / CSS / JAVASCRIPT
// ==========================================

const frontend = join(
  fileURLToPath(new URL('.', import.meta.url)),
  '../../frontend'
);

app.use((req, res, next) => {
  if(!['GET','HEAD'].includes(req.method))return next();
  let caminho:string;
  try{caminho=decodeURIComponent(req.path).replace(/\\/g,'/');}
  catch{return void res.status(400).send('Endereço inválido.');}
  const nome=posix.normalize('/'+caminho).replace(/^\/+/, '');
  if(!['termos','termos.html','privacidade','privacidade.html'].includes(nome))return next();
  res.setHeader('Cache-Control', 'no-store');
  res.type('html').send(lerDocumentoLegal(nome.startsWith('termos') ? 'termos' : 'privacidade'));
});

app.use(frontendEstatico(frontend));

// Página 404 amigável para endereços inexistentes.
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  res.status(404).sendFile(join(frontend, '404.html'));
});

// ==========================================
// TRATAMENTO GLOBAL DE ERROS
// ==========================================

app.use((
  err: any,
  _req: express.Request,
  res: express.Response,
  _next: express.NextFunction
) => {

  // Dados inválidos
  if (err instanceof ZodError) {

    return void res.status(400).json({
      erro: 'Dados inválidos',

      detalhes: err.issues.map(
        x => `${x.path.join('.')}: ${x.message}`
      )
    });

  }

  // Banco conectado, mas estrutura SQL desatualizada. Não expor SQL/colunas ao navegador.
  if (err?.code === 'ER_NO_SUCH_TABLE' || err?.code === 'ER_BAD_FIELD_ERROR') {
    console.error('[BANCO DESATUALIZADO]', {
      codigo: err.code,
      mensagem: String(err.message || '').slice(0, 300)
    });
    return void res.status(503).json({
      erro: 'O banco de dados precisa de uma migração. Execute npm run diagnosticar no backend.',
      codigo: 'BANCO_DESATUALIZADO'
    });
  }

  // Registro duplicado
  if (err?.code === 'ER_DUP_ENTRY') {

    return void res.status(409).json({
      erro: 'Já existe um registro com esses dados'
    });

  }

  // Registro vinculado
  if (err?.code === 'ER_ROW_IS_REFERENCED_2') {

    return void res.status(409).json({
      erro: 'O registro está vinculado a outros dados'
    });

  }

  // JSON malformado ou corpo acima do limite: erro do cliente, não falha interna.
  if (err?.type === 'entity.parse.failed') {
    return void res.status(400).json({ erro: 'JSON inválido na requisição' });
  }

  if (err?.type === 'entity.too.large') {
    return void res.status(413).json({ erro: 'Requisição grande demais' });
  }

  // Demais erros do upload (campo inesperado, excesso de partes etc.)
  if (typeof err?.code === 'string' && err.code.startsWith('LIMIT_') && err.code !== 'LIMIT_FILE_SIZE') {
    return void res.status(400).json({ erro: 'Envio de arquivo inválido' });
  }

  // Arquivo acima do limite
  if (err?.code === 'LIMIT_FILE_SIZE') {

    return void res.status(413).json({
      erro: 'Arquivo maior que 10 MB'
    });

  }

  if (err instanceof RegraNegocioError) {
    return void res.status(err.status).json({ erro: err.message });
  }

  // Outros erros
  console.error('[ERRO]', {
    codigo: err?.code || 'INTERNAL',

    mensagem: String(
      err?.message || 'Erro desconhecido'
    ).slice(0, 300)
  });

  return void res.status(500).json({
    erro: 'Falha interna. Verifique o console do backend.'
  });

});

// ==========================================
// VALIDAÇÃO DA CHAVE JWT
// ==========================================

const errosAmbiente = problemasAmbiente();
if (process.env.NODE_ENV === 'production') errosAmbiente.push(...problemasDocumentosLegais());
if (errosAmbiente.length) {
  for (const erro of errosAmbiente) console.error('[CONFIGURAÇÃO]', erro);
  await pool.end();
  process.exit(1);
}

// ==========================================
// VALIDAÇÕES PARA PRODUÇÃO
// ==========================================

if (process.env.NODE_ENV === 'production') {
  try {
    const faltando = await verificarEsquema();
    if (faltando.length) throw Error('Banco incompleto. Execute o diagnóstico e as migrações antes de iniciar.');
    await access(diretorioDocumentos, constants.W_OK);
    await new Promise<void>((resolve, reject) => {
      const scanner = spawn(process.env.CLAMSCAN_PATH!, ['--version'], {shell:false,stdio:'ignore'});
      const timeout = setTimeout(() => {scanner.kill(); reject(Error('Scanner não respondeu.'));}, 15000);
      scanner.once('error', () => {clearTimeout(timeout); reject(Error('Scanner de uploads não executou.'));});
      scanner.once('close', code => {clearTimeout(timeout); code === 0 ? resolve() : reject(Error('Scanner de uploads indisponível.'));});
    });
  } catch (error) {
    console.error('[PRODUÇÃO]', error instanceof Error ? error.message : 'Falha ao verificar recursos.');
    await pool.end();
    process.exit(1);
  }
}

// ==========================================
// IDENTIFICAR O ARQUIVO EXECUTADO
// ==========================================

console.log(
  '[BOOT] Arquivo executado:',
  fileURLToPath(import.meta.url)
);

// ==========================================
// INICIAR SERVIDOR
// ==========================================

const servidor = app.listen(port, () => {

  console.log(
    `LexManager em http://localhost:${port}/login.html`
  );
  console.log(`[BOOT] Diagnostico publico: http://localhost:${port}/api/v1/health (health-v4-validado)`);
  // Os links de convite e confirmação saem com este endereço: se for de rede local, só abrem no mesmo Wi-Fi.
  const enderecoConvites=diagnosticarEnderecoPublico();
  console.log(`[BOOT] Endereco dos convites: ${enderecoConvites.origem}/login.html`);
  // Sem acentos, como as demais linhas [BOOT]: terminais antigos do Windows exibem UTF-8 errado.
  if(enderecoConvites.aviso)console.warn(`[BOOT] ATENCAO: ${enderecoConvites.aviso.normalize('NFD').replace(/[̀-ͯ]/g,'')}`);

  // Resumo diário de prazos por e-mail (só liga com e-mail configurado e migração aplicada).
  const notificacoesProntas=iniciarNotificacoes();
  pararServicos.push(async()=>{const parar=await notificacoesProntas;if(parar)await parar();});
  pararServicos.push(iniciarConciliacaoCobranca());
  // Publicações do DJEN: só consulta o CNJ quando há OAB cadastrada (e após a migração).
  pararServicos.push(iniciarSincronizacaoDjen());
  pararServicos.push(iniciarAutomacoes());

});

// ==========================================
// CONFIGURAÇÕES DE CONEXÃO
// ==========================================

servidor.requestTimeout = 60_000;

servidor.headersTimeout = 10_000;

servidor.keepAliveTimeout = 5_000;

// Erro legível quando outra instância já está usando a porta.
servidor.on('error', (erro: NodeJS.ErrnoException) => {
  if (erro.code === 'EADDRINUSE') {
    console.error(`[ERRO] Porta ${port} em uso. Encerre a outra instância do LexManager ou defina PORT=3002.`);
  } else {
    console.error('[ERRO] Não foi possível iniciar o servidor:', erro.message);
  }
  process.exit(1);
});

async function encerrar(sinal: string) {
  if (encerrando) return;
  encerrando = true;
  console.log(JSON.stringify({evento:'encerramento',sinal}));
  const prazo = setTimeout(() => {servidor.closeAllConnections(); process.exit(1);}, 30000);
  prazo.unref();
  try {
    const fecharHttp=new Promise<void>((resolve, reject) => servidor.close(erro => erro ? reject(erro) : resolve()));
    await Promise.all([fecharHttp,...pararServicos.map(parar => Promise.resolve(parar()))]);
    await pool.end();
    clearTimeout(prazo);
    process.exitCode = 0;
  } catch {console.error('[ENCERRAMENTO] Não foi possível concluir dentro da operação normal.'); process.exitCode = 1;}
}
process.once('SIGTERM', () => {void encerrar('SIGTERM');});
process.once('SIGINT', () => {void encerrar('SIGINT');});
