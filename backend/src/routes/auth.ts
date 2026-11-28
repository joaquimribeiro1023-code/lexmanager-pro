import {Router} from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import {z} from '../config/validacao.js';
import {rows,pool} from '../config/database.js';
import {autenticar,sign,sessao,registrarSessao,limparSessao,credenciaisSessao} from '../middleware/security.js';
import {asyncRoute,senhaSegura} from '../utils/common.js';
import {criarToken,hashToken,enviarRecuperacaoSenha,emailConfigurado,linkDevPermitido,enviarCodigoConfirmacao} from '../services/email.js';
import {segredoNovo,cifrar,contadorMfa,gerarCodigosRecuperacao,normalizarCodigoRecuperacao} from '../services/mfa.js';
import {consumirCodigoRecuperacao,substituirCodigosRecuperacao} from '../services/recuperacaoMfa.js';
import type {PoolConnection} from 'mysql2/promise';
import {randomBytes} from 'node:crypto';
import {diagnosticarErroEmail} from '../services/erroEmail.js';
import {origemAutenticacao,origemLoginLimitada,registrarFalhaLogin,reservarTokenEmail,invalidarTokenNaoEnviado} from '../services/limitesAutenticacao.js';
import {solicitarConfirmacaoPendente,novoCodigoConfirmacao,hashCodigoConfirmacao,VALIDADE_CODIGO_MINUTOS,LIMITE_ERROS_CODIGO} from '../services/confirmacaoEmail.js';
import cadastroCliente from './cadastroCliente.js';
import {conferirCodigoEmail,enviarCodigoEmail,esperaNovoCodigoEmail,mascararEmail,mfaEmailDisponivel,ultimoErroEnvioCodigo} from '../services/codigoEmailMfa.js';
const MENSAGEM_CODIGO_BLOQUEADO='Muitos códigos incorretos. Por segurança, a verificação por código fica suspensa por até 15 minutos. Se não foi você, troque a senha assim que entrar.';
async function nomeDoEscritorio(escritorioId:number){
 try{return String((await rows('SELECT nome FROM escritorios WHERE id=? LIMIT 1',[escritorioId]))[0]?.nome||'LexManager');}catch{return 'LexManager';}
}
const router=Router();
router.use(cadastroCliente);
// Versão dos Termos de Uso/Política de Privacidade (frontend/termos.html e privacidade.html) aceita no cadastro.
const VERSAO_TERMOS=process.env.TERMOS_VERSAO||'1.1';
const MENSAGEM_CADASTRO_CODIGO='Se o e-mail puder ser usado, enviamos um código de 6 dígitos para ele. Digite o código abaixo para liberar o acesso. Ele vale por 10 minutos; confira também a caixa de spam.';
// Link/código de teste só aparece para o próprio computador, e só quando o e-mail não está configurado.
function devConfirmacao(envio:{link?:string;codigo?:string}|undefined,enderecoRemoto:string){
 if(!envio||!linkDevPermitido(enderecoRemoto))return {};
 return {...(envio.link?{linkDev:envio.link}:{}),...(envio.codigo?{codigoDev:envio.codigo}:{})};
}
const MENSAGEM_CADASTRO_LOCAL='Ambiente local: o envio de e-mail não está configurado. Configure um provedor para receber a confirmação por e-mail.';
function permiteCadastroLocalSemEmail(enderecoRemoto:string){
 return ['development','test'].includes(process.env.NODE_ENV||'')&&['127.0.0.1','::1','::ffff:127.0.0.1'].includes(enderecoRemoto);
}
const rate=(mins:number,limit:number)=>rateLimit({windowMs:mins*60_000,limit,standardHeaders:'draft-7',legacyHeaders:false,message:{erro:'Muitas tentativas. Tente novamente mais tarde.'}});
router.post('/cadastro',rate(60,5),asyncRoute(async(req,res)=>{
 if(process.env.NODE_ENV==='production'&&(!emailConfigurado()||!process.env.APP_PUBLIC_URL))return res.status(503).json({erro:'Cadastro indisponível: envio de confirmação não configurado'});
 const d=z.object({nome:z.string().trim().min(2).max(160),nomeEscritorio:z.string().trim().min(2).max(180),email:z.string().trim().toLowerCase().email().max(191),senha:senhaSegura,aceiteTermos:z.literal(true,{error:'É necessário aceitar os Termos de Uso e a Política de Privacidade'})}).strict().parse(req.body);
 // Somente ambiente local de desenvolvimento: permitir contas de teste sem verificação de e-mail.
 // Mesmo com a variável ativa, a confirmação continua obrigatória em produção.
 // A ativação automática de contas fica restrita ao acesso LOCAL.
 // Mesmo que um ambiente de desenvolvimento seja exposto acidentalmente, nunca
 // confirmamos uma conta automaticamente a partir de uma conexão remota.
 const enderecoRemoto=req.socket.remoteAddress || '';
 const acessoLocal=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(enderecoRemoto);
 const emailAtivo=emailConfigurado();
 // Decisão provisória do dono (17/11/2026): CADASTRO_ESCRITORIO_SEM_EMAIL=true cria o escritório
 // já confirmado, sem enviar nem exigir e-mail, de qualquer aparelho da rede. Bloqueado em produção
 // (ambiente.ts), porque permite registrar um escritório com o e-mail de outra pessoa.
 const semConfirmacao=process.env.CADASTRO_ESCRITORIO_SEM_EMAIL==='true'&&process.env.NODE_ENV!=='production';
 const autoVerificarDev=semConfirmacao||(process.env.NODE_ENV==='development' &&
   process.env.DEV_AUTO_VERIFY_EMAIL==='true' && acessoLocal && !emailAtivo);
 // Um provedor configurado sempre recebe a confirmação, inclusive se a
 // exceção antiga de teste tiver permanecido ativa no ambiente local.
 if(!semConfirmacao&&!emailAtivo&&!permiteCadastroLocalSemEmail(enderecoRemoto))return res.status(503).json({erro:'Cadastro indisponível: envio de confirmação não configurado'});
 // Resposta idêntica para e-mail novo ou já cadastrado: não revelamos quem tem conta.
 const jaExiste=await rows('SELECT id FROM usuarios WHERE email=? LIMIT 1',[d.email]);
 if(jaExiste.length&&semConfirmacao)return res.status(201).json({mensagem:'Se este e-mail ainda não tiver conta, o escritório foi criado. Faça seu login.',emailVerificadoEmTeste:true});
 if(jaExiste.length){
  const envio=await solicitarConfirmacaoPendente(d.email);
  return res.status(201).json({mensagem:emailAtivo?MENSAGEM_CADASTRO_CODIGO:MENSAGEM_CADASTRO_LOCAL,confirmarPorCodigo:true,...devConfirmacao(envio,enderecoRemoto)});
 }
 const hash=await bcrypt.hash(d.senha,12);
 const codigo=autoVerificarDev?null:novoCodigoConfirmacao();
 const conn=await pool.getConnection();let escritorioId=0,enviandoEmail=false,duplicado=false;
 let envio:{link?:string;codigo?:string}|undefined;
 try{
  await conn.beginTransaction();
  const [planos]=await conn.execute<any[]>("SELECT id FROM planos WHERE nome='Individual' AND ativo=1 LIMIT 1");
  if(!planos.length)throw Error('Plano Individual indisponível');
  const [e]=await conn.execute<any>('INSERT INTO escritorios(nome,documento) VALUES (?,NULL)',[d.nomeEscritorio]);escritorioId=e.insertId;
  await conn.execute("INSERT INTO assinaturas(escritorio_id,plano_id,status,data_fim) VALUES (?,?,'TRIAL',DATE_ADD(NOW(),INTERVAL 14 DAY))",[escritorioId,planos[0].id]);
  const [u]=await conn.execute<any>(
   "INSERT INTO usuarios(escritorio_id,nome,email,senha_hash,papel,ativo,email_verificado_em) VALUES (?,?,?,?, 'ADMIN',1,IF(? = 1,NOW(),NULL))",
   [escritorioId,d.nome,d.email,hash,autoVerificarDev?1:0]
  );
  if(!autoVerificarDev&&codigo){
   // Código de 6 dígitos (10 minutos), digitado na própria tela de cadastro.
   await conn.execute(`INSERT INTO verificacoes_email(usuario_id,token_hash,expira_em) VALUES(?,?,DATE_ADD(NOW(),INTERVAL ${VALIDADE_CODIGO_MINUTOS} MINUTE))`,[u.insertId,hashCodigoConfirmacao(u.insertId,codigo)]);
   // Em modo normal, confirme o envio antes de concluir o cadastro.
   enviandoEmail=true;envio={codigo:await enviarCodigoConfirmacao(d.email,codigo,d.nomeEscritorio)};enviandoEmail=false;
  }
  await conn.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES (?,?,?,?,?,?)',[escritorioId,u.insertId,'SOLICITAR_CADASTRO','escritorios',escritorioId,JSON.stringify({emailVerificado:autoVerificarDev,modoTeste:autoVerificarDev,aceiteTermos:true,versaoTermos:VERSAO_TERMOS})]);
  await conn.commit();
 }catch(err){
  await conn.rollback();
  // Corrida entre duas inscrições com o mesmo e-mail: mesma resposta genérica.
  if((err as any)?.code==='ER_DUP_ENTRY')duplicado=true;
  else if(enviandoEmail){
   const diagnostico=diagnosticarErroEmail(err);
   console.error('[EMAIL CADASTRO-ESCRITORIO]',diagnostico.registro);
   return res.status(502).json({erro:'Não foi possível enviar a confirmação. Seu cadastro não foi concluído. Tente novamente em alguns minutos ou fale com o suporte.',codigo:diagnostico.codigo});
  }else throw err;
 }finally{conn.release();}
 // Uma corrida de inscrições usa o mesmo reenvio protegido, depois de liberar
 // a conexão da tentativa desfeita, sem alterar os dados da conta vencedora.
 if(duplicado&&!semConfirmacao)envio=await solicitarConfirmacaoPendente(d.email);
 const liberado=autoVerificarDev&&!duplicado;
 res.status(201).json({
  mensagem:semConfirmacao?'Escritório criado e liberado. Faça seu login.':liberado?'Conta de teste criada e liberada. Faça seu login.':emailAtivo?MENSAGEM_CADASTRO_CODIGO:MENSAGEM_CADASTRO_LOCAL,
  ...(liberado?{emailVerificadoEmTeste:true}:{confirmarPorCodigo:true}),
  ...devConfirmacao(envio,enderecoRemoto)
 });
}));
// Cadastro pessoal por link individual fornecido pelo escritório.
// A senha é escolhida pelo solicitante; nenhum login é concedido neste ponto.
router.post('/solicitar-acesso',rate(60,5),asyncRoute(async(req,res)=>{
 const d=z.object({token:z.string().regex(/^[a-f0-9]{64}$/),nome:z.string().trim().min(2).max(160),email:z.string().trim().toLowerCase().email().max(191),senha:senhaSegura}).strict().parse(req.body);
 const hash=await bcrypt.hash(d.senha,12);
 const c=await pool.getConnection();
 try{
  await c.beginTransaction();
  const [links]=await c.execute<any[]>(`SELECT id,escritorio_id,tipo FROM convites_cadastro
   WHERE token_hash=? AND usado_em IS NULL AND expira_em>NOW() FOR UPDATE`,[hashToken(d.token)]);
  if(!links.length){await c.rollback();return res.status(410).json({erro:'Link inválido, expirado ou utilizado'});}
  const convite=links[0];
  // Clientes não se cadastram por link genérico: recebem convite por e-mail já vinculado ao seu cadastro (POST /portal/admin/convites).
  if(convite.tipo!=='FUNCIONARIO'){await c.rollback();return res.status(410).json({erro:'Este link não vale para clientes. Peça ao escritório o convite por e-mail para o portal.'});}
  const [existe]=await c.execute<any[]>('SELECT id FROM usuarios WHERE email=? LIMIT 1',[d.email]);
  if(existe.length){await c.rollback();return res.status(409).json({erro:'Este e-mail já possui cadastro. Acesse o login ou fale com o escritório.'});}
  // O perfil real é escolhido pelo administrador na aprovação; SECRETARIA é só o valor provisório (conta inativa).
  const [u]=await c.execute<any>(`INSERT INTO usuarios(escritorio_id,nome,email,senha_hash,papel,ativo,cliente_id,email_verificado_em)
   VALUES(?,?,?,?,'SECRETARIA',0,NULL,NULL)`,[convite.escritorio_id,d.nome,d.email,hash]);
  await c.execute('INSERT INTO solicitacoes_acesso(escritorio_id,usuario_id,tipo) VALUES(?,?,?)',[convite.escritorio_id,u.insertId,convite.tipo]);
  await c.execute('UPDATE convites_cadastro SET usado_em=NOW() WHERE id=?',[convite.id]);
  await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',
   [convite.escritorio_id,u.insertId,'SOLICITAR_ACESSO','usuarios',u.insertId,JSON.stringify({tipo:convite.tipo})]);
  await c.commit();
  res.status(201).json({mensagem:'Solicitação registrada. O administrador foi notificado no painel. Aguarde a aprovação e a confirmação por e-mail para entrar.'});
 }catch(err){await c.rollback();throw err;}finally{c.release();}
}));
router.post('/verificar-email',rate(15,20),asyncRoute(async(req,res)=>{
 const {token}=z.object({token:z.string().regex(/^[a-f0-9]{64}$/)}).strict().parse(req.body);
 const c=await pool.getConnection();
 try{await c.beginTransaction();
  const [items]=await c.execute<any[]>('SELECT v.id,v.usuario_id FROM verificacoes_email v WHERE v.token_hash=? AND v.usado_em IS NULL AND v.expira_em>NOW() LIMIT 1',[hashToken(token)]);
  if(!items.length){await c.rollback();return res.status(410).json({erro:'Link inválido, já usado ou expirado'});}
  // O usuário é travado antes dos tokens, na mesma ordem dos convites e do
  // aceite de senha. Um convite direto só confirma o e-mail ao criar a senha.
  const [u]=await c.execute<any[]>(`SELECT id,ativo,email_verificado_em,
   EXISTS(SELECT 1 FROM solicitacoes_acesso s WHERE s.usuario_id=usuarios.id AND s.tipo='CLIENTE' AND s.dados_cliente IS NOT NULL AND s.status='PENDENTE') AS pendente_cliente,
   (papel<>'CLIENTE' AND EXISTS(SELECT 1 FROM recuperacoes_senha r WHERE r.usuario_id=usuarios.id)
    AND NOT EXISTS(SELECT 1 FROM solicitacoes_acesso s WHERE s.usuario_id=usuarios.id)) AS convite_equipe
   FROM usuarios WHERE id=? LIMIT 1 FOR UPDATE`,[items[0].usuario_id]);
  if(!u.length||(!u[0].ativo&&!u[0].pendente_cliente)||u[0].email_verificado_em){await c.rollback();return res.status(410).json({erro:'Link inválido, já usado ou expirado'});}
  if(u[0].convite_equipe){await c.rollback();return res.status(410).json({erro:'Este acesso precisa ser ativado pelo convite para criar sua senha. Peça um novo convite ao administrador ou solicite o reenvio nesta página.'});}
  const [valido]=await c.execute<any[]>('SELECT v.id,v.usuario_id FROM verificacoes_email v WHERE v.token_hash=? AND v.usado_em IS NULL AND v.expira_em>NOW() LIMIT 1 FOR UPDATE',[hashToken(token)]);
  if(!valido.length||valido[0].usuario_id!==items[0].usuario_id){await c.rollback();return res.status(410).json({erro:'Link inválido, já usado ou expirado'});}
  await c.execute('UPDATE usuarios SET email_verificado_em=NOW() WHERE id=?',[items[0].usuario_id]);
  await c.execute('UPDATE verificacoes_email SET usado_em=NOW() WHERE usuario_id=? AND usado_em IS NULL',[items[0].usuario_id]);
  await c.commit();res.json(u[0].pendente_cliente
   ?{mensagem:'E-mail confirmado. Seu cadastro está aguardando aprovação do escritório. Você poderá entrar após a aprovação.',aguardandoAprovacao:true}
   :{mensagem:'E-mail confirmado. Faça seu login.'});
 }catch(err){await c.rollback();throw err;}finally{c.release();}
}));
// Reenvio de confirmação: a tela verificar-email.html já chamava esta rota, que não existia no servidor.
// Resposta sempre genérica; inclui cliente aguardando aprovação, sem ativar a conta.
router.post('/reenviar-confirmacao',rate(60,5),asyncRoute(async(req,res)=>{
 const {email}=z.object({email:z.string().trim().toLowerCase().email().max(191)}).strict().parse(req.body);
 const enderecoRemoto=req.socket.remoteAddress||'';
 if(!emailConfigurado()&&!permiteCadastroLocalSemEmail(enderecoRemoto))return res.status(503).json({erro:'Envio de confirmação indisponível: serviço de e-mail não configurado'});
 const generica={mensagem:'Se existir uma conta pendente de confirmação para este e-mail, enviaremos um novo código ou link. Um novo envio fica disponível 2 minutos depois do anterior.'};
 const envio=await solicitarConfirmacaoPendente(email);
 return res.json({...generica,...(!emailConfigurado()?{mensagem:MENSAGEM_CADASTRO_LOCAL}:{}),...devConfirmacao(envio,enderecoRemoto)});
}));
// Confirmação do dono do escritório pelo código de 6 dígitos recebido por e-mail.
// Resposta genérica para e-mail inexistente; 5 erros invalidam o código atual (é preciso pedir outro).
router.post('/confirmar-codigo',rate(15,20),asyncRoute(async(req,res)=>{
 const {email,codigo}=z.object({email:z.string().trim().toLowerCase().email().max(191),codigo:z.string().trim().regex(/^\d{6}$/,'Digite os 6 números recebidos por e-mail.')}).strict().parse(req.body);
 const invalido=(extra='')=>res.status(400).json({erro:'Código inválido ou vencido. Confira o e-mail mais recente ou peça um novo código.'+extra,codigo:'CODIGO_INVALIDO'});
 const c=await pool.getConnection();
 try{
  await c.beginTransaction();
  const [u]=await c.execute<any[]>(`SELECT id,escritorio_id,ativo,email_verificado_em,papel,
   EXISTS(SELECT 1 FROM solicitacoes_acesso s WHERE s.usuario_id=usuarios.id) AS tem_solicitacao
   FROM usuarios WHERE email=? LIMIT 1 FOR UPDATE`,[email]);
  if(!u.length||!u[0].ativo||u[0].email_verificado_em||u[0].papel!=='ADMIN'||Number(u[0].tem_solicitacao)){await c.rollback();return invalido();}
  const usuarioId=Number(u[0].id);
  const [valido]=await c.execute<any[]>('SELECT id FROM verificacoes_email WHERE usuario_id=? AND token_hash=? AND usado_em IS NULL AND expira_em>NOW() LIMIT 1 FOR UPDATE',[usuarioId,hashCodigoConfirmacao(usuarioId,codigo)]);
  if(!valido.length){
   // Conta os erros desde o código mais recente; no 5º, o código pendente deixa de valer.
   await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[u[0].escritorio_id,usuarioId,'FALHA_CODIGO_CONFIRMACAO','usuarios',usuarioId,'{}']);
   const [erros]=await c.execute<any[]>(`SELECT COUNT(*) AS total FROM auditoria WHERE escritorio_id=? AND usuario_id=? AND acao='FALHA_CODIGO_CONFIRMACAO'
     AND criado_em>=COALESCE((SELECT MAX(v.criado_em) FROM verificacoes_email v WHERE v.usuario_id=?),'1970-01-01')`,[u[0].escritorio_id,usuarioId,usuarioId]);
   const esgotou=Number(erros[0]?.total||0)>=LIMITE_ERROS_CODIGO;
   if(esgotou)await c.execute('UPDATE verificacoes_email SET usado_em=NOW() WHERE usuario_id=? AND usado_em IS NULL',[usuarioId]);
   await c.commit();
   return invalido(esgotou?' Por segurança, depois de 5 tentativas o código foi cancelado: clique em "Reenviar código".':'');
  }
  await c.execute('UPDATE usuarios SET email_verificado_em=NOW() WHERE id=?',[usuarioId]);
  await c.execute('UPDATE verificacoes_email SET usado_em=NOW() WHERE usuario_id=? AND usado_em IS NULL',[usuarioId]);
  await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[u[0].escritorio_id,usuarioId,'CONFIRMAR_EMAIL_CODIGO','usuarios',usuarioId,'{}']);
  await c.commit();
  res.json({mensagem:'E-mail confirmado. Faça seu login.'});
 }catch(err){await c.rollback();throw err;}finally{c.release();}
}));

// Recuperação de senha: a resposta é a mesma existindo ou não a conta.
router.post('/esqueci-senha',rate(60,5),asyncRoute(async(req,res)=>{
 const {email}=z.object({email:z.string().trim().toLowerCase().email().max(191)}).strict().parse(req.body);
 const enderecoRemoto=req.socket.remoteAddress||'';
 const generica={mensagem:'Se o e-mail estiver cadastrado e confirmado, enviaremos um link para redefinir a senha.'};
 const token=criarToken();
 const c=await pool.getConnection();let usuarioId=0;
 try{
  await c.beginTransaction();
  // Serializa o limite por conta entre instâncias, sem revogar links entregues.
  const [r]=await c.execute<any[]>('SELECT id FROM usuarios WHERE email=? AND ativo=1 AND email_verificado_em IS NOT NULL LIMIT 1 FOR UPDATE',[email]);
  if(!r.length){await c.rollback();return res.json(generica);}
  usuarioId=r[0].id;
  if(!(await reservarTokenEmail(c,usuarioId,'recuperacoes_senha',hashToken(token),1))){await c.rollback();return res.json(generica);}
  await c.commit();
 }catch(err){await c.rollback();throw err;}finally{c.release();}
 try{
  const link=await enviarRecuperacaoSenha(email,token);
  return res.json({...generica,...(link&&linkDevPermitido(enderecoRemoto)?{linkDev:link}:{})});
 }catch(err){
  await invalidarTokenNaoEnviado('recuperacoes_senha',usuarioId,hashToken(token));
  console.error('[EMAIL RECUPERACAO]',diagnosticarErroEmail(err).registro);
  return res.json(generica);
 }
}));

// O convite é validado antes de pedir a nova senha. A resposta não revela a
// identidade do destinatário e nunca devolve o token nem permite escolher perfil.
router.post('/convite/verificar',rate(15,20),asyncRoute(async(req,res)=>{
 const {token}=z.object({token:z.string().regex(/^[a-f0-9]{64}$/)}).strict().parse(req.body);
 const r=await rows(`SELECT r.expira_em FROM recuperacoes_senha r
  JOIN usuarios u ON u.id=r.usuario_id
  WHERE r.token_hash=? AND r.usado_em IS NULL AND r.expira_em>NOW()
   AND u.ativo=1 AND u.email_verificado_em IS NULL AND u.papel<>'CLIENTE'
   AND NOT EXISTS(SELECT 1 FROM solicitacoes_acesso s WHERE s.usuario_id=u.id)
  LIMIT 1`,[hashToken(token)]);
 if(!r.length)return res.status(410).json({erro:'Convite inválido, expirado, cancelado ou já utilizado. Peça ao administrador que envie um novo convite.'});
 res.json({expiraEm:r[0].expira_em});
}));

// Redefinição com token de uso único; a versão da sessão muda e derruba todos os acessos anteriores.
router.post('/redefinir-senha',rate(15,10),asyncRoute(async(req,res)=>{
 const {token,novaSenha}=z.object({token:z.string().regex(/^[a-f0-9]{64}$/),novaSenha:senhaSegura}).strict().parse(req.body);
 const hash=await bcrypt.hash(novaSenha,12);
 const c=await pool.getConnection();
 try{
  await c.beginTransaction();
  // Resolver o dono sem bloquear o token permite usar a mesma ordem de locks
  // dos reenvios/cancelamentos: primeiro usuário, depois seus tokens.
  const [r]=await c.execute<any[]>('SELECT id,usuario_id FROM recuperacoes_senha WHERE token_hash=? AND usado_em IS NULL AND expira_em>NOW() LIMIT 1',[hashToken(token)]);
  if(!r.length){await c.rollback();return res.status(410).json({erro:'Link inválido, já utilizado ou expirado'});}
  const [u]=await c.execute<any[]>('SELECT escritorio_id,email_verificado_em FROM usuarios WHERE id=? AND ativo=1 LIMIT 1 FOR UPDATE',[r[0].usuario_id]);
  if(!u.length){await c.rollback();return res.status(410).json({erro:'Link inválido, já utilizado ou expirado'});}
  const [valido]=await c.execute<any[]>('SELECT id,usuario_id FROM recuperacoes_senha WHERE token_hash=? AND usado_em IS NULL AND expira_em>NOW() LIMIT 1 FOR UPDATE',[hashToken(token)]);
  if(!valido.length||valido[0].usuario_id!==r[0].usuario_id){await c.rollback();return res.status(410).json({erro:'Link inválido, já utilizado ou expirado'});}
  // Conta ainda não confirmada = convite de colaborador: quem recebeu o link na caixa de entrada confirma o e-mail ao criar a senha.
  const convite=!u[0].email_verificado_em;
  await c.execute('UPDATE usuarios SET senha_hash=?,email_verificado_em=COALESCE(email_verificado_em,NOW()),sessao_versao=sessao_versao+1 WHERE id=?',[hash,r[0].usuario_id]);
  await c.execute('UPDATE recuperacoes_senha SET usado_em=NOW() WHERE usuario_id=? AND usado_em IS NULL',[r[0].usuario_id]);
  await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[u[0].escritorio_id,r[0].usuario_id,convite?'ACEITAR_CONVITE':'REDEFINIR_SENHA','usuarios',r[0].usuario_id,'{}']);
  await c.commit();
  res.json({mensagem:convite?'Senha criada e e-mail confirmado. Faça seu login.':'Senha redefinida. Faça seu login.'});
 }catch(err){await c.rollback();throw err;}finally{c.release();}
}));

// Erros de senha recebem limites por origem/conta e atraso progressivo.
// O bloqueio global é reservado a erros de MFA após provar a senha.
const HASH_FICTICIO=bcrypt.hashSync(randomBytes(16).toString('hex'),12);
const codigoRecuperacaoSchema=z.string().max(64).refine(codigo=>normalizarCodigoRecuperacao(codigo)!==null,'Código de recuperação inválido');
// O usuário deve estar bloqueado na transação. Senha e segundo fator usam o mesmo
// estado da conta; um código de recuperação jamais contorna a senha ou a ativação.
async function validarSegundoFator(c:PoolConnection,u:any,codigoMfa?:string,codigoRecuperacao?:string){
 if(!u.mfa_segredo)return false;
 if(codigoRecuperacao)return consumirCodigoRecuperacao(c,u.id,codigoRecuperacao);
 const contador=codigoMfa?contadorMfa(u.mfa_segredo,codigoMfa):null;
 if(contador===null||(u.mfa_ultimo_contador!==null&&Number(u.mfa_ultimo_contador)>=contador))return false;
 const [ret]=await c.execute<any>('UPDATE usuarios SET mfa_ultimo_contador=? WHERE id=? AND (mfa_ultimo_contador IS NULL OR mfa_ultimo_contador<?)',[contador,u.id,contador]);
 return ret.affectedRows===1;
}
router.post('/login',rate(15,15),asyncRoute(async(req,res)=>{
 const {email,senha,codigoMfa,codigoRecuperacao}=z.object({email:z.string().trim().toLowerCase().email().max(191),senha:z.string().min(1).max(256).refine(v=>Buffer.byteLength(v,'utf8')<=72,'Senha inválida'),codigoMfa:z.string().regex(/^\d{6}$/).optional(),codigoRecuperacao:codigoRecuperacaoSchema.optional()}).strict().refine(d=>!(d.codigoMfa&&d.codigoRecuperacao),'Informe o código do autenticador ou um código de recuperação').parse(req.body);
 const comEmail=await mfaEmailDisponivel();
 const colunaEmail=comEmail?'mfa_email':'0 AS mfa_email';
 const r=await rows(`SELECT id,escritorio_id,nome,email,papel,senha_hash,ativo,sessao_versao,email_verificado_em,mfa_segredo,${colunaEmail},falhas_login,(bloqueado_ate IS NOT NULL AND bloqueado_ate>NOW()) bloqueada FROM usuarios WHERE email=? LIMIT 1`,[email]);
 const invalido=()=>res.status(401).json({erro:'E-mail ou senha inválidos'});
 if(!r.length){await bcrypt.compare(senha,HASH_FICTICIO);return invalido();}
 const u=r[0];
 const origem=origemAutenticacao(req);
 const contaLogin={id:Number(u.id),escritorio_id:Number(u.escritorio_id),falhas_login:Number(u.falhas_login || 0)};
 const segundaEtapa=(x:any)=>Boolean(x.mfa_segredo)||Number(x.mfa_email)===1;
 if(await origemLoginLimitada(contaLogin,origem)){await bcrypt.compare(senha,HASH_FICTICIO);return invalido();}
 if(!(await bcrypt.compare(senha,u.senha_hash))){await registrarFalhaLogin(contaLogin,origem);return invalido();}
 // Conta suspensa por códigos errados recebe a resposta genérica: não revela que a senha estava certa.
 if(segundaEtapa(u)&&u.bloqueada)return invalido();
 if(!u.ativo){
  const pend=await rows('SELECT status FROM solicitacoes_acesso WHERE usuario_id=? LIMIT 1',[u.id]);
  if(pend[0]?.status==='PENDENTE')return res.status(403).json({erro:'Cadastro aguardando aprovação do administrador'});
  return res.status(403).json({erro:'Conta sem acesso. Contate o administrador do escritório'});
 }
 if(!u.email_verificado_em)return res.status(403).json({erro:'Seu acesso foi aprovado. Confirme o e-mail para entrar'});
 // Verificação por e-mail: senha correta e nenhum código digitado → envia o código e pede a segunda etapa.
 if(Number(u.mfa_email)===1&&!codigoMfa&&!codigoRecuperacao){
  const destino=mascararEmail(u.email),autenticador=Boolean(u.mfa_segredo);
  const envio=await enviarCodigoEmail(Number(u.id),u.email,await nomeDoEscritorio(Number(u.escritorio_id)));
  if(envio==='falhou'&&!autenticador)return res.status(503).json({erro:'Não foi possível enviar o código por e-mail agora. Tente de novo em alguns minutos. Se continuar, peça a outro administrador do escritório para redefinir sua verificação em duas etapas.',codigo:'CODIGO_EMAIL_FALHOU'});
  const erro=envio==='enviado'?`Enviamos um código de 6 dígitos para ${destino}. Ele vale por 10 minutos.${autenticador?' Você também pode usar o código do aplicativo autenticador.':''}`
   :envio==='aguarde'?`O código já foi enviado para ${destino}. Confira a caixa de entrada e o spam; um novo envio fica disponível em ${esperaNovoCodigoEmail(Number(u.id))} segundos.`
   :'Não foi possível enviar o e-mail agora. Use o código do aplicativo autenticador.';
  return res.status(401).json({erro,codigo:'CODIGO_NECESSARIO',porEmail:true});
 }
 const c=await pool.getConnection();
 try{
  await c.beginTransaction();
  const [atuais]=await c.execute<any[]>(`SELECT id,escritorio_id,nome,email,papel,senha_hash,ativo,sessao_versao,email_verificado_em,mfa_segredo,${colunaEmail},mfa_ultimo_contador,(bloqueado_ate IS NOT NULL AND bloqueado_ate>NOW()) bloqueada FROM usuarios WHERE id=? FOR UPDATE`,[u.id]);
  const atual=atuais[0];
  if(!atual||!atual.ativo||!atual.email_verificado_em||(segundaEtapa(atual)&&atual.bloqueada)||atual.senha_hash!==u.senha_hash){await c.rollback();return invalido();}
  // Com as duas formas ativas, qualquer uma libera: primeiro o autenticador (não consome
  // o código do e-mail por engano), depois o código enviado por e-mail.
  if(segundaEtapa(atual)&&!((atual.mfa_segredo&&await validarSegundoFator(c,atual,codigoMfa,codigoRecuperacao))||
     (Number(atual.mfa_email)===1&&!codigoRecuperacao&&conferirCodigoEmail(Number(atual.id),codigoMfa)))){
   await c.rollback();await registrarFalhaLogin(contaLogin,origem,true);
   return res.status(401).json({erro:Number(atual.mfa_email)===1?'Código inválido, vencido ou já usado. Confira o e-mail mais recente e tente de novo; para receber outro código, apague o campo do código e clique em Entrar.':'Código de autenticação necessário ou inválido',codigo:'CODIGO_INVALIDO'});
  }
  const recuperado=Boolean(atual.mfa_segredo&&codigoRecuperacao);
  const versao=Number(atual.sessao_versao)+(recuperado?1:0);
  await c.execute('UPDATE usuarios SET falhas_login=0,bloqueado_ate=NULL,sessao_versao=? WHERE id=?',[versao,u.id]);
  if(recuperado)await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[atual.escritorio_id,u.id,'RECUPERAR_ACESSO_MFA','usuarios',u.id,'{}']);
  await c.commit();
  const usuario={id:atual.id,escritorioId:atual.escritorio_id,nome:atual.nome,email:atual.email,papel:atual.papel};
  registrarSessao(res,sign(usuario,versao));res.json({usuario,...(recuperado?{recuperacaoMfa:true}:{} )});
 }catch(err){await c.rollback();throw err;}finally{c.release();}
}));

router.post('/logout',asyncRoute(async(req,res)=>{
 const credenciais=credenciaisSessao(req);
 if(credenciais){
  const c=await pool.getConnection();
  try{
   await c.beginTransaction();
   // O WHERE de versão torna o logout repetido idempotente: um cookie já
   // revogado não encerra uma sessão criada posteriormente em outro acesso.
   const [r]=await c.execute<any>('UPDATE usuarios SET sessao_versao=sessao_versao+1 WHERE id=? AND sessao_versao=?',[credenciais.usuarioId,credenciais.versao]);
   if(r.affectedRows)await c.execute(`INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes)
     SELECT escritorio_id,id,'ENCERRAR_SESSOES','usuarios',id,'{}' FROM usuarios WHERE id=?`,[credenciais.usuarioId]);
   await c.commit();
  }catch(err){await c.rollback();throw err;}finally{c.release();}
 }
 limparSessao(res);res.json({mensagem:'Sessões encerradas em todos os dispositivos'});
}));
// O nome do escritório identifica a conta na tela (duas contas de escritórios diferentes no mesmo
// navegador confundiam funcionário com administrador). É só informativo: uma falha não derruba a sessão.
router.get('/me',autenticar,asyncRoute(async(req,res)=>{
 const s=sessao(req);let escritorioNome:string|undefined;
 try{escritorioNome=(await rows('SELECT nome FROM escritorios WHERE id=? LIMIT 1',[s.escritorioId]))[0]?.nome;}catch{escritorioNome=undefined;}
 res.json({...s,...(escritorioNome?{escritorioNome}:{})});
}));
router.post('/mfa/iniciar',autenticar,rate(15,6),asyncRoute(async(req,res)=>{
 const {senha}=z.object({senha:z.string().min(1)}).strict().parse(req.body);const u=sessao(req);
 const [r]=await pool.execute<any[]>('SELECT senha_hash,mfa_segredo FROM usuarios WHERE id=? AND escritorio_id=?',[u.id,u.escritorioId]);
 if(!r.length||r[0].mfa_segredo||!(await bcrypt.compare(senha,r[0].senha_hash)))return res.status(403).json({erro:'Senha inválida ou MFA já ativo'});
 const segredo=segredoNovo(),cifrado=cifrar(segredo);
 const [atualizado]=await pool.execute<any>('UPDATE usuarios SET mfa_pendente=? WHERE id=? AND escritorio_id=? AND mfa_segredo IS NULL',[cifrado,u.id,u.escritorioId]);
 if(atualizado.affectedRows!==1)return res.status(409).json({erro:'MFA já foi ativado em outra sessão'});
 const label=encodeURIComponent(`LexManager:${u.email}`);
 res.json({segredo,otpauth:`otpauth://totp/${label}?secret=${segredo}&issuer=LexManager&digits=6&period=30`});
}));
router.post('/mfa/confirmar',autenticar,rate(15,6),asyncRoute(async(req,res)=>{
 const {codigo}=z.object({codigo:z.string().regex(/^\d{6}$/)}).strict().parse(req.body),u=sessao(req);
 const c=await pool.getConnection();try{await c.beginTransaction();
  const [r]=await c.execute<any[]>('SELECT mfa_pendente,mfa_segredo FROM usuarios WHERE id=? AND escritorio_id=? FOR UPDATE',[u.id,u.escritorioId]);
  const contador=r[0]?.mfa_pendente?contadorMfa(r[0].mfa_pendente,codigo):null;
  if(!r.length||r[0].mfa_segredo||contador===null){await c.rollback();return res.status(400).json({erro:'Código inválido ou MFA já ativo'});}
  const codigosRecuperacao=gerarCodigosRecuperacao();
  await substituirCodigosRecuperacao(c,u.id,codigosRecuperacao);
  await c.execute('UPDATE usuarios SET mfa_segredo=mfa_pendente,mfa_pendente=NULL,mfa_ultimo_contador=?,sessao_versao=sessao_versao+1 WHERE id=? AND escritorio_id=?',[contador,u.id,u.escritorioId]);
  await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[u.escritorioId,u.id,'ATIVAR_MFA','usuarios',u.id,'{}']);
  await c.commit();limparSessao(res);res.json({mensagem:'MFA ativado. Guarde os códigos de recuperação antes de entrar novamente.',codigosRecuperacao});
 }catch(e){await c.rollback();throw e;}finally{c.release();}
}));
router.get('/mfa/status',autenticar,asyncRoute(async(req,res)=>{
 const u=sessao(req);
 const r=await rows('SELECT mfa_segredo IS NOT NULL AS ativo,(SELECT COUNT(*) FROM mfa_codigos_recuperacao r WHERE r.usuario_id=u.id AND r.usado_em IS NULL) AS codigosRestantes FROM usuarios u WHERE u.id=? AND u.escritorio_id=?',[u.id,u.escritorioId]);
 const ativo=Boolean(r[0]?.ativo),suportado=await mfaEmailDisponivel();
 let emailAtivo=false;
 if(suportado)emailAtivo=Number((await rows('SELECT mfa_email FROM usuarios WHERE id=? AND escritorio_id=? LIMIT 1',[u.id,u.escritorioId]))[0]?.mfa_email)===1;
 res.json({ativo,codigosRestantes:Number(r[0]?.codigosRestantes||0),protegido:ativo||emailAtivo,
  email:{ativo:emailAtivo,suportado,disponivel:suportado&&emailConfigurado(),destino:mascararEmail(u.email)}});
}));
// ---------- verificação por e-mail (código de 6 dígitos a cada login) ----------
// Ativar e desativar pedem a senha e um código: ativar prova que as mensagens chegam à caixa de entrada.
async function contaParaCodigoEmail(req:import('express').Request,res:import('express').Response,senha:string){
 const u=sessao(req);
 if(!(await mfaEmailDisponivel())){res.status(409).json({erro:'Recurso indisponível: execute database/migracao_mfa_email_2026_11_17.sql no MySQL e reinicie o servidor.'});return null;}
 const [conta]=await rows('SELECT id,escritorio_id,email,senha_hash,mfa_segredo,mfa_ultimo_contador,mfa_email,(bloqueado_ate IS NOT NULL AND bloqueado_ate>NOW()) bloqueada FROM usuarios WHERE id=? AND escritorio_id=? AND ativo=1 LIMIT 1',[u.id,u.escritorioId]);
 if(!conta||!(await bcrypt.compare(senha,conta.senha_hash))){res.status(403).json({erro:'A senha não confere.'});return null;}
 if(conta.bloqueada){res.status(429).json({erro:MENSAGEM_CODIGO_BLOQUEADO,codigo:'CODIGO_BLOQUEADO'});return null;}
 return conta;
}
// Grava a mudança, encerra as outras sessões e mantém esta aberta com a nova versão.
async function definirMfaEmail(req:import('express').Request,res:import('express').Response,ativar:boolean){
 const u=sessao(req),c=await pool.getConnection();
 try{
  await c.beginTransaction();
  const [r]=await c.execute<any[]>('SELECT sessao_versao FROM usuarios WHERE id=? AND escritorio_id=? FOR UPDATE',[u.id,u.escritorioId]);
  const versao=Number(r[0].sessao_versao)+1;
  await c.execute('UPDATE usuarios SET mfa_email=?,sessao_versao=? WHERE id=? AND escritorio_id=?',[ativar?1:0,versao,u.id,u.escritorioId]);
  await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[u.escritorioId,u.id,ativar?'ATIVAR_MFA_EMAIL':'DESATIVAR_MFA_EMAIL','usuarios',u.id,'{}']);
  await c.commit();
  registrarSessao(res,sign(u,versao));
 }catch(err){await c.rollback();throw err;}finally{c.release();}
}
router.post('/mfa/email/enviar',autenticar,rate(15,6),asyncRoute(async(req,res)=>{
 const {senha}=z.object({senha:z.string().min(1).max(256)}).strict().parse(req.body);
 const conta=await contaParaCodigoEmail(req,res,senha);if(!conta)return;
 if(!emailConfigurado())return res.status(409).json({erro:'O envio de e-mails ainda não foi configurado no servidor (SMTP no backend/.env).'});
 const envio=await enviarCodigoEmail(Number(conta.id),conta.email,await nomeDoEscritorio(Number(conta.escritorio_id)));
 if(envio==='aguarde')return res.status(429).json({erro:`Um código já foi enviado. Confira a caixa de entrada e o spam; um novo envio fica disponível em ${esperaNovoCodigoEmail(Number(conta.id))} segundos.`,codigo:'CODIGO_JA_ENVIADO',destino:mascararEmail(conta.email)});
 if(envio==='falhou'){
  const diagnostico=diagnosticarErroEmail(ultimoErroEnvioCodigo());
  console.warn('[MFA E-MAIL] Falha no envio do código:',JSON.stringify(diagnostico.registro));
  const erro=diagnostico.codigo==='EMAIL_AUTH'
   ?'O Gmail (ou outro provedor) recusou a senha de app do servidor. Gere uma nova senha de app na Conta Google, rode "npm run email:configurar" na pasta backend e reinicie o servidor.'
   :diagnostico.mensagem;
  return res.status(502).json({erro,codigo:diagnostico.codigo});
 }
 res.json({mensagem:`Enviamos um código de 6 dígitos para ${mascararEmail(conta.email)}. Ele vale por 10 minutos.`,destino:mascararEmail(conta.email)});
}));
router.post('/mfa/email/ativar',autenticar,rate(15,6),asyncRoute(async(req,res)=>{
 const {senha,codigo}=z.object({senha:z.string().min(1).max(256),codigo:z.string().trim().regex(/^\d{6}$/,'Digite os 6 dígitos recebidos por e-mail.')}).strict().parse(req.body);
 const conta=await contaParaCodigoEmail(req,res,senha);if(!conta)return;
 if(Number(conta.mfa_email)===1)return res.status(409).json({erro:'A verificação por e-mail já está ativa.'});
 if(!conferirCodigoEmail(Number(conta.id),codigo)){
  await registrarFalhaLogin({id:Number(conta.id),escritorio_id:Number(conta.escritorio_id)},origemAutenticacao(req),true);
  return res.status(400).json({erro:'Código inválido ou vencido. Peça um novo código e tente de novo.',codigo:'CODIGO_INVALIDO'});
 }
 await definirMfaEmail(req,res,true);
 res.json({mensagem:'Verificação por e-mail ativada. A cada entrada, enviaremos um código para o seu e-mail. As outras sessões foram encerradas.'});
}));
router.post('/mfa/email/desativar',autenticar,rate(15,6),asyncRoute(async(req,res)=>{
 const {senha,codigo}=z.object({senha:z.string().min(1).max(256),codigo:z.string().trim().min(6).max(64)}).strict().parse(req.body);
 const conta=await contaParaCodigoEmail(req,res,senha);if(!conta)return;
 if(Number(conta.mfa_email)!==1)return res.status(409).json({erro:'A verificação por e-mail não está ativa.'});
 const limpo=codigo.replace(/\s+/g,'');
 let valido=false;
 if(conta.mfa_segredo&&/^\d{6}$/.test(limpo)){
  const c=await pool.getConnection();
  try{await c.beginTransaction();
   const [atual]=await c.execute<any[]>('SELECT id,mfa_segredo,mfa_ultimo_contador FROM usuarios WHERE id=? FOR UPDATE',[conta.id]);
   valido=Boolean(atual[0])&&await validarSegundoFator(c,atual[0],limpo);
   await c.commit();
  }catch(err){await c.rollback();throw err;}finally{c.release();}
 }
 if(!valido)valido=conferirCodigoEmail(Number(conta.id),limpo);
 if(!valido){
  await registrarFalhaLogin({id:Number(conta.id),escritorio_id:Number(conta.escritorio_id)},origemAutenticacao(req),true);
  return res.status(400).json({erro:'Código inválido ou vencido.',codigo:'CODIGO_INVALIDO'});
 }
 await definirMfaEmail(req,res,false);
 res.json({mensagem:'Verificação por e-mail desativada. As outras sessões foram encerradas.'});
}));
router.post('/mfa/recuperacao',autenticar,rate(15,6),asyncRoute(async(req,res)=>{
 const {senha,codigo}=z.object({senha:z.string().min(1),codigo:z.string().regex(/^\d{6}$/)}).strict().parse(req.body),u=sessao(req);
 const c=await pool.getConnection();
 try{
  await c.beginTransaction();
  const [r]=await c.execute<any[]>('SELECT id,senha_hash,mfa_segredo,mfa_ultimo_contador FROM usuarios WHERE id=? AND escritorio_id=? FOR UPDATE',[u.id,u.escritorioId]);
  if(!r[0]||!(await bcrypt.compare(senha,r[0].senha_hash))||!(await validarSegundoFator(c,r[0],codigo))){await c.rollback();return res.status(403).json({erro:'Senha ou código do autenticador inválido'});}
  const codigosRecuperacao=gerarCodigosRecuperacao();
  await substituirCodigosRecuperacao(c,u.id,codigosRecuperacao);
  await c.execute('UPDATE usuarios SET sessao_versao=sessao_versao+1 WHERE id=? AND escritorio_id=?',[u.id,u.escritorioId]);
  await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[u.escritorioId,u.id,'RENOVAR_CODIGOS_MFA','usuarios',u.id,'{}']);
  await c.commit();limparSessao(res);res.json({mensagem:'Novos códigos gerados. Os anteriores foram invalidados; entre novamente.',codigosRecuperacao});
 }catch(err){await c.rollback();throw err;}finally{c.release();}
}));
router.post('/mfa/desativar',autenticar,rate(15,6),asyncRoute(async(req,res)=>{
 const {senha,codigoMfa,codigoRecuperacao}=z.object({senha:z.string().min(1),codigoMfa:z.string().regex(/^\d{6}$/).optional(),codigoRecuperacao:codigoRecuperacaoSchema.optional()}).strict().refine(d=>Boolean(d.codigoMfa)!==Boolean(d.codigoRecuperacao),'Informe um código do autenticador ou de recuperação').parse(req.body),u=sessao(req);
 const c=await pool.getConnection();
 try{
  await c.beginTransaction();
  const [r]=await c.execute<any[]>('SELECT id,senha_hash,mfa_segredo,mfa_ultimo_contador FROM usuarios WHERE id=? AND escritorio_id=? FOR UPDATE',[u.id,u.escritorioId]);
  if(!r[0]||!(await bcrypt.compare(senha,r[0].senha_hash))||!(await validarSegundoFator(c,r[0],codigoMfa,codigoRecuperacao))){await c.rollback();return res.status(403).json({erro:'Senha ou segundo fator inválido'});}
  await c.execute('DELETE FROM mfa_codigos_recuperacao WHERE usuario_id=?',[u.id]);
  await c.execute('UPDATE usuarios SET mfa_segredo=NULL,mfa_pendente=NULL,mfa_ultimo_contador=NULL,sessao_versao=sessao_versao+1 WHERE id=? AND escritorio_id=?',[u.id,u.escritorioId]);
  await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[u.escritorioId,u.id,'DESATIVAR_MFA','usuarios',u.id,'{}']);
  await c.commit();limparSessao(res);res.json({mensagem:'MFA desativado e sessões encerradas. Entre novamente e configure seu novo autenticador.'});
 }catch(err){await c.rollback();throw err;}finally{c.release();}
}));
router.post('/logout-todos',autenticar,asyncRoute(async(req,res)=>{
 const u=sessao(req);const c=await pool.getConnection();try{await c.beginTransaction();
  await c.execute('UPDATE usuarios SET sessao_versao=sessao_versao+1 WHERE id=? AND escritorio_id=?',[u.id,u.escritorioId]);
  await c.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[u.escritorioId,u.id,'REVOGAR_SESSOES','usuarios',u.id,'{}']);
  await c.commit();limparSessao(res);res.json({mensagem:'Todas as sessões foram invalidadas'});
 }catch(e){await c.rollback();throw e;}finally{c.release();}
}));
router.patch('/senha',autenticar,asyncRoute(async(req,res)=>{
 const p=z.object({senhaAtual:z.string().min(1),novaSenha:senhaSegura}).strict().parse(req.body);
 const s=sessao(req),novaHash=await bcrypt.hash(p.novaSenha,12);
 const conn=await pool.getConnection();
 try{await conn.beginTransaction();
  const [u]=await conn.execute<any[]>('SELECT senha_hash FROM usuarios WHERE id=? AND escritorio_id=? AND ativo=1 FOR UPDATE',[s.id,s.escritorioId]);
  if(!u.length||!(await bcrypt.compare(p.senhaAtual,u[0].senha_hash))){await conn.rollback();return res.status(400).json({erro:'Senha atual incorreta'});}
  await conn.execute('UPDATE usuarios SET senha_hash=?,sessao_versao=sessao_versao+1 WHERE id=? AND escritorio_id=?',[novaHash,s.id,s.escritorioId]);
  // Uma troca autenticada também revoga os links pedidos antes dela.
  await conn.execute('UPDATE recuperacoes_senha SET usado_em=NOW() WHERE usuario_id=? AND usado_em IS NULL',[s.id]);
  await conn.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[s.escritorioId,s.id,'ALTERAR_SENHA','usuarios',s.id,'{}']);
  await conn.commit();limparSessao(res);res.json({mensagem:'Senha atualizada. Entre novamente em todos os dispositivos.'});
 }catch(err){await conn.rollback();throw err;}finally{conn.release();}
}));
// Preferência do resumo diário de prazos por e-mail (exige database/lexmanager_completo_revisado_2026_11_07.sql).
const PAPEIS_COM_AVISO=['ADMIN','ADVOGADO','ESTAGIARIO','SECRETARIA'];
router.get('/preferencias',autenticar,asyncRoute(async(req,res)=>{
 const s=sessao(req);
 if(!PAPEIS_COM_AVISO.includes(s.papel))return res.json({disponivel:false});
 try{
  const r=await rows('SELECT notificacoes_email FROM usuarios WHERE id=? AND escritorio_id=?',[s.id,s.escritorioId]);
  res.json({disponivel:true,notificacoesEmail:!!r[0]?.notificacoes_email,emailConfigurado:emailConfigurado()});
 }catch(err){
  if((err as any)?.code==='ER_BAD_FIELD_ERROR')return res.json({disponivel:false});
  throw err;
 }
}));
router.patch('/preferencias',autenticar,asyncRoute(async(req,res)=>{
 const {notificacoesEmail}=z.object({notificacoesEmail:z.boolean()}).strict().parse(req.body);
 const s=sessao(req);
 if(!PAPEIS_COM_AVISO.includes(s.papel))return res.status(403).json({erro:'Este perfil não recebe avisos por e-mail'});
 await pool.execute('UPDATE usuarios SET notificacoes_email=? WHERE id=? AND escritorio_id=?',[notificacoesEmail?1:0,s.id,s.escritorioId]);
 res.json({mensagem:notificacoesEmail?'Avisos por e-mail ligados':'Avisos por e-mail desligados',notificacoesEmail});
}));
export default router;
