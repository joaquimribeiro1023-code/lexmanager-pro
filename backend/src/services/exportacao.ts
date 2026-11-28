import {constants} from 'node:fs';
import {mkdir,open,lstat,realpath,unlink,type FileHandle} from 'node:fs/promises';
import {join,resolve,relative,isAbsolute} from 'node:path';
import {randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import {pool} from '../config/database.js';
import {diretorioDocumentos} from '../config/ambiente.js';
import type {PoolConnection} from 'mysql2/promise';

const PAGINA=500;
const MAX_TAR=8**11-1;
const EXTENSOES:Record<string,string>={'application/pdf':'pdf','image/png':'png','image/jpeg':'jpg','application/vnd.openxmlformats-officedocument.wordprocessingml.document':'docx'};
const chaveValida=(chave:unknown)=>typeof chave==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(chave);
const mesmoCaminho=(a:string,b:string)=>process.platform==='win32'?resolve(a).toLowerCase()===resolve(b).toLowerCase():resolve(a)===resolve(b);
const dentro=(raiz:string,caminho:string)=>{const parte=relative(raiz,caminho);return parte!==''&&!parte.startsWith('..')&&!isAbsolute(parte);};

interface Entidade{nome:string;campos:string[];sql:string;parametros:(escritorio:number)=>unknown[]}
const entidade=(nome:string,tabela:string,campos:string):Entidade=>({nome,campos:campos.split(','),sql:`SELECT ${campos.split(',').map(c=>'t.'+c).join(',')} FROM ${tabela} t WHERE t.escritorio_id=? AND t.id>? ORDER BY t.id LIMIT ?`,parametros:e=>[e]});
export const entidadesExportacao:readonly Entidade[]=[
 entidade('clientes','clientes','id,tipo,nome,documento,email,telefone,observacoes,ativo,criado_em'),
 entidade('processos','processos','id,numero,titulo,tribunal,area,situacao,sigilo,cliente_id,responsavel_id,descricao,criado_em'),
 entidade('prazos','prazos','id,processo_id,responsavel_id,titulo,origem,criterio,data_final,situacao,criado_em'),
 entidade('historicoPrazos','historico_prazos','id,prazo_id,usuario_id,data_anterior,data_nova,justificativa,criado_em'),
 entidade('conferenciasPrazos','conferencias_prazos','id,prazo_id,usuario_id,entrada_json,previsao_calculada,fundamentacao,criado_em'),
 entidade('tarefas','tarefas','id,titulo,descricao,responsavel_id,prioridade,situacao,data_entrega,criado_em'),
 entidade('agenda','agenda','id,titulo,tipo,inicio,fim,local,processo_id,observacoes,compartilhar_cliente,criado_em'),
 entidade('lancamentos','lancamentos','id,descricao,tipo,valor,vencimento,status,cliente_id,compartilhar_cliente,criado_em'),
 entidade('documentos','documentos','id,processo_id,nome_original,arquivo_chave,mime,tamanho_bytes,enviado_por,compartilhar_cliente,criado_em'),
 entidade('usuarios','usuarios','id,nome,email,papel,ativo,cliente_id,email_verificado_em,notificacoes_email,criado_em'),
 entidade('assinaturas','assinaturas','id,plano_id,status,inicio,data_fim'),
 {...entidade('planos','planos','id,nome,max_usuarios,armazenamento_mb,preco_mensal,ativo,max_processos_ativos'),sql:'SELECT p.id,p.nome,p.max_usuarios,p.armazenamento_mb,p.preco_mensal,p.ativo,p.max_processos_ativos FROM planos p WHERE EXISTS (SELECT 1 FROM assinaturas a WHERE a.escritorio_id=? AND a.plano_id=p.id) AND p.id>? ORDER BY p.id LIMIT ?'},
 entidade('cobrancas','cobrancas_assinaturas','id,assinatura_id,referencia,preapproval_id,status_provider,valor_contratado,moeda,inicio_recorrencia_em,criado_em,atualizado_em,conciliado_em'),
 entidade('pagamentos','pagamentos_assinaturas','id,cobranca_id,referencia_provider,status_provider,valor,moeda,competencia_inicio,competencia_fim,criado_em,atualizado_em'),
 entidade('convitesClientes','convites_clientes','id,cliente_id,email,expira_em,utilizado_em,revogado_em,criado_por,criado_em'),
 entidade('convitesCadastro','convites_cadastro','id,criado_por,tipo,reutilizavel,expira_em,usado_em,criado_em'),
 entidade('solicitacoesAcesso','solicitacoes_acesso','id,usuario_id,tipo,status,dados_cliente,solicitado_em,decidido_em,decidido_por'),
 {...entidade('verificacoesEmail','verificacoes_email','id,usuario_id,expira_em,usado_em,criado_em'),sql:'SELECT t.id,t.usuario_id,t.expira_em,t.usado_em,t.criado_em FROM verificacoes_email t JOIN usuarios u ON u.id=t.usuario_id WHERE u.escritorio_id=? AND t.id>? ORDER BY t.id LIMIT ?'},
 {...entidade('recuperacoesSenha','recuperacoes_senha','id,usuario_id,expira_em,usado_em,criado_em'),sql:'SELECT t.id,t.usuario_id,t.expira_em,t.usado_em,t.criado_em FROM recuperacoes_senha t JOIN usuarios u ON u.id=t.usuario_id WHERE u.escritorio_id=? AND t.id>? ORDER BY t.id LIMIT ?'},
 {...entidade('notificacoes','notificacoes_enviadas','id,usuario_id,tipo,dia,itens,enviado_em'),sql:'SELECT t.id,t.usuario_id,t.tipo,t.dia,t.itens,t.enviado_em FROM notificacoes_enviadas t JOIN usuarios u ON u.id=t.usuario_id WHERE u.escritorio_id=? AND t.id>? ORDER BY t.id LIMIT ?'},
 entidade('processosNormas','processos_normas','id,processo_id,norma_id,dispositivo,observacao,criado_por,criado_em'),
 {nome:'normas',campos:'id,escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte,ativo,criado_por,criado_em,atualizado_em'.split(','),
  sql:`SELECT n.id,n.escritorio_id,n.urn,n.tipo,n.numero,n.data_norma,n.apelido,n.resumo,n.url_texto,n.fonte,n.ativo,n.criado_por,n.criado_em,n.atualizado_em FROM normas n
   WHERE (n.escritorio_id=? OR (n.escritorio_id IS NULL AND (EXISTS (SELECT 1 FROM processos_normas pn WHERE pn.escritorio_id=? AND pn.norma_id=n.id) OR EXISTS (SELECT 1 FROM dias_sem_expediente d WHERE d.escritorio_id=? AND d.norma_id=n.id)))) AND n.id>? ORDER BY n.id LIMIT ?`,parametros:e=>[e,e,e]},
 entidade('diasSemExpediente','dias_sem_expediente','id,dia,descricao,abrangencia,fundamento,norma_id,criado_por,criado_em'),
 entidade('auditoria','auditoria','id,usuario_id,acao,entidade,entidade_id,detalhes,criado_em')
];

/** Auditoria legada não pode reintroduzir credenciais ou payloads do provedor. */
export function detalhesAuditaveis(valor:unknown):unknown{
 if(typeof valor==='string'){try{valor=JSON.parse(valor);}catch{return {omitido:'detalhes não estruturados'};}}
 const limpar=(item:unknown,nivel=0):unknown=>{
  if(nivel>10)return '[omitido]';
  if(Array.isArray(item))return item.map(v=>limpar(v,nivel+1));
  if(item&&typeof item==='object')return Object.fromEntries(Object.entries(item).filter(([chave])=>!/(senha|password|token|secret|segredo|mfa|authorization|cookie|checkout|payload|credencial|codigo_hash|linkDev)/i.test(chave)).map(([chave,v])=>[chave,limpar(v,nivel+1)]));
  return item;
 };
 return valor&&typeof valor==='object'?limpar(valor):{omitido:'detalhes não estruturados'};
}

export interface ArquivoExportado{documentoId:number;nome:string;caminho:string;tamanho:number;dev:number;ino:number;mtimeMs:number;raiz:string;escritorio:number;chave:string}
class ArquivoInseguro extends Error{}

async function abrirDocumento(raiz:string,escritorio:number,chave:string){
 const raizReal=await realpath(raiz),pasta=join(raiz,String(escritorio));
 const infoPasta=await lstat(pasta);
 if(infoPasta.isSymbolicLink()||!infoPasta.isDirectory())throw new ArquivoInseguro('Pasta de documentos recusada');
 const pastaReal=await realpath(pasta);
 if(!mesmoCaminho(pastaReal,join(raizReal,String(escritorio))))throw new ArquivoInseguro('Pasta fora do armazenamento privado');
 const caminho=join(pasta,chave),info=await lstat(caminho);
 if(!info.isFile()||info.isSymbolicLink()||info.nlink!==1)throw new ArquivoInseguro('Arquivo não é um documento regular exclusivo');
 if(!mesmoCaminho(await realpath(caminho),join(pastaReal,chave)))throw new ArquivoInseguro('Arquivo fora do armazenamento privado');
 const arquivo=await open(caminho,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
 try{
  const atual=await arquivo.stat();
  if(!atual.isFile()||atual.nlink!==1||atual.dev!==info.dev||atual.ino!==info.ino)throw new ArquivoInseguro('Documento mudou durante a abertura');
  return {arquivo,info:atual,caminho};
 }catch(erro){await arquivo.close();throw erro;}
}

export async function prepararDocumento(raiz:string,escritorio:number,documento:Record<string,any>):Promise<{manifesto:Record<string,unknown>;arquivo?:ArquivoExportado}>{
 const documentoId=Number(documento.id);
 const manifesto:Record<string,unknown>={documentoId,nomeOriginal:documento.nome_original,estado:'ausente'};
 if(!Number.isSafeInteger(escritorio)||escritorio<=0||!Number.isSafeInteger(documentoId)||documentoId<=0||!chaveValida(documento.arquivo_chave))return {manifesto:{...manifesto,estado:'recusado',motivo:'Referência de armazenamento inválida'}};
 try{
  const {arquivo,info,caminho}=await abrirDocumento(raiz,escritorio,documento.arquivo_chave);
  await arquivo.close();
  if(!Number.isSafeInteger(info.size)||info.size>MAX_TAR||info.size!==Number(documento.tamanho_bytes))return {manifesto:{...manifesto,estado:'tamanho_divergente',motivo:'O tamanho do documento não corresponde ao cadastro'}};
  const nome=`documentos/${documentoId}.${EXTENSOES[String(documento.mime)]||'bin'}`;
  return {manifesto:{...manifesto,estado:'incluido',arquivo:nome,tamanhoBytes:info.size},arquivo:{documentoId,nome,caminho,tamanho:info.size,dev:info.dev,ino:info.ino,mtimeMs:info.mtimeMs,raiz,escritorio,chave:documento.arquivo_chave}};
 }catch(erro){
  const codigo=(erro as NodeJS.ErrnoException).code;
  if(erro instanceof ArquivoInseguro)return {manifesto:{...manifesto,estado:'recusado',motivo:'Link ou caminho de armazenamento inseguro'}};
  if(codigo==='ENOENT'||codigo==='ENOTDIR')return {manifesto};
  if(codigo==='EACCES'||codigo==='EPERM')return {manifesto:{...manifesto,estado:'sem_permissao'}};
  if(codigo==='ELOOP')return {manifesto:{...manifesto,estado:'recusado',motivo:'Link de armazenamento recusado'}};
  throw erro;
 }
}

export interface ExportacaoPreparada{json:string;tamanhoJson:number;arquivos:ArquivoExportado[];manifesto:Record<string,unknown>[];geradoEm:string;limpar:()=>Promise<void>}
interface OpcoesExportacao{comArquivos?:boolean;raiz?:string;signal?:AbortSignal;conectar?:()=>Promise<PoolConnection>}

/** Snapshot SQL paginado gravado em disco privado; não acumula todas as entidades em memória. */
export async function prepararExportacao(escritorio:number,opcoes:OpcoesExportacao={}):Promise<ExportacaoPreparada>{
 if(!Number.isSafeInteger(escritorio)||escritorio<=0)throw new Error('Escritório inválido');
 const raiz=resolve(opcoes.raiz||diretorioDocumentos),temporarios=join(raiz,'_temporarios');
 await mkdir(temporarios,{recursive:true,mode:0o700});
 const temporariosReais=await realpath(temporarios),raizReal=await realpath(raiz);
 if(!dentro(raizReal,temporariosReais)||(await lstat(temporarios)).isSymbolicLink())throw new Error('Diretório temporário de exportação inseguro');
 const json=join(temporarios,randomUUID()+'.exportacao.json');
 let gravador:FileHandle|undefined=await open(json,'wx',0o600),conexao:PoolConnection|undefined;
 const arquivos:ArquivoExportado[]=[],manifesto:Record<string,unknown>[]=[],geradoEm=new Date().toISOString();
 let tamanhoJson=0,snapshot=false;
 const limpar=async()=>{await gravador?.close().catch(()=>{});gravador=undefined;await unlink(json).catch(erro=>{if(erro.code!=='ENOENT')throw erro;});};
 const verificar=()=>opcoes.signal?.throwIfAborted();
 const escrever=async(texto:string)=>{
  verificar();const bytes=Buffer.from(texto);let offset=0;
  while(offset<bytes.length){const escrita=await gravador!.write(bytes,offset,bytes.length-offset,null);if(!escrita.bytesWritten)throw new Error('Falha ao gravar exportação');offset+=escrita.bytesWritten;}
  tamanhoJson+=bytes.length;
 };
 const abortar=()=>conexao?.destroy();
 try{
  verificar();conexao=await (opcoes.conectar?opcoes.conectar():pool.getConnection());
  opcoes.signal?.addEventListener('abort',abortar,{once:true});verificar();
  await conexao.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  await conexao.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');snapshot=true;
  const [escritorios]=await conexao.query<any[]>('SELECT id,nome,documento,criado_em FROM escritorios WHERE id=?',[escritorio]);
  if(!escritorios.length)throw new Error('Escritório não encontrado');
  const escritorioPublico=Object.fromEntries(['id','nome','documento','criado_em'].map(campo=>[campo,escritorios[0][campo]]));
  await escrever('{"versaoFormato":2,"geradoEm":'+JSON.stringify(geradoEm)+',"escritorio":'+JSON.stringify(escritorioPublico));
  for(const entidade of entidadesExportacao){
   await escrever(','+JSON.stringify(entidade.nome)+':[');let cursor=0,primeiro=true;
   while(true){
    verificar();const [pagina]=await conexao.query<any[]>(entidade.sql,[...entidade.parametros(escritorio),cursor,PAGINA]);
    for(const linha of pagina){
     verificar();const id=Number(linha.id);
     if(!Number.isSafeInteger(id)||id<=cursor)throw new Error('Cursor de exportação inválido');
     cursor=id;
     const registro:Record<string,unknown>={};
     for(const campo of entidade.campos)if(campo!=='arquivo_chave')registro[campo]=campo==='detalhes'?detalhesAuditaveis(linha[campo]):linha[campo];
     if(entidade.nome==='documentos'&&opcoes.comArquivos){
      const preparado=await prepararDocumento(raiz,escritorio,linha);manifesto.push(preparado.manifesto);
      if(preparado.arquivo)arquivos.push(preparado.arquivo);
     }
     await escrever((primeiro?'':',')+JSON.stringify(registro));primeiro=false;
    }
    if(pagina.length<PAGINA)break;
   }
   await escrever(']');
  }
  await escrever(',"manifestoArquivos":'+JSON.stringify({incluidos:Boolean(opcoes.comArquivos),total:manifesto.length,indisponiveis:manifesto.filter(m=>m.estado!=='incluido').length,documentos:manifesto})+',"observacao":'+JSON.stringify(opcoes.comArquivos?'Confira manifestoArquivos: documentos ausentes, alterados ou inseguros estão identificados e não foram incluídos.':'Os binários não estão incluídos nesta exportação JSON. Use a exportação com documentos para baixá-los juntos.')+'}');
  if(tamanhoJson>MAX_TAR)throw new Error('JSON excede o limite do formato de arquivo');
  await gravador.close();gravador=undefined;
  verificar();await conexao.commit();snapshot=false;
  return {json,tamanhoJson,arquivos,manifesto,geradoEm,limpar};
 }catch(erro){if(snapshot)await conexao?.rollback().catch(()=>{});await limpar();throw erro;}
 finally{opcoes.signal?.removeEventListener('abort',abortar);conexao?.release();}
}

/** Cabeçalho USTAR POSIX: nomes internos ASCII e nenhuma entrada de link. */
export function cabecalhoTar(nome:string,tamanho:number,mtime:number):Buffer{
 if(!/^(dados\.json|documentos\/[1-9][0-9]*\.(pdf|png|jpg|docx|bin))$/.test(nome)||Buffer.byteLength(nome)>100)throw new Error('Nome de arquivo inválido');
 if(!Number.isSafeInteger(tamanho)||tamanho<0||tamanho>MAX_TAR)throw new Error('Tamanho de arquivo inválido');
 const bloco=Buffer.alloc(512);
 const octal=(valor:number,inicio:number,tam:number)=>bloco.write(Math.floor(valor).toString(8).padStart(tam-1,'0')+'\0',inicio,tam,'ascii');
 bloco.write(nome,0,100,'ascii');octal(0o600,100,8);octal(0,108,8);octal(0,116,8);octal(tamanho,124,12);octal(Math.max(0,mtime),136,12);
 bloco.fill(32,148,156);bloco.write('0',156,1,'ascii');bloco.write('ustar\0',257,6,'ascii');bloco.write('00',263,2,'ascii');
 const soma=bloco.reduce((total,byte)=>total+byte,0);bloco.write(soma.toString(8).padStart(6,'0')+'\0 ',148,8,'ascii');
 return bloco;
}

async function* lerDescritor(arquivo:FileHandle,tamanho:number,signal?:AbortSignal){
 let lidos=0;
 while(lidos<tamanho){
  signal?.throwIfAborted();const bloco=Buffer.allocUnsafe(Math.min(64*1024,tamanho-lidos));
  const {bytesRead}=await arquivo.read(bloco,0,bloco.length,lidos);
  if(!bytesRead)throw new Error('Documento mudou durante a exportação');
  lidos+=bytesRead;yield bloco.subarray(0,bytesRead);
 }
}

export async function* gerarTar(exportacao:ExportacaoPreparada,signal?:AbortSignal):AsyncGenerator<Buffer>{
 const mtime=Math.floor(new Date(exportacao.geradoEm).getTime()/1000);
 const json=await open(exportacao.json,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
 try{
  signal?.throwIfAborted();const info=await json.stat();if(!info.isFile()||info.nlink!==1||info.size!==exportacao.tamanhoJson)throw new Error('Dados da exportação foram alterados');
  yield cabecalhoTar('dados.json',exportacao.tamanhoJson,mtime);
  yield* lerDescritor(json,exportacao.tamanhoJson,signal);
  const sobra=exportacao.tamanhoJson%512;if(sobra)yield Buffer.alloc(512-sobra);
 }finally{await json.close();}
 for(const referencia of exportacao.arquivos){
  signal?.throwIfAborted();const {arquivo,info}=await abrirDocumento(referencia.raiz,referencia.escritorio,referencia.chave);
  try{
   if(info.dev!==referencia.dev||info.ino!==referencia.ino||info.size!==referencia.tamanho||info.mtimeMs!==referencia.mtimeMs)throw new Error('Documento mudou após a preparação; solicite nova exportação');
   yield cabecalhoTar(referencia.nome,referencia.tamanho,mtime);
   yield* lerDescritor(arquivo,referencia.tamanho,signal);
   const final=await arquivo.stat();if(final.size!==info.size||final.mtimeMs!==info.mtimeMs)throw new Error('Documento mudou durante o download');
   const sobra=referencia.tamanho%512;if(sobra)yield Buffer.alloc(512-sobra);
  }finally{await arquivo.close();}
 }
 yield Buffer.alloc(1024);
}
export const streamTar=(exportacao:ExportacaoPreparada,signal?:AbortSignal)=>Readable.from(gerarTar(exportacao,signal));
