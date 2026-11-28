import {Router} from 'express';
import {z} from '../config/validacao.js';
import {pool,rows} from '../config/database.js';
import {autenticar,permitir,sessao} from '../middleware/security.js';
import {asyncRoute} from '../utils/common.js';
import {criarToken,hashToken,enviarConfirmacao,enviarTexto,emailConfigurado,urlPublica} from '../services/email.js';
import {dadosClienteDoPedido} from '../services/cadastroCliente.js';
import {limiteFuncionariosAtivo,campoAvisoEndereco} from '../config/ambiente.js';
import {diagnosticarErroEmail} from '../services/erroEmail.js';

const router=Router();
router.use(autenticar,permitir('ADMIN'));
const papeisEquipe=['ADMIN','ADVOGADO','ESTAGIARIO','FINANCEIRO','SECRETARIA'] as const;

router.get('/contador',asyncRoute(async(req,res)=>{
 const e=sessao(req).escritorioId;
 const r=await rows("SELECT COUNT(*) total FROM solicitacoes_acesso WHERE escritorio_id=? AND status='PENDENTE'",[e]);
 res.json({pendentes:Number(r[0].total)});
}));

router.get('/',asyncRoute(async(req,res)=>{
 const e=sessao(req).escritorioId;
 const r=await rows(`SELECT s.id,s.tipo,s.status,s.solicitado_em,s.decidido_em,
    u.id usuario_id,u.nome,u.email,u.papel,u.ativo,u.cliente_id,u.email_verificado_em,s.dados_cliente,
    cl.id cliente_sugerido_id,cl.nome cliente_sugerido_nome,cl.documento cliente_sugerido_documento,cl.ativo cliente_sugerido_ativo
   FROM solicitacoes_acesso s JOIN usuarios u ON u.id=s.usuario_id AND u.escritorio_id=s.escritorio_id
   LEFT JOIN clientes cl ON cl.escritorio_id=s.escritorio_id AND cl.documento=JSON_UNQUOTE(JSON_EXTRACT(s.dados_cliente,'$.documento'))
   WHERE s.escritorio_id=? ORDER BY (s.status='PENDENTE') DESC,s.id DESC LIMIT 100`,[e]);
 res.json(r.map(({cliente_sugerido_id,cliente_sugerido_nome,cliente_sugerido_documento,cliente_sugerido_ativo,...s})=>({...s,
  dados_cliente:dadosClienteDoPedido(s.dados_cliente),cliente_sugerido:cliente_sugerido_id?{id:cliente_sugerido_id,nome:cliente_sugerido_nome,documento:cliente_sugerido_documento,ativo:cliente_sugerido_ativo}:null})));
}));

// Colaboradores recebem links individuais; o link público do escritório permite
// vários pedidos de clientes, sem conferir acesso a nenhuma ficha jurídica.
router.post('/links',asyncRoute(async(req,res)=>{
 const d=z.object({tipo:z.enum(['CLIENTE','FUNCIONARIO']).default('FUNCIONARIO')}).strict().parse(req.body??{});
 const token=criarToken();const e=sessao(req).escritorioId;
 if(d.tipo==='CLIENTE'){
  await pool.execute(`INSERT INTO convites_cadastro(escritorio_id,criado_por,tipo,token_hash,reutilizavel,expira_em)
   VALUES(?,?, 'CLIENTE',?,1,DATE_ADD(NOW(),INTERVAL 365 DAY))`,[e,sessao(req).id,hashToken(token)]);
  return res.status(201).json({url:`/cadastro-cliente.html#escritorio=${token}`,mensagem:'Link do escritório válido por 365 dias. Pode ser compartilhado com vários clientes; cada cadastro exige confirmação do e-mail e aprovação.',...campoAvisoEndereco()});
 }
 await pool.execute(`INSERT INTO convites_cadastro(escritorio_id,criado_por,tipo,token_hash,expira_em)
    VALUES(?,?,?,?,DATE_ADD(NOW(),INTERVAL 48 HOUR))`,[e,sessao(req).id,'FUNCIONARIO',hashToken(token)]);
 // Fragmento # impede que o token seja enviado ao servidor como parâmetro da URL.
 res.status(201).json({url:`/solicitar-acesso.html#token=${token}`,mensagem:'Link individual válido por 48 horas e um único cadastro.'});
}));

// ADMIN aprova/rejeita e atribui o papel efetivo. Um cliente exige vinculação
// a uma ficha no MESMO escritório, existente ou criada a partir do pedido.
router.post('/:id/decidir',asyncRoute(async(req,res)=>{
 const id=Number(req.params.id);
 if(!Number.isSafeInteger(id)||id<=0)return res.status(400).json({erro:'Solicitação inválida'});
 const d=z.object({decisao:z.enum(['APROVAR','RECUSAR']),papel:z.enum(papeisEquipe).optional(),clienteId:z.number().int().positive().optional(),criarCliente:z.boolean().optional()}).strict()
  .refine(v=>!(v.clienteId&&v.criarCliente),'Escolha vincular um cliente ou criar a ficha').parse(req.body);
 const e=sessao(req).escritorioId;
 if(d.decisao==='APROVAR' && process.env.NODE_ENV==='production' && !emailConfigurado())
  return res.status(503).json({erro:'Configure o envio de e-mail antes de aprovar acessos em produção'});
 const conn=await pool.getConnection();
 let destino:string|undefined,token:string|undefined,nome='',clienteConfirmado=false;
 let clienteId=d.clienteId;
 try{
  await conn.beginTransaction();
  await conn.execute('SELECT id FROM escritorios WHERE id=? FOR UPDATE',[e]);
  const [origem]=await conn.execute<any[]>(`SELECT s.id,s.tipo,s.status,s.dados_cliente,u.id usuario_id,u.email,u.nome,u.ativo,u.email_verificado_em
   FROM solicitacoes_acesso s JOIN usuarios u ON u.id=s.usuario_id AND u.escritorio_id=s.escritorio_id
   WHERE s.id=? AND s.escritorio_id=?`,[id,e]);
  if(!origem.length){await conn.rollback();return res.status(404).json({erro:'Solicitação não encontrada'});}
  if(origem[0].status!=='PENDENTE'){await conn.rollback();return res.status(409).json({erro:'Solicitação já analisada'});}
  if(d.decisao==='APROVAR'&&origem[0].tipo==='CLIENTE'){
   if(d.papel){await conn.rollback();return res.status(400).json({erro:'O cadastro de cliente só permite acesso ao portal'});}
   const dados=dadosClienteDoPedido(origem[0].dados_cliente);
   if(dados&&!origem[0].email_verificado_em){await conn.rollback();return res.status(409).json({erro:'O cliente precisa confirmar o e-mail antes da aprovação'});}
   if(d.criarCliente){
    if(!dados){await conn.rollback();return res.status(400).json({erro:'Este pedido não possui dados para criar uma ficha. Selecione um cliente existente.'});}
    const [duplicado]=await conn.execute<any[]>('SELECT id,ativo FROM clientes WHERE escritorio_id=? AND documento=? FOR UPDATE',[e,dados.documento]);
    if(duplicado.length){await conn.rollback();return res.status(409).json({erro:duplicado[0].ativo?'Já existe cliente com este documento. Confira a identidade e vincule a ficha existente.':'Este documento pertence a um cliente desativado. Revise e reative a ficha em Clientes antes de vincular.'});}
    const [novo]=await conn.execute<any>('INSERT INTO clientes(escritorio_id,tipo,nome,documento,email,telefone) VALUES(?,?,?,?,?,?)',[e,dados.tipo,origem[0].nome,dados.documento,origem[0].email,dados.telefone]);
    clienteId=Number(novo.insertId);
    await conn.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',[e,sessao(req).id,'CRIAR','clientes',clienteId,JSON.stringify({solicitacaoId:id})]);
   }
   if(!clienteId){await conn.rollback();return res.status(400).json({erro:'Selecione a ficha existente ou escolha criar o cadastro do cliente'});}
   // Pedidos legados de cliente seguem a ordem cliente antes de conta,
   // igual à ativação do portal, à conversão de perfil e à desativação.
   const [cl]=await conn.execute<any[]>('SELECT id FROM clientes WHERE id=? AND escritorio_id=? AND ativo=1 FOR UPDATE',[clienteId,e]);
   if(!cl.length){await conn.rollback();return res.status(400).json({erro:'Cliente não encontrado neste escritório'});}
  }else if(d.decisao==='APROVAR'&&(d.criarCliente||clienteId)){
   await conn.rollback();return res.status(400).json({erro:'Vinculação de cliente não se aplica a funcionários'});
  }
  const [r]=await conn.execute<any[]>(`SELECT s.id,s.tipo,s.status,s.dados_cliente,u.id usuario_id,u.email,u.nome,u.ativo,u.email_verificado_em
   FROM solicitacoes_acesso s JOIN usuarios u ON u.id=s.usuario_id AND u.escritorio_id=s.escritorio_id
   WHERE s.id=? AND s.escritorio_id=? FOR UPDATE`,[id,e]);
  if(!r.length){await conn.rollback();return res.status(404).json({erro:'Solicitação não encontrada'});}
  if(r[0].status!=='PENDENTE'){await conn.rollback();return res.status(409).json({erro:'Solicitação já analisada'});}
  nome=r[0].nome;destino=r[0].email;
  if(d.decisao==='APROVAR'){
   if(r[0].tipo==='CLIENTE'){
    // Um cadastro jurídico não pode ser assumido por outro e-mail sem revisão explícita.
    const [vinculado]=await conn.execute<any[]>('SELECT id FROM usuarios WHERE escritorio_id=? AND cliente_id=? AND id<>? AND ativo=1 LIMIT 1 FOR UPDATE',[e,clienteId,r[0].usuario_id]);
    if(vinculado.length){await conn.rollback();return res.status(409).json({erro:'Este cliente já possui uma conta ativa no portal'});}
   }else{
    if(!d.papel){await conn.rollback();return res.status(400).json({erro:'Selecione o perfil do funcionário'});}
    const [p]=await conn.execute<any[]>(`SELECT p.max_usuarios FROM assinaturas a JOIN planos p ON p.id=a.plano_id
      WHERE a.escritorio_id=? ORDER BY a.id DESC LIMIT 1`,[e]);
    const [c]=await conn.execute<any[]>("SELECT COUNT(*) total FROM usuarios WHERE escritorio_id=? AND ativo=1 AND papel<>'CLIENTE'",[e]);
    if(!p.length||(limiteFuncionariosAtivo()&&Number(c[0].total)>=Number(p[0].max_usuarios))){await conn.rollback();return res.status(409).json({erro:'Limite de funcionários do plano atingido'});}
   }
   await conn.execute(`UPDATE usuarios SET ativo=1,papel=?,cliente_id=?,sessao_versao=sessao_versao+1
     WHERE id=? AND escritorio_id=?`,[r[0].tipo==='CLIENTE'?'CLIENTE':d.papel,r[0].tipo==='CLIENTE'?clienteId:null,r[0].usuario_id,e]);
   clienteConfirmado=r[0].tipo==='CLIENTE'&&Boolean(r[0].email_verificado_em);
   if(!r[0].email_verificado_em){
    token=criarToken();
    await conn.execute('INSERT INTO verificacoes_email(usuario_id,token_hash,expira_em) VALUES(?,?,DATE_ADD(NOW(),INTERVAL 24 HOUR))',[r[0].usuario_id,hashToken(token)]);
   }
  }
  await conn.execute("UPDATE solicitacoes_acesso SET status=?,decidido_em=NOW(),decidido_por=? WHERE id=? AND escritorio_id=?",[d.decisao==='APROVAR'?'APROVADO':'RECUSADO',sessao(req).id,id,e]);
  await conn.execute('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES(?,?,?,?,?,?)',
   [e,sessao(req).id,d.decisao==='APROVAR'?'APROVAR_ACESSO':'RECUSAR_ACESSO','usuarios',r[0].usuario_id,JSON.stringify({tipo:r[0].tipo,papel:d.papel||'CLIENTE',clienteId:clienteId||null,criouCliente:d.decisao==='APROVAR'&&Boolean(d.criarCliente)})]);
  await conn.commit();
 }catch(err){await conn.rollback();throw err;}finally{conn.release();}
 if(d.decisao==='RECUSAR')return res.json({mensagem:'Solicitação recusada. O acesso permanece bloqueado.'});
 try{
  if(clienteConfirmado){
   if(emailConfigurado())await enviarTexto(destino!,'Seu acesso ao Portal do Cliente foi aprovado',`Olá, ${nome}!\n\nO escritório aprovou seu cadastro. Entre com seu e-mail e a senha que você criou: ${urlPublica()}/login.html`);
   return res.json({mensagem:`Acesso de ${nome} aprovado. O cliente já pode entrar com o e-mail e a senha que criou.`});
  }
  const linkDev=await enviarConfirmacao(destino!,token!);
  return res.json({mensagem:`Acesso de ${nome} aprovado. ${linkDev?'Copie o link de confirmação para o usuário.':'E-mail de confirmação enviado.'}`, ...(linkDev?{linkDev}:{}),...campoAvisoEndereco()});
 }catch(err){
  const diagnostico=diagnosticarErroEmail(err);
  console.error('[EMAIL APROVACAO]',diagnostico.registro);
  if(clienteConfirmado)return res.json({mensagem:'Acesso aprovado. O cliente já pode entrar.',aviso:`Acesso aprovado; não foi possível enviar o aviso por e-mail. Avise o cliente para entrar com a senha que criou. ${diagnostico.mensagem}`,codigo:diagnostico.codigo});
  return res.json({aviso:`Acesso aprovado; ${diagnostico.mensagem} Depois use Reenviar confirmação.`,codigo:diagnostico.codigo,mensagem:'Acesso aprovado; e-mail pendente de envio.'});
 }
}));

router.post('/:id/reenviar',asyncRoute(async(req,res)=>{
 const id=Number(req.params.id);
 if(!Number.isSafeInteger(id)||id<=0)return res.status(400).json({erro:'Solicitação inválida'});
 if(process.env.NODE_ENV==='production'&&!emailConfigurado())return res.status(503).json({erro:'Envio de e-mail não configurado'});
 const e=sessao(req).escritorioId;
 const c=await pool.getConnection();let email:string|undefined,token:string|undefined;
 try{
  await c.beginTransaction();
  const [r]=await c.execute<any[]>(`SELECT u.id,u.email,u.email_verificado_em,s.status FROM solicitacoes_acesso s
    JOIN usuarios u ON u.id=s.usuario_id AND u.escritorio_id=s.escritorio_id
    WHERE s.id=? AND s.escritorio_id=? FOR UPDATE`,[id,e]);
  if(!r.length||r[0].status!=='APROVADO'){await c.rollback();return res.status(404).json({erro:'Cadastro aprovado não encontrado'});}
  if(r[0].email_verificado_em){await c.rollback();return res.status(409).json({erro:'E-mail já confirmado'});}
  email=r[0].email;token=criarToken();
  await c.execute('UPDATE verificacoes_email SET usado_em=NOW() WHERE usuario_id=? AND usado_em IS NULL',[r[0].id]);
  await c.execute('INSERT INTO verificacoes_email(usuario_id,token_hash,expira_em) VALUES(?,?,DATE_ADD(NOW(),INTERVAL 24 HOUR))',[r[0].id,hashToken(token)]);
  await c.commit();
 }catch(err){await c.rollback();throw err;}finally{c.release();}
 try{
  const linkDev=await enviarConfirmacao(email!,token!);
  res.json({mensagem:linkDev?'Link de confirmação gerado. Envie ao usuário.':'E-mail reenviado.',...(linkDev?{linkDev}:{}),...campoAvisoEndereco()});
 }catch(err){const diagnostico=diagnosticarErroEmail(err);console.error('[EMAIL REENVIO]',diagnostico.registro);res.status(502).json({erro:diagnostico.mensagem,codigo:diagnostico.codigo});}
}));

export default router;
