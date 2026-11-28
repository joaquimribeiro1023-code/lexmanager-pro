import {Router} from 'express';
import bcrypt from 'bcryptjs';
import {z} from '../config/validacao.js';
import {rows,pool} from '../config/database.js';
import {autenticar,permitir,sessao} from '../middleware/security.js';
import {asyncRoute,txt,office,numeroId,termo,escapeLike,RegraNegocioError} from '../utils/common.js';
import {criarToken,hashToken,enviarConviteEquipe} from '../services/email.js';
import {randomBytes} from 'node:crypto';
import type {PoolConnection} from 'mysql2/promise';
import {limiteFuncionariosAtivo,campoAvisoEndereco} from '../config/ambiente.js';
import {diagnosticarErroEmail} from '../services/erroEmail.js';
import {mfaEmailDisponivel,descartarCodigoEmail} from '../services/codigoEmailMfa.js';
const router=Router();router.use(autenticar,permitir('ADMIN','ADVOGADO','ESTAGIARIO','FINANCEIRO','SECRETARIA'));
// O convite é um token de definição de senha (mesma tabela da recuperação), válido por 48 horas.
// Só o convite mais recente vale. Ao usá-lo, o e-mail passa a contar como confirmado (o link chegou à caixa de entrada).
async function registrarConvite(c:PoolConnection,usuarioId:number,token:string){
 await c.execute('UPDATE recuperacoes_senha SET usado_em=NOW() WHERE usuario_id=? AND usado_em IS NULL',[usuarioId]);
 await c.execute('INSERT INTO recuperacoes_senha(usuario_id,token_hash,expira_em) VALUES(?,?,DATE_ADD(NOW(),INTERVAL 48 HOUR))',[usuarioId,hashToken(token)]);
}
// Convite pendente = colaborador criado pelo administrador que ainda não definiu a senha (pedidos de acesso têm fluxo próprio).
const CONVITE_PENDENTE="(ativo=1 AND papel<>'CLIENTE' AND email_verificado_em IS NULL AND NOT EXISTS(SELECT 1 FROM solicitacoes_acesso x WHERE x.usuario_id=usuarios.id))";
const EXPIRACAO_CONVITE='(SELECT r.expira_em FROM recuperacoes_senha r WHERE r.usuario_id=usuarios.id AND r.usado_em IS NULL ORDER BY r.id DESC LIMIT 1)';
const STATUS_CONVITE=`CASE
 WHEN EXISTS(SELECT 1 FROM solicitacoes_acesso x WHERE x.usuario_id=usuarios.id AND x.status='PENDENTE') THEN 'APROVACAO_PENDENTE'
 WHEN ativo=0 THEN 'INATIVO'
 WHEN email_verificado_em IS NOT NULL THEN 'ACEITO'
 WHEN EXISTS(SELECT 1 FROM solicitacoes_acesso x WHERE x.usuario_id=usuarios.id) THEN 'CONFIRMACAO_PENDENTE'
 WHEN ${EXPIRACAO_CONVITE}>NOW() THEN 'PENDENTE'
 ELSE 'EXPIRADO' END`;
async function entregarConvite(email:string,token:string,nome:string,escritorio:string){
 try{return await enviarConviteEquipe(email,token,nome,escritorio);}
 catch(erro){const d=diagnosticarErroEmail(erro);throw new RegraNegocioError(d.mensagem,502);}
}
router.get('/',asyncRoute(async(req,res)=>{
 const busca=termo(req),adm=sessao(req).papel==='ADMIN',cursor=Number.parseInt(String(req.query.antes||'0'),10)||0;
 const incluirClientes=adm&&req.query.incluirClientes==='1';
 const params:unknown[]=[office(req),`${escapeLike(busca)}%`,`${escapeLike(busca)}%`];
 if(cursor>0)params.push(cursor);
 const result=await rows(`SELECT id,nome,${adm?`email,cliente_id,${CONVITE_PENDENTE} AS convite_pendente,${STATUS_CONVITE} AS convite_status,${EXPIRACAO_CONVITE} AS convite_expira_em,`:''}papel,ativo,criado_em FROM usuarios WHERE escritorio_id=? ${incluirClientes?'':adm?'AND papel<>\'CLIENTE\'':'AND papel<>\'CLIENTE\' AND ativo=1'} AND (nome LIKE ? OR email LIKE ?) ${cursor>0?'AND id<?':''} ORDER BY id DESC LIMIT ?`,[...params,50]);
 res.json(result);
}));
router.post('/',permitir('ADMIN'),asyncRoute(async(req,res)=>{
 // Convite: o administrador não define nem conhece a senha. A conta nasce com uma senha aleatória
 // que ninguém sabe; o colaborador cria a dele pelo link recebido por e-mail.
 const d=z.object({nome:txt(),email:z.string().trim().toLowerCase().email().max(191),papel:z.enum(['ADMIN','ADVOGADO','ESTAGIARIO','FINANCEIRO','SECRETARIA'])}).strict().parse(req.body);
 const inutilizavel=await bcrypt.hash(randomBytes(32).toString('hex'),12),token=criarToken(),c=await pool.getConnection();
 try{await c.beginTransaction();
  await c.execute('SELECT id FROM escritorios WHERE id=? FOR UPDATE',[office(req)]);
  const [plan]=await c.execute<any[]>('SELECT p.max_usuarios FROM assinaturas a JOIN planos p ON p.id=a.plano_id WHERE a.escritorio_id=? ORDER BY a.id DESC LIMIT 1',[office(req)]);
  const [contagem]=await c.execute<any[]>("SELECT COUNT(*) total FROM usuarios WHERE escritorio_id=? AND ativo=1 AND papel<>'CLIENTE'",[office(req)]);
  if(!plan.length||(limiteFuncionariosAtivo()&&Number(contagem[0].total)>=Number(plan[0].max_usuarios))){await c.rollback();return res.status(409).json({erro:'Limite de usuários do plano atingido'});}
  const [existe]=await c.execute<any[]>('SELECT id FROM usuarios WHERE email=? LIMIT 1',[d.email]);
  if(existe.length){await c.rollback();return res.status(409).json({erro:'Este e-mail já possui cadastro'});}
  const [r]=await c.execute<any>('INSERT INTO usuarios(escritorio_id,nome,email,senha_hash,papel) VALUES(?,?,?,?,?)',[office(req),d.nome,d.email,inutilizavel,d.papel]);
  await registrarConvite(c,r.insertId,token);
  await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[office(req),sessao(req).id,'CRIAR_USUARIO','usuarios',r.insertId,JSON.stringify({papel:d.papel,convite:true})]);
  const [esc]=await c.execute<any[]>('SELECT nome FROM escritorios WHERE id=?',[office(req)]);
  const linkDev=await entregarConvite(d.email,token,d.nome,esc[0]?.nome||'seu escritório');
  await c.commit();res.status(201).json({id:r.insertId,mensagem:linkDev?'Convite criado. Copie o link e envie somente ao colaborador.':'Convite enviado ao serviço de e-mail. O colaborador deve verificar a caixa de entrada e o spam para criar a própria senha.',...(linkDev?{linkDev}:{}),...campoAvisoEndereco()});
 }catch(e){await c.rollback();throw e;}finally{c.release();}
}));
// Novo link para quem não usou o convite a tempo (vale 48 horas); o anterior deixa de funcionar.
router.post('/:id/reenviar-convite',permitir('ADMIN'),asyncRoute(async(req,res)=>{
 const alvo=numeroId(req),s=sessao(req),token=criarToken(),c=await pool.getConnection();
 try{await c.beginTransaction();
  const [r]=await c.execute<any[]>(`SELECT id,nome,email FROM usuarios WHERE id=? AND escritorio_id=? AND ${CONVITE_PENDENTE} FOR UPDATE`,[alvo,s.escritorioId]);
  if(!r.length){await c.rollback();return res.status(404).json({erro:'Não há convite pendente para este colaborador'});}
  await registrarConvite(c,alvo,token);
  await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[s.escritorioId,s.id,'REENVIAR_CONVITE','usuarios',alvo,'{}']);
  const [esc]=await c.execute<any[]>('SELECT nome FROM escritorios WHERE id=?',[s.escritorioId]);
  const linkDev=await entregarConvite(r[0].email,token,r[0].nome,esc[0]?.nome||'seu escritório');
  await c.commit();res.json({mensagem:linkDev?'Novo convite gerado. Copie o link e envie somente ao colaborador.':'Novo convite enviado ao serviço de e-mail. Peça ao colaborador para verificar a caixa de entrada e o spam.',...(linkDev?{linkDev}:{}),...campoAvisoEndereco()});
 }catch(e){await c.rollback();throw e;}finally{c.release();}
}));
// Cancelar um convite nunca remove o histórico da conta. A ativação e os links
// de senha pendentes deixam de funcionar, e sessões antigas são revogadas.
router.delete('/:id/convite',permitir('ADMIN'),asyncRoute(async(req,res)=>{
 const alvo=numeroId(req),s=sessao(req),c=await pool.getConnection();
 try{await c.beginTransaction();
  const [r]=await c.execute<any[]>(`SELECT id FROM usuarios WHERE id=? AND escritorio_id=? AND ${CONVITE_PENDENTE} FOR UPDATE`,[alvo,s.escritorioId]);
  if(!r.length){await c.rollback();return res.status(404).json({erro:'Não há convite pendente para este colaborador'});}
  await c.execute('UPDATE usuarios SET ativo=0,sessao_versao=sessao_versao+1 WHERE id=? AND escritorio_id=?',[alvo,s.escritorioId]);
  await c.execute('UPDATE recuperacoes_senha SET usado_em=NOW() WHERE usuario_id=? AND usado_em IS NULL',[alvo]);
  await c.execute('UPDATE verificacoes_email SET usado_em=NOW() WHERE usuario_id=? AND usado_em IS NULL',[alvo]);
  await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[s.escritorioId,s.id,'CANCELAR_CONVITE','usuarios',alvo,'{}']);
  await c.commit();res.json({mensagem:'Convite cancelado. A conta foi desativada e o link não permite mais criar a senha.'});
 }catch(err){await c.rollback();throw err;}finally{c.release();}
}));
router.patch('/:id',permitir('ADMIN'),asyncRoute(async(req,res)=>{
 const {papel,ativo,clienteId}=z.object({papel:z.enum(['ADMIN','ADVOGADO','ESTAGIARIO','FINANCEIRO','SECRETARIA','CLIENTE']),ativo:z.boolean(),clienteId:z.number().int().positive().nullable().optional()}).strict().parse(req.body);
 const alvoId=numeroId(req),e=office(req),c=await pool.getConnection();
 if(alvoId===sessao(req).id&&(!ativo||papel!=='ADMIN'))return res.status(400).json({erro:'Não é possível retirar seu próprio acesso administrativo'});
 try{await c.beginTransaction();
  await c.execute('SELECT id FROM escritorios WHERE id=? FOR UPDATE',[e]);
  let cid:number|null=papel==='CLIENTE'?clienteId??null:null;
  if(papel==='CLIENTE'){
   if(!cid){
    // Resolve o vínculo antes de travar o usuário. Convites e a desativação
    // do cliente também travam cliente antes de conta, evitando a ordem inversa.
    const [origem]=await c.execute<any[]>('SELECT ativo,papel,cliente_id FROM usuarios WHERE id=? AND escritorio_id=?',[alvoId,e]);
    if(!origem.length){await c.rollback();return res.status(404).json({erro:'Usuário não encontrado'});}
    cid=origem[0].cliente_id??null;
   }
   if(!cid){await c.rollback();return res.status(400).json({erro:'Associe este perfil ao cadastro de cliente'});}
   const [cl]=await c.execute<any[]>('SELECT id FROM clientes WHERE id=? AND escritorio_id=? AND ativo=1 FOR UPDATE',[cid,e]);
   if(!cl.length){await c.rollback();return res.status(400).json({erro:'Cliente inválido ou inativo'});}
  }
  const [usuarios]=await c.execute<any[]>('SELECT ativo,papel,cliente_id FROM usuarios WHERE id=? AND escritorio_id=? FOR UPDATE',[alvoId,e]);
  if(!usuarios.length){await c.rollback();return res.status(404).json({erro:'Usuário não encontrado'});}
  const anterior=usuarios[0];
  const [pending]=await c.execute<any[]>("SELECT id FROM solicitacoes_acesso WHERE escritorio_id=? AND usuario_id=? AND status='PENDENTE'",[e,alvoId]);
  if(pending.length){await c.rollback();return res.status(409).json({erro:'Analise esta conta em Solicitações de acesso antes de alterar seu perfil'});}
  if(anterior.papel==='ADMIN'&&(papel!=='ADMIN'||!ativo)&&anterior.ativo){
   const [admins]=await c.execute<any[]>("SELECT id FROM usuarios WHERE escritorio_id=? AND papel='ADMIN' AND ativo=1 FOR UPDATE",[e]);
   if(admins.length<=1){await c.rollback();return res.status(409).json({erro:'O escritório precisa manter pelo menos um administrador ativo'});}
  }
  if(papel==='CLIENTE'&&ativo){
   // A leitura atual vê uma ativação que terminou enquanto o lock do cliente
   // estava sendo aguardado, mesmo se a transação já tinha um snapshot anterior.
   const [other]=await c.execute<any[]>('SELECT id FROM usuarios WHERE escritorio_id=? AND cliente_id=? AND id<>? AND ativo=1 FOR UPDATE',[e,cid,alvoId]);
   if(other.length){await c.rollback();return res.status(409).json({erro:'Este cadastro de cliente já tem usuário ativo'});}
  }
  if(ativo&&papel!=='CLIENTE'&&(!anterior.ativo||anterior.papel==='CLIENTE')){
   const [plan]=await c.execute<any[]>('SELECT p.max_usuarios FROM assinaturas a JOIN planos p ON p.id=a.plano_id WHERE a.escritorio_id=? ORDER BY a.id DESC LIMIT 1',[e]);
   const [contagem]=await c.execute<any[]>("SELECT COUNT(*) total FROM usuarios WHERE escritorio_id=? AND ativo=1 AND papel<>'CLIENTE'",[e]);
   if(!plan.length||(limiteFuncionariosAtivo()&&Number(contagem[0].total)>=Number(plan[0].max_usuarios))){await c.rollback();return res.status(409).json({erro:'Limite do plano atingido'});}
  }
  // A verificação de e-mail não pode ser contornada pela mudança de perfil.
  await c.execute('UPDATE usuarios SET papel=?,cliente_id=?,ativo=?,sessao_versao=sessao_versao+1 WHERE id=? AND escritorio_id=?',[papel,cid,ativo?1:0,alvoId,e]);
  await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[e,sessao(req).id,'ALTERAR_PERMISSAO','usuarios',alvoId,JSON.stringify({papel,ativo,clienteId:cid})]);
  await c.commit();res.json({mensagem:'Permissão atualizada. Sessões anteriores foram revogadas.'});
 }catch(err){await c.rollback();throw err;}finally{c.release();}
}));
// Recuperação de MFA perdido: outro administrador do MESMO escritório remove o segundo fator.
// Não é permitido redefinir o próprio MFA (evita que um administrador comprometido se desbloqueie sozinho).
router.post('/:id/resetar-mfa',permitir('ADMIN'),asyncRoute(async(req,res)=>{
 const alvo=numeroId(req),s=sessao(req);
 if(alvo===s.id)return res.status(400).json({erro:'Peça a outro administrador para redefinir o seu MFA'});
 // Reautenticação: uma sessão de administrador aberta (ou roubada) não basta para
 // remover o segundo fator de outra conta; exige a senha atual de quem executa.
 const {senha}=z.object({senha:z.string().min(1).max(200)}).strict().parse(req.body);
 const c=await pool.getConnection();
 try{
  await c.beginTransaction();
  const [eu]=await c.execute<any[]>('SELECT senha_hash FROM usuarios WHERE id=? AND escritorio_id=? LIMIT 1',[s.id,s.escritorioId]);
  if(!eu.length||!eu[0].senha_hash||!(await bcrypt.compare(senha,eu[0].senha_hash))){await c.rollback();return res.status(403).json({erro:'Senha incorreta. Confirme a sua senha para redefinir o MFA.'});}
  const [r]=await c.execute<any[]>('SELECT id FROM usuarios WHERE id=? AND escritorio_id=? FOR UPDATE',[alvo,s.escritorioId]);
  if(!r.length){await c.rollback();return res.status(404).json({erro:'Usuário não encontrado'});}
  // Também revoga sessões ativas do usuário afetado.
  // Também desliga a verificação por e-mail: é o caminho de recuperação quando o e-mail deixou de chegar.
  await c.execute(`UPDATE usuarios SET mfa_segredo=NULL,mfa_pendente=NULL,mfa_ultimo_contador=NULL,${(await mfaEmailDisponivel())?'mfa_email=0,':''}falhas_login=0,bloqueado_ate=NULL,sessao_versao=sessao_versao+1 WHERE id=? AND escritorio_id=?`,[alvo,s.escritorioId]);
  await c.execute('DELETE FROM mfa_codigos_recuperacao WHERE usuario_id=?',[alvo]);
  descartarCodigoEmail(alvo);
  await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[s.escritorioId,s.id,'RESETAR_MFA','usuarios',alvo,'{}']);
  await c.commit();
  res.json({mensagem:'MFA removido. O usuário precisa entrar novamente e configurar um novo código.'});
 }catch(err){await c.rollback();throw err;}finally{c.release();}
}));
export default router;
