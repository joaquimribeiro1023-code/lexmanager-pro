import {Router} from 'express';
import bcrypt from 'bcryptjs';
import {createHash,randomBytes} from 'node:crypto';
import rateLimit from 'express-rate-limit';
import {z} from '../config/validacao.js';
import type {PoolConnection} from 'mysql2/promise';
import {rows,pool} from '../config/database.js';
import {autenticar,permitir,sessao,sign,registrarSessao} from '../middleware/security.js';
import {enviarArquivo} from './documentos.js';
import {asyncRoute,auditar,office,numeroId,senhaSegura,RegraNegocioError} from '../utils/common.js';
import {enviarConviteCliente} from '../services/email.js';
import {diagnosticarErroEmail} from '../services/erroEmail.js';
import {campoAvisoEndereco} from '../config/ambiente.js';
const router=Router();
const sha=(token:string)=>createHash('sha256').update(token).digest('hex');
const limite=rateLimit({windowMs:60*60_000,limit:15,standardHeaders:'draft-7',legacyHeaders:false});
const limiteVerificacao=rateLimit({windowMs:15*60_000,limit:30,standardHeaders:'draft-7',legacyHeaders:false});

// A tela verifica a validade antes de pedir a senha, sem divulgar os dados do
// destinatário. A ativação continua revalidando tudo dentro da transação.
router.post('/convite/verificar',limiteVerificacao,asyncRoute(async(req,res)=>{
 const {token}=z.object({token:z.string().regex(/^[a-f0-9]{64}$/)}).strict().parse(req.body);
 const convites=await rows(`SELECT c.expira_em FROM convites_clientes c
  JOIN clientes cl ON cl.id=c.cliente_id AND cl.escritorio_id=c.escritorio_id AND cl.ativo=1
  WHERE c.token_hash=? AND c.utilizado_em IS NULL AND c.revogado_em IS NULL AND c.expira_em>NOW()
  AND NOT EXISTS(SELECT 1 FROM usuarios u WHERE u.escritorio_id=c.escritorio_id AND u.cliente_id=c.cliente_id AND u.papel='CLIENTE' AND u.ativo=1)
  AND NOT EXISTS(SELECT 1 FROM usuarios u WHERE u.email=c.email) LIMIT 1`,[sha(token)]);
 if(!convites.length)return res.status(410).json({erro:'Convite inválido, expirado ou já utilizado. Solicite um novo convite ao escritório.'});
 res.json({expiraEm:convites[0].expira_em});
}));

// O cliente ativa seu acesso por um convite de uso único com expiração, recebido do escritório.
// Em desenvolvimento o link fica disponível ao ADMIN; em produção é enviado ao destinatário.
router.post('/ativar',limite,asyncRoute(async(req,res)=>{
 const dados=z.object({token:z.string().regex(/^[a-f0-9]{64}$/),nome:z.string().trim().min(2).max(160),senha:senhaSegura}).strict().parse(req.body);
 const hash=await bcrypt.hash(dados.senha,12);
 const conn=await pool.getConnection();
 try{
  await conn.beginTransaction();
  // Resolve without a lock, then lock client before invite (same lock order as
  // invite creation) and recheck token state to avoid stale/revoked activations.
  const [candidatos]=await conn.execute<any[]>('SELECT escritorio_id,cliente_id FROM convites_clientes WHERE token_hash=? LIMIT 1',[sha(dados.token)]);
  if(!candidatos.length){await conn.rollback();return res.status(410).json({erro:'Convite inválido, expirado ou já utilizado'});}
  const candidato=candidatos[0];
  const [clientesAtivos]=await conn.execute<any[]>('SELECT id FROM clientes WHERE escritorio_id=? AND id=? AND ativo=1 FOR UPDATE',[candidato.escritorio_id,candidato.cliente_id]);
  if(!clientesAtivos.length){await conn.rollback();return res.status(410).json({erro:'Convite inválido, expirado ou já utilizado'});}
  const [convites]=await conn.execute<any[]>('SELECT id,escritorio_id,cliente_id,email FROM convites_clientes WHERE token_hash=? AND escritorio_id=? AND cliente_id=? AND utilizado_em IS NULL AND revogado_em IS NULL AND expira_em>NOW() LIMIT 1 FOR UPDATE',[sha(dados.token),candidato.escritorio_id,candidato.cliente_id]);
  if(!convites.length){await conn.rollback();return res.status(410).json({erro:'Convite inválido, expirado ou já utilizado'});}
  const c=convites[0];
  const [contasCliente]=await conn.execute<any[]>("SELECT id FROM usuarios WHERE escritorio_id=? AND cliente_id=? AND papel='CLIENTE' AND ativo=1 LIMIT 1 FOR UPDATE",[c.escritorio_id,c.cliente_id]);
  if(contasCliente.length){await conn.execute('UPDATE convites_clientes SET revogado_em=NOW() WHERE id=?',[c.id]);await conn.commit();return res.status(409).json({erro:'Este cliente já possui acesso ao portal. Solicite ao escritório a gestão da conta existente'});}
  const [users]=await conn.execute<any[]>('SELECT id FROM usuarios WHERE email=? LIMIT 1',[c.email]);
  if(users.length){await conn.execute('UPDATE convites_clientes SET revogado_em=NOW() WHERE id=?',[c.id]);await conn.commit();return res.status(409).json({erro:'E-mail já cadastrado. Peça suporte ao escritório'});}
  const [result]=await conn.execute<any>("INSERT INTO usuarios(escritorio_id,cliente_id,nome,email,senha_hash,papel,ativo,email_verificado_em) VALUES(?,?,?,?,?,'CLIENTE',1,NOW())",[c.escritorio_id,c.cliente_id,dados.nome,c.email,hash]);
  await conn.execute('UPDATE convites_clientes SET utilizado_em=NOW() WHERE id=?',[c.id]);
  await conn.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[c.escritorio_id,result.insertId,'ATIVAR_PORTAL','clientes',c.cliente_id,JSON.stringify({origem:'convite'})]);
  await conn.commit();
  const usuario={id:result.insertId,escritorioId:c.escritorio_id,nome:dados.nome,email:c.email,papel:'CLIENTE' as const};
  registrarSessao(res,sign(usuario,0));res.status(201).json({usuario});
 }catch(err){await conn.rollback();throw err;}finally{conn.release();}
}));

const admin=Router();admin.use(autenticar,permitir('ADMIN'));
admin.get('/convites',asyncRoute(async(req,res)=>{
 const result=await rows(`SELECT c.id,c.cliente_id,c.email,c.expira_em,c.utilizado_em,c.revogado_em,c.criado_em,cl.nome cliente_nome,
  CASE WHEN c.utilizado_em IS NOT NULL THEN 'ACEITO' WHEN c.revogado_em IS NOT NULL THEN 'REVOGADO'
   WHEN c.expira_em<=NOW() THEN 'EXPIRADO' ELSE 'PENDENTE' END AS status
  FROM convites_clientes c JOIN clientes cl ON cl.escritorio_id=c.escritorio_id AND cl.id=c.cliente_id
  WHERE c.escritorio_id=? ORDER BY c.id DESC LIMIT 100`,[office(req)]);
 res.json(result);
}));
// Todos os caminhos de emissão travam cliente antes de convite/conta, na
// mesma ordem da ativação e do cancelamento, para serializar as decisões.
async function emitirConvite(conn:PoolConnection,s:{id:number;escritorioId:number},clienteId:number,email:string,origem?:number){
 const [clientes]=await conn.execute<any[]>(`SELECT c.id,c.nome,e.nome escritorio_nome FROM clientes c
  JOIN escritorios e ON e.id=c.escritorio_id WHERE c.id=? AND c.escritorio_id=? AND c.ativo=1 FOR UPDATE`,[clienteId,s.escritorioId]);
 if(!clientes.length)throw new RegraNegocioError('Cliente não encontrado ou inativo',404);
 if(origem!==undefined){
  const [atual]=await conn.execute<any[]>('SELECT id FROM convites_clientes WHERE id=? AND escritorio_id=? AND cliente_id=? AND utilizado_em IS NULL AND revogado_em IS NULL FOR UPDATE',[origem,s.escritorioId,clienteId]);
  if(!atual.length)throw new RegraNegocioError('Este convite já foi aceito ou cancelado. Confira o acesso do cliente.',409);
 }
 const [contasCliente]=await conn.execute<any[]>("SELECT id FROM usuarios WHERE escritorio_id=? AND cliente_id=? AND papel='CLIENTE' AND ativo=1 LIMIT 1 FOR UPDATE",[s.escritorioId,clienteId]);
 if(contasCliente.length)throw new RegraNegocioError('Este cliente já possui acesso ao portal',409);
 const [usuarios]=await conn.execute<any[]>('SELECT id FROM usuarios WHERE email=? LIMIT 1',[email]);
 if(usuarios.length)throw new RegraNegocioError('Este e-mail já tem uma conta. Contate o responsável',409);
 const token=randomBytes(32).toString('hex');
 await conn.execute('UPDATE convites_clientes SET revogado_em=NOW() WHERE escritorio_id=? AND cliente_id=? AND utilizado_em IS NULL AND revogado_em IS NULL',[s.escritorioId,clienteId]);
 const [ret]=await conn.execute<any>('INSERT INTO convites_clientes(escritorio_id,cliente_id,email,token_hash,expira_em,criado_por) VALUES(?,?,?,?,DATE_ADD(NOW(),INTERVAL 48 HOUR),?)',[s.escritorioId,clienteId,email,sha(token),s.id]);
 let link:string|undefined;
 try{link=await enviarConviteCliente(email,token,clientes[0].nome,clientes[0].escritorio_nome);}
 catch(erro){throw new RegraNegocioError(diagnosticarErroEmail(erro).mensagem,502);}
 await conn.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[s.escritorioId,s.id,origem===undefined?'CONVIDAR_CLIENTE':'REENVIAR_CONVITE_CLIENTE','convites_clientes',ret.insertId,JSON.stringify({clienteId,email})]);
 return {id:ret.insertId as number,mensagem:link?'Convite criado. Copie o link e entregue somente ao destinatário.':'Convite enviado ao serviço de e-mail. Peça ao destinatário para verificar a caixa de entrada e o spam.',...(link?{url:link}:{}),...campoAvisoEndereco()};
}
admin.post('/convites',asyncRoute(async(req,res)=>{
 const dados=z.object({clienteId:z.number().int().positive(),email:z.string().trim().toLowerCase().email().max(191)}).strict().parse(req.body);
 const conn=await pool.getConnection();
 try{await conn.beginTransaction();
  const resposta=await emitirConvite(conn,sessao(req),dados.clienteId,dados.email);
  await conn.commit();res.status(201).json(resposta);
 }catch(err){await conn.rollback();throw err;}finally{conn.release();}
}));
admin.post('/convites/:id/reenviar',asyncRoute(async(req,res)=>{
 const id=numeroId(req),s=sessao(req),conn=await pool.getConnection();
 try{await conn.beginTransaction();
  const [anterior]=await conn.execute<any[]>('SELECT cliente_id,email FROM convites_clientes WHERE id=? AND escritorio_id=? LIMIT 1',[id,s.escritorioId]);
  if(!anterior.length){await conn.rollback();return res.status(404).json({erro:'Convite não encontrado'});}
  const resposta=await emitirConvite(conn,s,anterior[0].cliente_id,anterior[0].email,id);
  await conn.commit();res.json(resposta);
 }catch(err){await conn.rollback();throw err;}finally{conn.release();}
}));
admin.delete('/convites/:id',asyncRoute(async(req,res)=>{
 const id=numeroId(req),s=sessao(req),conn=await pool.getConnection();
 try{await conn.beginTransaction();
  const [origem]=await conn.execute<any[]>('SELECT cliente_id FROM convites_clientes WHERE id=? AND escritorio_id=? LIMIT 1',[id,s.escritorioId]);
  if(!origem.length){await conn.rollback();return res.status(404).json({erro:'Convite não encontrado'});}
  await conn.execute('SELECT id FROM clientes WHERE id=? AND escritorio_id=? FOR UPDATE',[origem[0].cliente_id,s.escritorioId]);
  const [atual]=await conn.execute<any[]>('SELECT id FROM convites_clientes WHERE id=? AND escritorio_id=? AND utilizado_em IS NULL AND revogado_em IS NULL FOR UPDATE',[id,s.escritorioId]);
  if(!atual.length){await conn.rollback();return res.status(409).json({erro:'Este convite já foi aceito ou cancelado. Confira o acesso do cliente.'});}
  await conn.execute('UPDATE convites_clientes SET revogado_em=NOW() WHERE id=? AND escritorio_id=?',[id,s.escritorioId]);
  await conn.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[s.escritorioId,s.id,'CANCELAR_CONVITE_CLIENTE','convites_clientes',id,'{}']);
  await conn.commit();res.json({mensagem:'Convite cancelado. O link não permite mais ativar o portal.'});
 }catch(err){await conn.rollback();throw err;}finally{conn.release();}
}));
router.use('/admin',admin);

const cliente=Router();cliente.use(autenticar,permitir('CLIENTE'));
async function clienteId(usuarioId:number,tenantId:number){
 const u=await rows(`SELECT u.cliente_id FROM usuarios u JOIN clientes c ON c.escritorio_id=u.escritorio_id AND c.id=u.cliente_id
  WHERE u.id=? AND u.escritorio_id=? AND u.papel='CLIENTE' AND u.ativo=1 AND c.ativo=1`,[usuarioId,tenantId]);
 return u[0]?.cliente_id as number|undefined;
}
cliente.get('/resumo',asyncRoute(async(req,res)=>{
 const s=sessao(req),cid=await clienteId(s.id,s.escritorioId);
 if(!cid)return res.status(403).json({erro:'Conta não vinculada a um cliente'});
 const [d,pro,ag,fin,doc]=await Promise.all([
  rows('SELECT nome,email FROM clientes WHERE escritorio_id=? AND id=?',[s.escritorioId,cid]),
  rows('SELECT id,numero,titulo,area,tribunal,situacao FROM processos WHERE escritorio_id=? AND cliente_id=? AND sigilo=0 ORDER BY id DESC LIMIT 80',[s.escritorioId,cid]),
  rows('SELECT a.id,a.titulo,a.tipo,a.inicio,a.local,p.id processo_id,p.numero processo_numero FROM agenda a JOIN processos p ON p.escritorio_id=a.escritorio_id AND p.id=a.processo_id WHERE a.escritorio_id=? AND p.cliente_id=? AND p.sigilo=0 AND a.inicio>=NOW() AND a.compartilhar_cliente=1 ORDER BY a.inicio LIMIT 20',[s.escritorioId,cid]),
  rows("SELECT id,descricao,valor,vencimento,status FROM lancamentos WHERE escritorio_id=? AND cliente_id=? AND tipo='RECEITA' AND compartilhar_cliente=1 ORDER BY vencimento DESC LIMIT 50",[s.escritorioId,cid]),
  rows('SELECT d.id,d.nome_original,d.mime,d.tamanho_bytes,d.criado_em,p.id processo_id,p.numero processo_numero FROM documentos d JOIN processos p ON p.escritorio_id=d.escritorio_id AND p.id=d.processo_id WHERE d.escritorio_id=? AND p.cliente_id=? AND p.sigilo=0 AND d.compartilhar_cliente=1 ORDER BY d.id DESC LIMIT 50',[s.escritorioId,cid])
 ]);
 res.json({cliente:{nome:d[0]?.nome||s.nome,email:s.email},processos:pro,agenda:ag,cobrancas:fin,documentos:doc});
}));

// Detalhes permitidos de um processo: consulta restrita ao cliente vinculado e ao escritório.
// A descrição/observações internas do processo não são publicadas no portal.
cliente.get('/processos/:id',asyncRoute(async(req,res)=>{
 const s=sessao(req),cid=await clienteId(s.id,s.escritorioId);
 if(!cid)return res.status(403).json({erro:'Conta não vinculada a um cliente'});
 const pid=numeroId(req);
 const processos=await rows(`SELECT p.id,p.numero,p.titulo,p.area,p.tribunal,p.situacao,p.criado_em,
   u.nome responsavel_nome FROM processos p
   LEFT JOIN usuarios u ON u.escritorio_id=p.escritorio_id AND u.id=p.responsavel_id
   WHERE p.id=? AND p.escritorio_id=? AND p.cliente_id=? AND p.sigilo=0 LIMIT 1`,[pid,s.escritorioId,cid]);
 // Responder 404 mesmo quando o processo pertencer a outro cliente/escritório.
 if(!processos.length)return res.status(404).json({erro:'Processo não disponível para esta conta'});
 const [agenda,documentos]=await Promise.all([
  rows(`SELECT a.id,a.titulo,a.tipo,a.inicio,a.fim,a.local
    FROM agenda a WHERE a.escritorio_id=? AND a.processo_id=?
    AND a.compartilhar_cliente=1 AND a.inicio>=NOW()
    ORDER BY a.inicio ASC LIMIT 100`,[s.escritorioId,pid]),
  rows(`SELECT d.id,d.nome_original,d.mime,d.tamanho_bytes,d.criado_em
    FROM documentos d WHERE d.escritorio_id=? AND d.processo_id=?
    AND d.compartilhar_cliente=1 ORDER BY d.id DESC LIMIT 100`,[s.escritorioId,pid])
 ]);
 res.json({processo:processos[0],agenda,documentos});
}));

// Listagens completas da área do cliente (somente registros compartilhados).
const FiltroCobrancas=z.object({
 situacao:z.enum(['PENDENTE','PAGO','VENCIDO']).optional(),
 antes:z.string().regex(/^[1-9]\d*$/,'Cursor inválido').transform(Number).refine(Number.isSafeInteger,'Cursor inválido').optional()
}).strict();
cliente.get('/cobrancas',asyncRoute(async(req,res)=>{
 const filtro=FiltroCobrancas.parse(req.query);
 const s=sessao(req),cid=await clienteId(s.id,s.escritorioId);
 if(!cid)return res.status(403).json({erro:'Conta não vinculada a um cliente'});
 const params:unknown[]=[s.escritorioId,cid];
 let where="escritorio_id=? AND cliente_id=? AND tipo='RECEITA' AND compartilhar_cliente=1";
 if(filtro.situacao==='VENCIDO')where+=" AND status='PENDENTE' AND vencimento<CURDATE()";
 else if(filtro.situacao){where+=' AND status=?';params.push(filtro.situacao);}
 if(filtro.antes){where+=' AND id<?';params.push(filtro.antes);}
 // Nenhum identificador de cliente/escritório é aceito da URL. O vínculo
 // ativo é conferido novamente em cada página, inclusive após revogação.
 const cobrancas=await rows(`SELECT id,descricao,valor,vencimento,status FROM lancamentos WHERE ${where} ORDER BY id DESC LIMIT 50`,params);
 res.json(cobrancas);
}));
cliente.get('/compromissos',asyncRoute(async(req,res)=>{
 const s=sessao(req),cid=await clienteId(s.id,s.escritorioId);
 if(!cid)return res.status(403).json({erro:'Conta não vinculada a um cliente'});
 const agenda=await rows(`SELECT a.id,a.titulo,a.tipo,a.inicio,a.fim,a.local,
   p.id processo_id,p.numero processo_numero,p.titulo processo_titulo
   FROM agenda a JOIN processos p ON p.escritorio_id=a.escritorio_id AND p.id=a.processo_id
   WHERE a.escritorio_id=? AND p.cliente_id=? AND p.sigilo=0 AND a.inicio>=NOW()
   AND a.compartilhar_cliente=1 ORDER BY a.inicio ASC LIMIT 100`,[s.escritorioId,cid]);
 res.json(agenda);
}));
cliente.get('/documentos',asyncRoute(async(req,res)=>{
 const s=sessao(req),cid=await clienteId(s.id,s.escritorioId);
 if(!cid)return res.status(403).json({erro:'Conta não vinculada a um cliente'});
 const documentos=await rows(`SELECT d.id,d.nome_original,d.mime,d.tamanho_bytes,d.criado_em,
   p.id processo_id,p.numero processo_numero,p.titulo processo_titulo
   FROM documentos d JOIN processos p ON p.escritorio_id=d.escritorio_id AND p.id=d.processo_id
   WHERE d.escritorio_id=? AND p.cliente_id=? AND p.sigilo=0 AND d.compartilhar_cliente=1
   ORDER BY d.id DESC LIMIT 100`,[s.escritorioId,cid]);
 res.json(documentos);
}));

cliente.get('/documentos/:id/baixar',asyncRoute(async(req,res)=>{
 const s=sessao(req),cid=await clienteId(s.id,s.escritorioId);if(!cid)return res.status(403).json({erro:'Cliente não vinculado'});
 const d=await rows('SELECT d.nome_original,d.mime,d.arquivo_chave FROM documentos d JOIN processos p ON p.escritorio_id=d.escritorio_id AND p.id=d.processo_id WHERE d.id=? AND d.escritorio_id=? AND p.cliente_id=? AND p.sigilo=0 AND d.compartilhar_cliente=1 LIMIT 1',[numeroId(req),s.escritorioId,cid]);
 if(!d.length)return res.status(404).json({erro:'Arquivo não disponível para este cliente'});
 await auditar(req,'BAIXAR_PORTAL','documentos',numeroId(req));
 await enviarArquivo(res,String(s.escritorioId),d[0].arquivo_chave,d[0].nome_original,d[0].mime);
}));
router.use(cliente);
export default router;
