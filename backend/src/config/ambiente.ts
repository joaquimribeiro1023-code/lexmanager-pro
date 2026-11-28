import dotenv from 'dotenv';
import {existsSync, readFileSync, realpathSync} from 'node:fs';
import {dirname, join, resolve, relative, isAbsolute, basename} from 'node:path';
import {fileURLToPath} from 'node:url';

// src/config e dist/config têm a mesma profundidade em relação ao backend.
let raiz = dirname(fileURLToPath(import.meta.url));
while (!existsSync(join(raiz, 'package.json')) && dirname(raiz) !== raiz) raiz = dirname(raiz);
export const backendDir = raiz;
export const arquivoAmbiente = process.env.DOTENV_CONFIG_PATH
  ? resolve(process.env.DOTENV_CONFIG_PATH)
  : join(backendDir, '.env');
dotenv.config({path: arquivoAmbiente});

const segredos = ['DB_PASSWORD','JWT_SECRET','MFA_ENCRYPTION_KEY','SMTP_PASSWORD',
  'RESEND_API_KEY','MP_ACCESS_TOKEN','MP_WEBHOOK_SECRET','DATAJUD_API_KEY'];
for (const nome of segredos) {
  const arquivo = process.env[`${nome}_FILE`];
  if (arquivo && !process.env[nome]) {
    process.env[nome] = readFileSync(arquivo, 'utf8').replace(/\r?\n$/, '');
  }
}

export const diretorioDocumentos = resolve(process.env.STORAGE_DIR || join(backendDir, 'arquivos_privados'));

function caminhoRealProjetado(caminho: string): string {
  const partes: string[] = [];
  let existente = resolve(caminho);
  while (!existsSync(existente) && dirname(existente) !== existente) {partes.unshift(basename(existente)); existente = dirname(existente);}
  return resolve(realpathSync(existente), ...partes);
}
function dentro(base: string, alvo: string): boolean {
  const diferenca = relative(base, alvo);
  return diferenca === '' || (!diferenca.startsWith('..') && !isAbsolute(diferenca));
}
export function armazenamentoPrivado(caminho: string): boolean {
  const publico = caminhoRealProjetado(join(backendDir, '..', 'frontend'));
  const privado = caminhoRealProjetado(caminho);
  return !dentro(publico, privado) && !dentro(privado, publico);
}
if (!armazenamentoPrivado(diretorioDocumentos)) throw Error('STORAGE_DIR deve ficar fora da árvore pública do frontend.');

export function origemPublica(env: NodeJS.ProcessEnv = process.env): string {
  try {return new URL(env.APP_PUBLIC_URL || `http://localhost:${env.PORT || 3001}`).origin;}
  catch {return '';}
}

// Endereço que vai dentro dos links enviados por e-mail (convites, confirmação). Se for de rede
// local ou sem HTTPS, o link falha fora deste computador/Wi-Fi sem nenhum erro visível: a página
// simplesmente não carrega no celular de quem foi convidado.
export type TipoEnderecoPublico = 'PUBLICO' | 'LOCAL' | 'REDE_PRIVADA' | 'SEM_HTTPS';
export interface DiagnosticoEndereco { origem: string; tipo: TipoEnderecoPublico; aviso?: string }

function enderecoLoopback(host: string): boolean {
  return host === 'localhost' || host.endsWith('.localhost') || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)
    || host === '0.0.0.0' || host === '[::1]' || host === '[::]';
}

function enderecoDeRedePrivada(host: string): boolean {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    // 10/8, 172.16/12, 192.168/16, link-local 169.254/16 e CGNAT/Tailscale 100.64/10.
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  }
  // IPv6: fc00::/7 (local único) e fe80::/10 (link-local).
  if (host.startsWith('[')) return /^\[(f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):/.test(host);
  // Nome sem ponto (ex.: meu-pc) ou sufixos que só existem dentro de redes locais.
  return !host.includes('.') || /\.(local|lan|home|internal|intranet|localdomain|home\.arpa)$/.test(host);
}

export function diagnosticarEnderecoPublico(env: NodeJS.ProcessEnv = process.env): DiagnosticoEndereco {
  const origem = origemPublica(env);
  // URL inválida: problemasAmbiente já impede a inicialização.
  if (!origem) return { origem, tipo: 'PUBLICO' };
  const { hostname, protocol } = new URL(origem);
  const host = hostname.toLowerCase();
  if (enderecoLoopback(host)) {
    return { origem, tipo: 'LOCAL', aviso: `O link do convite usa ${origem}, endereço que só abre neste computador. `
      + 'Para a outra pessoa conseguir abrir, publique o sistema com HTTPS e ajuste APP_PUBLIC_URL '
      + '(para testar no celular, use o IP do computador, na mesma rede Wi-Fi).' };
  }
  if (enderecoDeRedePrivada(host)) {
    return { origem, tipo: 'REDE_PRIVADA', aviso: `O link do convite usa ${origem}, endereço de rede local. `
      + 'Ele só abre em aparelhos ligados ao mesmo Wi-Fi, com este computador ligado e o sistema em execução; '
      + 'no 4G ou em outra rede o site não carrega. '
      + 'Para convidar de qualquer lugar, publique o sistema com HTTPS e ajuste APP_PUBLIC_URL.' };
  }
  if (protocol !== 'https:') {
    return { origem, tipo: 'SEM_HTTPS', aviso: `O link do convite usa ${origem}, sem HTTPS: a senha que a pessoa criar `
      + 'trafegaria sem criptografia. Use um endereço https:// em APP_PUBLIC_URL.' };
  }
  return { origem, tipo: 'PUBLICO' };
}

// Para espalhar na resposta das rotas de convite: vazio quando o endereço é público e seguro.
export function campoAvisoEndereco(env: NodeJS.ProcessEnv = process.env): { avisoEndereco?: string } {
  const { aviso } = diagnosticarEnderecoPublico(env);
  return aviso ? { avisoEndereco: aviso } : {};
}

// Exceção temporária para testes locais. Os valores dos planos são preservados.
export function limiteFuncionariosAtivo(env: NodeJS.ProcessEnv = process.env): boolean {
  return !(['development','test'].includes(env.NODE_ENV || '') && env.LIMITE_FUNCIONARIOS_ATIVO === 'false');
}

export function problemasAmbiente(env: NodeJS.ProcessEnv = process.env): string[] {
  const erros: string[] = [];
  if (env.NODE_ENV && !['development','test','production'].includes(env.NODE_ENV)) erros.push('NODE_ENV deve ser development, test ou production.');
  const porta = Number(env.PORT || 3001);
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) erros.push('PORT deve estar entre 1 e 65535.');
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32 || /COLE|COLOQUE|CHAVE_SEGURA|JWT_SECRET/i.test(env.JWT_SECRET)) {
    erros.push('JWT_SECRET precisa de uma chave aleatória com pelo menos 32 caracteres.');
  }
  for (const nome of ['DEV_AUTO_VERIFY_EMAIL','CADASTRO_ESCRITORIO_SEM_EMAIL','DB_SSL','NOTIFICACOES_ATIVAS','NOTIFICACOES_FIM_DE_SEMANA','COBRANCA_CONCILIACAO_ATIVA','LIMITE_FUNCIONARIOS_ATIVO']) {
    if (env[nome] !== undefined && !['true','false',''].includes(env[nome]!)) erros.push(`${nome} deve ser true ou false.`);
  }
  for (const [nome,padrao,min,max] of [['DB_PORT',3306,1,65535],['SMTP_PORT',465,1,65535],['DB_POOL_SIZE',10,1,100],['NOTIFICACOES_HORA',8,0,23],['COBRANCA_CONCILIACAO_MINUTOS',30,5,1440],['COBRANCA_CONCILIACAO_LOTE',25,1,100]] as const) {
    const valor=env[nome]||String(padrao),numero=Number(valor);
    if(!/^\d+$/.test(valor)||!Number.isInteger(numero)||numero<min||numero>max)erros.push(`${nome} deve ser inteiro entre ${min} e ${max}.`);
  }
  if(env.STORAGE_DIR&&!armazenamentoPrivado(env.STORAGE_DIR))erros.push('STORAGE_DIR deve ficar fora do frontend.');
  if(env.APP_PUBLIC_URL||env.NODE_ENV==='production'){
    try {
      const url=new URL(env.APP_PUBLIC_URL||'');
      if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||!['','/'].includes(url.pathname))throw Error();
    }catch{erros.push('APP_PUBLIC_URL deve ser uma origem HTTP(S) válida, sem caminho, usuário ou senha.');}
  }
  if (env.NODE_ENV !== 'production') return erros;
  if (env.LIMITE_FUNCIONARIOS_ATIVO === 'false') erros.push('LIMITE_FUNCIONARIOS_ATIVO=false só é permitido em development ou test.');
  try {
    const url = new URL(env.APP_PUBLIC_URL || '');
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)) throw Error();
  } catch { erros.push('APP_PUBLIC_URL deve ser uma origem HTTPS válida, sem caminho, usuário ou senha.'); }
  if (!env.DB_USER?.trim() || env.DB_USER.trim().toLowerCase() === 'root') erros.push('Produção exige DB_USER próprio, diferente de root.');
  if (!env.DB_PASSWORD) erros.push('DB_PASSWORD precisa estar configurada.');
  if (!env.DB_NAME?.trim()) erros.push('DB_NAME precisa estar configurado.');
  if (!env.EMAIL_FROM || !(env.RESEND_API_KEY || (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASSWORD))) erros.push('Configure EMAIL_FROM e SMTP completo ou Resend.');
  if (!env.CLAMSCAN_PATH) erros.push('CLAMSCAN_PATH precisa apontar para o scanner de uploads.');
  if (!/^[a-f0-9]{64}$/i.test(env.MFA_ENCRYPTION_KEY || '')) erros.push('MFA_ENCRYPTION_KEY precisa ter 64 caracteres hexadecimais.');
  if (env.DEV_AUTO_VERIFY_EMAIL === 'true') erros.push('DEV_AUTO_VERIFY_EMAIL precisa estar desativado em produção.');
  if (env.CADASTRO_ESCRITORIO_SEM_EMAIL === 'true') erros.push('CADASTRO_ESCRITORIO_SEM_EMAIL precisa estar desativado em produção: a confirmação de e-mail é obrigatória para clientes reais.');
  return erros;
}
