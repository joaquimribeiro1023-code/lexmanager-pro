import {randomBytes,createHash} from 'node:crypto';
import nodemailer from 'nodemailer';
import {origemPublica} from '../config/ambiente.js';

export const criarToken=()=>randomBytes(32).toString('hex');
export const hashToken=(token:string)=>createHash('sha256').update(token).digest('hex');

export function emailConfigurado(){
 return Boolean(process.env.EMAIL_FROM && (
  process.env.RESEND_API_KEY ||
  (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD)
 ));
}

export function urlPublica(){
 return origemPublica();
}

// Entrega a mensagem pelo SMTP ou pelo Resend (exige emailConfigurado()).
async function despachar(destino:string,assunto:string,mensagem:string){
 if(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD){
  const porta=Number(process.env.SMTP_PORT || 465);
  const transporte=nodemailer.createTransport({
   host:process.env.SMTP_HOST,port:porta,secure:porta===465,
   // Toda conexão sem TLS implícito precisa concluir STARTTLS antes de AUTH/DATA.
   requireTLS:porta!==465,
   auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD},
   connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000
  });
  try{await transporte.sendMail({from:process.env.EMAIL_FROM,to:destino,subject:assunto,text:mensagem});}
  finally{transporte.close();}
  return;
 }
 const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),10000);
 try{
  const response=await fetch('https://api.resend.com/emails',{
   method:'POST',headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json'},
   signal:controller.signal,
   body:JSON.stringify({from:process.env.EMAIL_FROM,to:[destino],subject:assunto,text:mensagem})
  });
  if(!response.ok)throw new Error('Falha no serviço de envio de e-mail');
 }finally{clearTimeout(timeout);}
}

// Envia pelo SMTP ou pelo Resend, ou entrega o link ao administrador para testes locais.
// Links de acesso e confirmação nunca são exibidos em logs nem enviados como respostas públicas.
async function enviarLinkPrivado(destino:string,assunto:string,mensagem:string,link:string){
 if(!emailConfigurado()){
  if(process.env.NODE_ENV==='production') throw new Error('Envio de e-mail não configurado');
  return link;
 }
 await despachar(destino,assunto,mensagem);
 return undefined;
}

// Mensagem de texto simples (avisos automáticos). Nunca devolve link: exige e-mail configurado.
export async function enviarTexto(destino:string,assunto:string,mensagem:string){
 if(!emailConfigurado()) throw new Error('Envio de e-mail não configurado');
 await despachar(destino,assunto,mensagem);
}

export async function enviarConfirmacao(email:string,token:string,aguardandoAprovacao=false){
 const link=`${urlPublica()}/verificar-email.html#token=${token}`;
 const assunto='Confirme seu acesso ao LexManager';
 const mensagem=aguardandoAprovacao
  ?`Recebemos sua solicitação de acesso ao Portal do Cliente. Confirme seu e-mail neste link (válido por 24 horas): ${link}\n\nDepois da confirmação, o escritório precisa analisar e aprovar seu cadastro antes de liberar o acesso. Se você não fez esta solicitação, ignore esta mensagem.`
  :`Seu acesso ao LexManager foi autorizado. Para confirmar o e-mail e liberar o login, use este link (válido por 24 horas): ${link}`;
 return enviarLinkPrivado(email,assunto,mensagem,link);
}

// Cadastro do escritório: código de 6 dígitos digitado na própria tela (sem link). No ambiente local
// sem provedor configurado, devolve o código para o chamador exibir só ao próprio computador.
export async function enviarCodigoConfirmacao(email:string,codigo:string,nomeEscritorio:string){
 const assunto='Código de confirmação — LexManager';
 const mensagem=`Para confirmar o e-mail e liberar o acesso ao escritório ${nomeEscritorio} no LexManager, digite este código na tela de cadastro:\n\n${codigo}\n\n`+
  'Ele vale por 10 minutos e só pode ser usado uma vez. Se não foi você quem criou esta conta, ignore esta mensagem.';
 return enviarLinkPrivado(email,assunto,mensagem,codigo);
}

// Usado em POST /api/v1/portal/admin/convites.
// O destinatário recebe link de ativação do portal, não link de confirmação de cadastro.
// Recuperação de senha: link de uso único, válido por 1 hora, enviado somente ao e-mail cadastrado.
export async function enviarRecuperacaoSenha(email:string,token:string){
 const link=`${urlPublica()}/redefinir-senha.html#token=${token}`;
 const assunto='Redefinição de senha - LexManager';
 const mensagem=`Recebemos um pedido para redefinir sua senha do LexManager. Use este link em até 1 hora: ${link}\n\nSe você não fez este pedido, ignore esta mensagem; sua senha atual continua válida.`;
 return enviarLinkPrivado(email,assunto,mensagem,link);
}

// Link de desenvolvimento só aparece para o próprio computador do desenvolvedor.
// Nunca é devolvido a visitantes anônimos nem registrado em logs.
export function linkDevPermitido(enderecoRemoto:string){
 return process.env.NODE_ENV==='development' && ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(enderecoRemoto);
}

// Convite de colaborador: ele mesmo cria a senha pelo link (uso único, 48 horas). O administrador nunca a conhece.
export async function enviarConviteEquipe(email:string,token:string,nome:string,nomeEscritorio:string){
 const link=`${urlPublica()}/redefinir-senha.html#token=${token}&convite=1`;
 const assunto='Convite para acessar o LexManager';
 const mensagem=`Olá, ${nome}!\n\nO escritório ${nomeEscritorio} convidou você para acessar o LexManager.\n\nCrie sua senha neste link (vale por 48 horas e só pode ser usado uma vez): ${link}\n\nSe você não esperava este convite, ignore esta mensagem.`;
 return enviarLinkPrivado(email,assunto,mensagem,link);
}

export async function enviarConviteCliente(email:string,token:string,nomeCliente:string,nomeEscritorio:string){
 const link=`${urlPublica()}/ativar-cliente.html#token=${token}`;
 const assunto='Convite para acessar o Portal do Cliente - LexManager';
 const mensagem=`Olá, ${nomeCliente}!\n\nO escritório ${nomeEscritorio} convidou você para ativar seu acesso ao Portal do Cliente do LexManager.\n\nEste convite vale por 48 horas e pode ser usado apenas uma vez.\n\nAcesse: ${link}\n\nSe você não esperava esse convite, ignore esta mensagem.`;
 return enviarLinkPrivado(email,assunto,mensagem,link);
}
