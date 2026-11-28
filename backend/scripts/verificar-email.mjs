import nodemailer from 'nodemailer';
import './lib/ambiente.mjs';

// Verifica conexão/autenticação; nunca envia mensagem nem imprime credenciais.
const pendentes=['EMAIL_FROM','SMTP_HOST','SMTP_USER','SMTP_PASSWORD'].filter(nome=>!process.env[nome]?.trim());
if(pendentes.length){
  console.log('PENDENTE:',pendentes.join(', '));
  console.log('Preencha os campos em backend/.env. Para Gmail, SMTP_PASSWORD recebe a senha de app do Google, sem espaços.');
  process.exitCode=1;
}else{
  const porta=Number(process.env.SMTP_PORT||465);
  if(!Number.isInteger(porta)||porta<1||porta>65535)throw Error('SMTP_PORT inválida.');
  const gmail=process.env.SMTP_HOST?.toLowerCase()==='smtp.gmail.com';
  if(gmail&&!/^[A-Za-z0-9]{16}$/.test(process.env.SMTP_PASSWORD||'')){
    console.log('PENDENTE: para Gmail, salve a senha de app com 16 caracteres, sem os espaços de separação.');
    process.exitCode=1;
  }else{
    const transporte=nodemailer.createTransport({host:process.env.SMTP_HOST,port:porta,secure:porta===465,
      requireTLS:porta!==465,
      auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD},
      connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000});
    try{
      await transporte.verify();
      console.log('OK: conexão SMTP e autenticação aceitas. Nenhum e-mail foi enviado.');
      console.log('Reinicie npm run dev e solicite o link na página Confirmar e-mail.');
    }catch(error){
      const dicas={EAUTH:'O Gmail recusou a autenticação. Confira o endereço e a senha de app; a senha comum da conta não serve para esta configuração.',
        ECONNECTION:'Não foi possível conectar ao servidor SMTP.',ESOCKET:'A conexão SMTP/TLS falhou.',ETIMEDOUT:'O servidor SMTP não respondeu no prazo.',EDNS:'O nome do servidor SMTP não pôde ser localizado.'};
      console.log('FALHA SMTP:',error.code||'CONEXAO_NAO_CONFIRMADA',error.responseCode?`(resposta ${error.responseCode})`:'');
      console.log(dicas[error.code]||'Confira rede, servidor, porta e credenciais.');
      process.exitCode=1;
    }finally{transporte.close();}
  }
}
