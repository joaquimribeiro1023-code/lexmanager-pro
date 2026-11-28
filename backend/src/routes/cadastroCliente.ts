import {Router} from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import {z} from '../config/validacao.js';
import {pool,rows} from '../config/database.js';
import {asyncRoute,senhaSegura} from '../utils/common.js';
import {criarToken,hashToken,enviarConfirmacao,emailConfigurado,linkDevPermitido} from '../services/email.js';
import {dadosClienteInput,mensagemCadastroCliente} from '../services/cadastroCliente.js';
import {diagnosticarErroEmail} from '../services/erroEmail.js';

const router=Router();
const tokenInput=z.string().regex(/^[a-f0-9]{64}$/);
const rate=(mins:number,limit:number)=>rateLimit({windowMs:mins*60_000,limit,standardHeaders:'draft-7',legacyHeaders:false,message:{erro:'Muitas tentativas. Tente novamente mais tarde.'}});
const linkPublico=`SELECT c.id,c.escritorio_id,c.expira_em,e.nome FROM convites_cadastro c
 JOIN escritorios e ON e.id=c.escritorio_id WHERE c.token_hash=? AND c.tipo='CLIENTE'
 AND c.reutilizavel=1 AND c.usado_em IS NULL AND c.expira_em>NOW()`;

router.post('/cadastro-cliente/verificar',rate(15,60),asyncRoute(async(req,res)=>{
 const {token}=z.object({token:tokenInput}).strict().parse(req.body);
 const links=await rows(linkPublico,[hashToken(token)]);
 if(!links.length)return res.status(410).json({erro:'Link de cadastro inválido ou expirado. Peça ao escritório um novo link.'});
 res.json({escritorio:{nome:links[0].nome},expiraEm:links[0].expira_em});
}));

router.post('/cadastro-cliente',rate(60,20),asyncRoute(async(req,res)=>{
 if(process.env.NODE_ENV==='production'&&(!emailConfigurado()||!process.env.APP_PUBLIC_URL))return res.status(503).json({erro:'Cadastro indisponível: envio de confirmação não configurado'});
 const d=z.object({token:tokenInput,nome:z.string().trim().min(2).max(160),email:z.string().trim().toLowerCase().email().max(191),senha:senhaSegura,
  tipo:z.enum(['PF','PJ']),documento:z.string().trim().min(1).max(20),telefone:z.string().trim().max(25).optional(),
  aceiteTermos:z.literal(true,{error:'É necessário aceitar os Termos de Uso e a Política de Privacidade'})}).strict().parse(req.body);
 const dados=dadosClienteInput.parse({tipo:d.tipo,documento:d.documento,telefone:d.telefone});
 const links=await rows(linkPublico,[hashToken(d.token)]);
 if(!links.length)return res.status(410).json({erro:'Link de cadastro inválido ou expirado. Peça ao escritório um novo link.'});
 // Senha, escritório, perfil e ficha de uma conta existente nunca são alterados por este cadastro.
 if((await rows('SELECT id FROM usuarios WHERE email=? LIMIT 1',[d.email])).length)return res.status(201).json({mensagem:mensagemCadastroCliente});
 const senhaHash=await bcrypt.hash(d.senha,12),confirmacao=criarToken();
 const conn=await pool.getConnection();
 let enviandoEmail=false;
 try{
  await conn.beginTransaction();
  // Revalida validade e bloqueia o link durante a inscrição; ele continua reutilizável.
  const [validos]=await conn.execute<any[]>(linkPublico+' FOR UPDATE',[hashToken(d.token)]);
  if(!validos.length){await conn.rollback();return res.status(410).json({erro:'Link de cadastro inválido ou expirado. Peça ao escritório um novo link.'});}
  const escritorioId=validos[0].escritorio_id;
  const [u]=await conn.execute<any>(`INSERT INTO usuarios(escritorio_id,nome,email,senha_hash,papel,ativo,cliente_id,email_verificado_em)
   VALUES(?,?,?,?,'CLIENTE',0,NULL,NULL)`,[escritorioId,d.nome,d.email,senhaHash]);
  await conn.execute("INSERT INTO solicitacoes_acesso(escritorio_id,usuario_id,tipo,dados_cliente) VALUES(?,?,'CLIENTE',?)",[escritorioId,u.insertId,JSON.stringify(dados)]);
  await conn.execute('INSERT INTO verificacoes_email(usuario_id,token_hash,expira_em) VALUES(?,?,DATE_ADD(NOW(),INTERVAL 24 HOUR))',[u.insertId,hashToken(confirmacao)]);
  enviandoEmail=true;
  const link=await enviarConfirmacao(d.email,confirmacao,true);
  enviandoEmail=false;
  await conn.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',
   [escritorioId,u.insertId,'SOLICITAR_ACESSO','usuarios',u.insertId,JSON.stringify({tipo:'CLIENTE',aceiteTermos:true,versaoTermos:process.env.TERMOS_VERSAO||'1.1'})]);
  await conn.commit();
  res.status(201).json({mensagem:mensagemCadastroCliente,...(link&&linkDevPermitido(req.socket.remoteAddress||'')?{linkDev:link}:{})});
 }catch(err){
  await conn.rollback();
  if((err as any)?.code==='ER_DUP_ENTRY')return res.status(201).json({mensagem:mensagemCadastroCliente});
  if(enviandoEmail){
   console.error('[EMAIL CADASTRO-CLIENTE]',diagnosticarErroEmail(err).registro);
   return res.status(502).json({erro:'Não foi possível enviar a confirmação. Seu cadastro não foi concluído. Tente novamente em alguns minutos ou fale com o escritório.'});
  }
  throw err;
 }finally{conn.release();}
}));

export default router;
