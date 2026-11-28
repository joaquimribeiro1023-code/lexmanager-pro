import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import dotenv from 'dotenv';

const raizPadrao=fileURLToPath(new URL('../../',import.meta.url));
const pastasLocais=new Set(['.git','node_modules','dist','coverage','.local-network','.migration-backups','arquivos_privados','secrets','backups','.aws','.idea','.agents','.codex']);
const modelo=nome=>['.env.example','.env.production.example','production.env.example'].includes(path.posix.basename(nome));
const campoSecreto=nome=>!nome.endsWith('_FILE')&&/(?:PASSWORD|SECRET|TOKEN|API_KEY|ENCRYPTION_KEY)$/.test(nome);
const localIgnorado=nome=>{
 const partes=nome.replaceAll('\\','/').split('/'),base=partes.at(-1);
 return partes.some(p=>pastasLocais.has(p)||/^\.(?:integracao|test-output)-/.test(p))||
  (base.startsWith('.env')&&!modelo(base))||base==='production.env'||
  /\.(?:log|pem|key|p12|pfx|sql\.zip|tar\.gz|sql\.gz|dump|bak)$/.test(base)||['.DS_Store','Thumbs.db'].includes(base);
};

function listarSemGit(raiz){
 const arquivos=[];
 function visitar(pasta){
  for(const item of fs.readdirSync(pasta,{withFileTypes:true})){
   const absoluto=path.join(pasta,item.name),nome=path.relative(raiz,absoluto).replaceAll('\\','/');
   if(localIgnorado(nome))continue;
   if(item.isDirectory())visitar(absoluto);else arquivos.push(nome);
  }
 }
 visitar(raiz);return arquivos;
}

export function arquivosCandidatos(raiz){
 const contexto=spawnSync('git',['rev-parse','--show-toplevel'],{cwd:raiz,encoding:'utf8',windowsHide:true});
 if(contexto.status===0&&path.resolve(contexto.stdout.trim())===path.resolve(raiz)){
  // Inclui arquivos já versionados, mesmo se uma nova regra os ignorar agora.
  const lista=spawnSync('git',['ls-files','-z','--cached','--others','--exclude-standard'],{cwd:raiz,encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024});
  if(lista.status!==0)throw Error('Não foi possível consultar os arquivos do Git.');
  const indice=spawnSync('git',['diff','--cached','--name-only','-z','--diff-filter=ACMR'],{cwd:raiz,encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024});
  if(indice.status!==0)throw Error('Não foi possível consultar os arquivos preparados para commit.');
  return {arquivos:[...new Set(lista.stdout.split('\0').filter(Boolean))],preparados:indice.stdout.split('\0').filter(Boolean),origem:'Git (arquivos locais e conteúdo preparado para commit)'};
 }
 return {arquivos:listarSemGit(raiz),preparados:[],origem:'triagem local sem índice Git; regras locais de exclusão'};
}

function segredosLocais(raiz){
 const segredos=[];
 for(const pasta of [raiz,path.join(raiz,'backend')]){
  if(!fs.existsSync(pasta))continue;
  for(const item of fs.readdirSync(pasta,{withFileTypes:true})){
   if(!item.isFile()||!item.name.startsWith('.env')||modelo(item.name))continue;
   const dados=dotenv.parse(fs.readFileSync(path.join(pasta,item.name)));
   for(const [campo,valor] of Object.entries(dados)){
    if(campoSecreto(campo)&&valor.length>=8&&!/^(?:fixture|teste|test-|COLE|COLOQUE|CHANGE|REPLACE|EXAMPLE|placeholder|GERAR|preencher)/i.test(valor))segredos.push({campo,valor});
   }
  }
 }
 return segredos;
}

export function verificarRepositorio({raiz=raizPadrao,arquivos}={}){
 const selecao=arquivos?{arquivos,preparados:[],origem:'lista explícita'}:arquivosCandidatos(raiz);
 const segredos=segredosLocais(raiz),problemas=[],vistos=new Set();
 const registrar=(arquivo,motivo,campo,origem)=>{
  const chave=JSON.stringify([arquivo,motivo,campo,origem]);if(vistos.has(chave))return;vistos.add(chave);
  problemas.push({arquivo,motivo,...(campo?{campo}:{}),...(origem?{origem}:{})});
 };
 const revisarConteudo=(arquivo,bytes,origem)=>{
  if(bytes.includes(0))return; // Binários não são interpretados como texto.
  const texto=bytes.toString('utf8');
  if(modelo(arquivo)){
   for(const [campo,valor] of Object.entries(dotenv.parse(texto)))if(campoSecreto(campo)&&valor.trim())registrar(arquivo,'O modelo deve manter senhas e chaves vazias',campo,origem);
  }
  for(const {campo,valor} of segredos)if(texto.includes(valor))registrar(arquivo,'Coincide com uma credencial do ambiente local',campo,origem);
  const padroes=[
   ['Chave privada',/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
   ['Token GitHub',/\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/],
   ['Chave de acesso AWS',/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
   ['Token de provedor',/\b(?:sk-proj-|sk_live_|APP_USR-|npm_)[A-Za-z0-9_-]{25,}\b/],
   ['Token Slack',/\bxox[baprs]-[A-Za-z0-9-]{20,}\b/]
  ];
  for(const [motivo,padrao] of padroes)if(padrao.test(texto))registrar(arquivo,motivo,undefined,origem);
 };
 const preparados=new Set(selecao.preparados);
 for(const entrada of selecao.arquivos){
  const arquivo=entrada.replaceAll('\\','/'),absoluto=path.resolve(raiz,arquivo),relativo=path.relative(raiz,absoluto);
  if(relativo.startsWith('..')||path.isAbsolute(relativo)){registrar(arquivo,'Caminho fora do repositório');continue;}
  if(localIgnorado(arquivo)){registrar(arquivo,'Arquivo local/privado ou gerado incluído no versionamento');continue;}
  if(preparados.has(entrada)){
   // Uma limpeza na cópia local não limpa a versão adicionada anteriormente
   // ao índice. Conferir o blob evita aprovar um commit ainda com a senha.
   const blob=spawnSync('git',['show',':'+entrada],{cwd:raiz,windowsHide:true,maxBuffer:20*1024*1024});
   if(blob.status!==0)registrar(arquivo,'Não foi possível verificar o conteúdo preparado',undefined,'índice Git');
   else revisarConteudo(arquivo,blob.stdout,'índice Git');
  }
  if(!fs.existsSync(absoluto))continue;
  if(fs.lstatSync(absoluto).isSymbolicLink()){registrar(arquivo,'Link simbólico precisa de revisão manual');continue;}
  revisarConteudo(arquivo,fs.readFileSync(absoluto));
 }
 return {origem:selecao.origem,arquivosVerificados:selecao.arquivos.length,problemas};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const resultado=verificarRepositorio();
  console.log(`REPOSITÓRIO: ${resultado.origem}; ${resultado.arquivosVerificados} arquivo(s).`);
  for(const p of resultado.problemas)console.error(`[REVISAR] ${p.arquivo}${p.origem?' ['+p.origem+']':''}: ${p.motivo}${p.campo?' ('+p.campo+')':''}`);
  console.log(resultado.problemas.length?`RESULTADO: ${resultado.problemas.length} ocorrência(s). Não envie esses arquivos antes de corrigir.`:'RESULTADO: nenhum padrão coberto foi encontrado. Confira também os arquivos do commit e o histórico.');
  process.exitCode=resultado.problemas.length?1:0;
 }catch{console.error('REPOSITÓRIO: falha na verificação. Nenhum conteúdo privado foi impresso.');process.exitCode=1;}
}
