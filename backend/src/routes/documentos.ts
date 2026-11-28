import {Router} from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import {randomUUID} from 'node:crypto';
import {createReadStream,mkdirSync} from 'node:fs';
import {open,rename,stat,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {z} from '../config/validacao.js';
import {rows,pool} from '../config/database.js';
import {autenticar,permitir,sessao} from '../middleware/security.js';
import {asyncRoute,office,numeroId,auditar,idConsulta} from '../utils/common.js';
import {diretorioDocumentos} from '../config/ambiente.js';
const router=Router();router.use(autenticar,permitir('ADMIN','ADVOGADO','ESTAGIARIO','SECRETARIA'));
const diretorio=diretorioDocumentos;
function filtroSigilo(req:import('express').Request){const s=sessao(req);if(s.papel==='ADMIN')return {sql:'',params:[] as number[]};if(s.papel==='ESTAGIARIO')return {sql:' AND p.responsavel_id=?',params:[s.id]};return {sql:' AND (d.processo_id IS NULL OR p.sigilo=0 OR p.responsavel_id=?)',params:[s.id]};}
async function acessarProcesso(req:import('express').Request,id:number|null){const s=sessao(req);if(id==null)return s.papel!=='ESTAGIARIO';const x=await rows('SELECT sigilo,responsavel_id FROM processos WHERE id=? AND escritorio_id=?',[id,office(req)]);if(!x.length)return false;if(s.papel==='ADMIN')return true;if(s.papel==='ESTAGIARIO')return x[0].responsavel_id===s.id;return !x[0].sigilo||x[0].responsavel_id===s.id;}
const temporarios=join(diretorio,'_temporarios');mkdirSync(temporarios,{recursive:true,mode:0o700});
const upload=multer({storage:multer.diskStorage({destination:temporarios,filename:(_req,_file,cb)=>cb(null,randomUUID())}),limits:{fileSize:10*1024*1024,files:1,fields:2,parts:3}});
// Uploads occupy disk and scanner capacity before office quota checks complete.
const limiteUpload=rateLimit({windowMs:5*60_000,limit:30,standardHeaders:'draft-7',legacyHeaders:false,message:{erro:'Muitos uploads. Aguarde alguns minutos e tente novamente.'}});
/** Confere entradas mínimas do OOXML sem descompactar; não substitui scanner antivírus. */
async function docxValido(path:string){
 const f=await open(path,'r');try{
  const info=await f.stat(),tailSize=Math.min(info.size,65557);if(tailSize<22)return false;
  const tail=Buffer.alloc(tailSize);await f.read(tail,0,tailSize,info.size-tailSize);
  let eocd=-1;for(let i=tail.length-22;i>=0;i--){if(tail.readUInt32LE(i)===0x06054b50){eocd=i;break;}}
  if(eocd<0)return false;
  const tamanho=tail.readUInt32LE(eocd+12),inicio=tail.readUInt32LE(eocd+16);
  if(tamanho<46||tamanho>2*1024*1024||inicio+tamanho>info.size)return false;
  const central=Buffer.alloc(tamanho);await f.read(central,0,tamanho,inicio);
  let n=0;const entries=new Set<string>();
  for(let pos=0;pos+46<=central.length;){
   if(central.readUInt32LE(pos)!==0x02014b50)return false;
   const flag=central.readUInt16LE(pos+8),filenameSize=central.readUInt16LE(pos+28),extra=central.readUInt16LE(pos+30),comment=central.readUInt16LE(pos+32);
   if(flag&1)return false;const end=pos+46+filenameSize+extra+comment;if(end>central.length)return false;
   const name=central.subarray(pos+46,pos+46+filenameSize).toString('utf8').replace(/\\/g,'/');
   if(name.startsWith('/')||name.includes('..')||/\.(exe|js|vbs|bat|cmd|ps1)$/i.test(name)||/vbaProject\.bin/i.test(name))return false;
   entries.add(name);n++;if(n>1000)return false;pos=end;
  }
  return entries.has('[Content_Types].xml')&&entries.has('word/document.xml')&&entries.has('_rels/.rels');
 }finally{await f.close();}
}
async function identificar(path:string,nome:string):Promise<string|null>{
 const fh=await open(path,'r');const b=Buffer.alloc(12);
 try{await fh.read(b,0,12,0);}finally{await fh.close();}
 const ext=nome.toLowerCase().split('.').at(-1);
 if(ext==='pdf'&&b.subarray(0,5).toString()==='%PDF-')return 'application/pdf';
 if(ext==='png'&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'image/png';
 if(['jpg','jpeg'].includes(ext||'')&&b.subarray(0,3).equals(Buffer.from([255,216,255])))return 'image/jpeg';
 if(ext==='docx'&&b.subarray(0,4).equals(Buffer.from([80,75,3,4]))&&await docxValido(path))return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
 return null;
}
async function antivírus(path:string){
 const bin=process.env.CLAMSCAN_PATH;
 if(!bin){if(process.env.NODE_ENV==='production')throw Error('Scanner antivírus obrigatório em produção');return;}
 // Nunca executar por shell; argv não é interpretado como comando.
 await new Promise<void>((resolve,reject)=>{
  const p=spawn(bin,['--no-summary','--',path],{shell:false,stdio:'ignore'});
  const timeout=setTimeout(()=>{p.kill('SIGKILL');reject(Error('Timeout na análise antivírus'));},60_000);
  p.on('error',e=>{clearTimeout(timeout);reject(e);});
  p.on('close',code=>{clearTimeout(timeout);code===0?resolve():reject(Error('Arquivo rejeitado pela verificação antivírus'))});
 });
}
router.get('/',asyncRoute(async(req,res)=>{
 const after=Math.max(0,Number.parseInt(String(req.query.antes||'0'),10)||0);const limit=50;
 const processo=idConsulta.parse(req.query.processo);
 const scope=filtroSigilo(req);const a=await rows(`SELECT d.id,d.nome_original,d.mime,d.tamanho_bytes,d.criado_em,d.compartilhar_cliente,p.numero processo_numero FROM documentos d LEFT JOIN processos p ON p.id=d.processo_id AND p.escritorio_id=d.escritorio_id WHERE d.escritorio_id=? ${scope.sql} ${processo!==undefined?'AND d.processo_id=?':''} ${after?'AND d.id < ?':''} ORDER BY d.id DESC LIMIT ?`,[office(req),...scope.params,...(processo!==undefined?[processo]:[]),...(after?[after]:[]),limit]);
 res.json(a);
}));
router.post('/',limiteUpload,upload.single('arquivo'),asyncRoute(async(req,res)=>{
 if(!req.file)return res.status(400).json({erro:'Selecione um arquivo'});
 const tmp=req.file.path;let destino:string|undefined;
 try{
  const processoId=z.union([z.coerce.number().int().positive(),z.literal(''),z.undefined()]).parse(req.body.processo_id);
  const proc=typeof processoId==='number'?processoId:null;
  if(!(await acessarProcesso(req,proc)))return res.status(403).json({erro:'Processo não autorizado'});
  const nome=req.file.originalname.slice(0,255);const mime=await identificar(tmp,nome);
  if(!mime)return res.status(400).json({erro:'Arquivo inválido. Permitidos PDF, PNG, JPG e DOCX até 10 MB.'});
  await antivírus(tmp);
  const chave=randomUUID();const pasta=join(diretorio,String(office(req)));
  mkdirSync(pasta,{recursive:true,mode:0o700});destino=join(pasta,chave);
  const c=await pool.getConnection();
  try{await c.beginTransaction();
   await c.execute('SELECT id FROM escritorios WHERE id=? FOR UPDATE',[office(req)]);
   const [result]=await c.execute<any[]>(`SELECT p.armazenamento_mb,COALESCE((SELECT SUM(d.tamanho_bytes) FROM documentos d WHERE d.escritorio_id=?),0) usado FROM assinaturas a JOIN planos p ON p.id=a.plano_id WHERE a.escritorio_id=? ORDER BY a.id DESC LIMIT 1`,[office(req),office(req)]);
   if(!result.length||Number(result[0].usado)+req.file.size>Number(result[0].armazenamento_mb)*1024*1024){await c.rollback();return res.status(413).json({erro:'Limite de armazenamento do plano atingido'});}
   // Operação de arquivo antes do COMMIT; falha SQL remove o arquivo.
   await rename(tmp,destino);
   const [ret]=await c.execute<any>('INSERT INTO documentos(escritorio_id,processo_id,nome_original,arquivo_chave,mime,tamanho_bytes,enviado_por) VALUES(?,?,?,?,?,?,?)',[office(req),proc,nome,chave,mime,req.file.size,sessao(req).id]);
   await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[office(req),sessao(req).id,'ENVIAR','documentos',ret.insertId,'{}']);
   await c.commit();destino=undefined;res.status(201).json({id:ret.insertId});
  }catch(e){await c.rollback();throw e;}finally{c.release();}
 }finally{await unlink(tmp).catch(()=>{});if(destino)await unlink(destino).catch(()=>{});}
}));
router.patch('/:id/compartilhar',permitir('ADMIN','ADVOGADO'),asyncRoute(async(req,res)=>{
 const {compartilhar}=z.object({compartilhar:z.boolean()}).strict().parse(req.body);
 const scope=filtroSigilo(req),id=numeroId(req),s=sessao(req),c=await pool.getConnection();
 try{
  await c.beginTransaction();
  const [d]=await c.execute<any[]>(`SELECT d.processo_id FROM documentos d LEFT JOIN processos p ON p.id=d.processo_id AND p.escritorio_id=d.escritorio_id WHERE d.id=? AND d.escritorio_id=? ${scope.sql} FOR UPDATE`,[id,s.escritorioId,...scope.params]);
  if(!d.length){await c.rollback();return res.status(404).json({erro:'Documento não encontrado'});}
  if(compartilhar&&!d[0].processo_id){await c.rollback();return res.status(400).json({erro:'Vincule o documento a um processo antes de compartilhá-lo'});}
  await c.execute('UPDATE documentos SET compartilhar_cliente=? WHERE id=? AND escritorio_id=?',[compartilhar?1:0,id,s.escritorioId]);
  await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[s.escritorioId,s.id,'COMPARTILHAR_CLIENTE','documentos',id,JSON.stringify({compartilhar})]);
  await c.commit();
  res.json({mensagem:compartilhar?'Documento liberado no portal':'Compartilhamento revogado'});
 }catch(err){await c.rollback();throw err;}finally{c.release();}
}));
export async function enviarArquivo(res:import('express').Response,pasta:string,chave:string,nome:string,_mime:string){
 const arquivo=join(diretorio,pasta,chave);
 try{await stat(arquivo);}catch{return res.status(404).json({erro:'Arquivo indisponível'});}
 res.setHeader('Content-Type','application/octet-stream');res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Content-Disposition',`attachment; filename*=UTF-8''${encodeURIComponent(nome)}`);
 const stream=createReadStream(arquivo);
 stream.on('error',()=>{if(!res.headersSent)res.status(500).json({erro:'Falha ao ler arquivo'});else res.destroy();});
 stream.pipe(res);
}
router.get('/:id/baixar',asyncRoute(async(req,res)=>{
 const scope=filtroSigilo(req);const d=await rows(`SELECT d.nome_original,d.mime,d.arquivo_chave FROM documentos d LEFT JOIN processos p ON p.id=d.processo_id AND p.escritorio_id=d.escritorio_id WHERE d.id=? AND d.escritorio_id=? ${scope.sql} LIMIT 1`,[numeroId(req),office(req),...scope.params]);
 if(!d.length)return res.status(404).json({erro:'Documento não encontrado'});
 await auditar(req,'BAIXAR','documentos',numeroId(req));
 await enviarArquivo(res,String(office(req)),d[0].arquivo_chave,d[0].nome_original,d[0].mime);
}));
// Exclusão definitiva (direito de eliminação LGPD / política de retenção): só ADMIN, com auditoria.
router.delete('/:id',permitir('ADMIN'),asyncRoute(async(req,res)=>{
 const scope=filtroSigilo(req);
 const d=await rows(`SELECT d.id,d.arquivo_chave FROM documentos d LEFT JOIN processos p ON p.id=d.processo_id AND p.escritorio_id=d.escritorio_id WHERE d.id=? AND d.escritorio_id=? ${scope.sql} LIMIT 1`,[numeroId(req),office(req),...scope.params]);
 if(!d.length)return res.status(404).json({erro:'Documento não encontrado'});
 const c=await pool.getConnection();
 try{
  await c.beginTransaction();
  const [ret]=await c.execute<any>('DELETE FROM documentos WHERE id=? AND escritorio_id=?',[d[0].id,office(req)]);
  if(!ret.affectedRows){await c.rollback();return res.status(404).json({erro:'Documento não encontrado'});}
  await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[office(req),sessao(req).id,'EXCLUIR','documentos',d[0].id,'{}']);
  await c.commit();
 }catch(err){await c.rollback();throw err;}finally{c.release();}
 // Remove o arquivo depois do commit: se falhar, o registro já foi excluído e o arquivo órfão é apenas removido manualmente.
 await unlink(join(diretorio,String(office(req)),d[0].arquivo_chave)).catch(()=>{});
 res.json({mensagem:'Documento excluído'});
}));
export default router;
