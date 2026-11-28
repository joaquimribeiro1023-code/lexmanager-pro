export function diagnosticarErroEmail(erro: unknown) {
  const item=(erro&&typeof erro==='object'?erro:{}) as {code?:unknown;responseCode?:unknown;command?:unknown};
  const conhecidos=['EAUTH','EDNS','ECONNECTION','ESOCKET','ETIMEDOUT','ETLS','EENVELOPE','EMESSAGE'];
  const origem=typeof item.code==='string'&&conhecidos.includes(item.code)?item.code:'EMAIL_ENVIO_FALHOU';
  const resposta=typeof item.responseCode==='number'&&Number.isInteger(item.responseCode)&&item.responseCode>=100&&item.responseCode<=599?item.responseCode:undefined;
  const primeiro=typeof item.command==='string'?item.command.split(/\s/)[0].toUpperCase():'';
  const etapa=['AUTH','CONN','EHLO','HELO','STARTTLS','MAIL','RCPT','DATA'].includes(primeiro)?primeiro:undefined;
  const mensagens:Record<string,string>={
    EAUTH:'O provedor de e-mail recusou a autenticação. Confira a conta remetente e sua senha de app, depois reinicie o servidor.',
    EDNS:'Não foi possível localizar o servidor de e-mail. Confira a conexão com a internet e o servidor configurado.',
    ECONNECTION:'Não foi possível conectar ao serviço de e-mail. Confira a rede e tente novamente.',
    ESOCKET:'A conexão segura com o serviço de e-mail falhou. Confira a rede e a configuração de envio.',
    ETLS:'A conexão segura com o serviço de e-mail falhou. Confira a configuração de envio.',
    ETIMEDOUT:'O serviço de e-mail demorou para responder. Tente novamente.',
    EENVELOPE:'O serviço de e-mail recusou o remetente ou o destinatário. Confira os endereços cadastrados.',
    EMESSAGE:'O serviço de e-mail recusou a mensagem. Solicite a conferência do serviço de envio.'
  };
  return {mensagem:mensagens[origem]||'Não foi possível enviar o e-mail. Solicite a conferência do serviço de envio.',
    codigo:origem==='EMAIL_ENVIO_FALHOU'?origem:`EMAIL_${origem.slice(1)}`,
    registro:{codigo:origem,...(resposta?{resposta}:{}),...(etapa?{etapa}:{})}};
}
