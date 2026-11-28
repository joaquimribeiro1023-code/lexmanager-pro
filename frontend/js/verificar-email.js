document.addEventListener('DOMContentLoaded',async()=>{
 const form=document.getElementById('reenviar-form');
 const botao=form.querySelector('button[type="submit"]');
 const mensagem=document.getElementById('reenviar-mensagem');
 let verificandoToken=true;botao.disabled=true;
 form.onsubmit=async event=>{
  event.preventDefault();if(verificandoToken||botao.disabled)return;
  botao.disabled=true;mensagem.textContent='';
  try{
   const resposta=await api('/auth/reenviar-confirmacao',{method:'POST',body:{email:form.elements.email.value.trim()}});
   mensagem.textContent=resposta.mensagem;
   const campoEmailCodigo=document.getElementById('codigo-email');
   if(campoEmailCodigo&&!campoEmailCodigo.value)campoEmailCodigo.value=form.elements.email.value.trim();
   if(resposta.codigoDev){
    mensagem.textContent=`Modo local: nenhum e-mail foi enviado. Código de teste: ${resposta.codigoDev}`;
   }else if(resposta.linkDev){
    mensagem.textContent='Modo local: nenhum e-mail foi enviado. Use o link abaixo para concluir a ativação durante os testes.';
    const link=document.createElement('a');link.href=resposta.linkDev;link.textContent='Abrir link de acesso (ambiente local)';
    mensagem.append(document.createElement('br'),link);
   }
  }catch(e){mensagem.textContent=e.message;}
  finally{botao.disabled=false;}
 };
 const fragmento=new URLSearchParams(location.hash.slice(1));
 const emailRecebido=fragmento.get('email');
 const veioDoCadastro=fragmento.get('modo')==='codigo';
 const token=fragmento.get('token')||new URLSearchParams(location.search).get('token');
 // Código de 6 dígitos (dono do escritório): confirma sem sair da página.
 const formCodigo=document.getElementById('codigo-form');
 const msgCodigo=document.getElementById('codigo-mensagem');
 if(formCodigo){
  if(emailRecebido)formCodigo.elements.email.value=emailRecebido.slice(0,191);
  formCodigo.onsubmit=async event=>{
   event.preventDefault();const b=formCodigo.querySelector('button[type="submit"]');
   if(b.disabled)return;b.disabled=true;msgCodigo.textContent='';msgCodigo.style.color='';
   try{
    const r=await api('/auth/confirmar-codigo',{method:'POST',body:{email:formCodigo.elements.email.value.trim(),codigo:formCodigo.elements.codigo.value.trim()}});
    msgCodigo.textContent=r.mensagem;msgCodigo.style.color='#16734a';
    formCodigo.querySelectorAll('input,button').forEach(x=>{x.disabled=true;});
    const reenvio=document.getElementById('confirmacao-reenvio');if(reenvio)reenvio.hidden=true;
    const login=document.getElementById('confirmacao-login');if(login)login.textContent='Ir para o login →';
    document.getElementById('confirmacao').textContent='Tudo pronto: seu escritório está liberado.';
    return;
   }catch(e){msgCodigo.textContent=e.message;formCodigo.elements.codigo.select?.();}
   b.disabled=false;
  };
 }
 if(emailRecebido){
  form.elements.email.value=emailRecebido.slice(0,191);
  history.replaceState(null,'',location.pathname);
 }
 if(token)history.replaceState(null,'','verificar-email.html');
 const el=document.getElementById('confirmacao');
 if(veioDoCadastro){
  el.textContent=`Enviamos um código de 6 dígitos para ${emailRecebido||'o seu e-mail'}. Digite-o abaixo para liberar o acesso. Confira também a caixa de spam.`;
  const campo=formCodigo?.elements.codigo;if(campo)setTimeout(()=>campo.focus(),0);
 }else if(!/^[a-f0-9]{64}$/.test(token||'')){
  el.textContent='Digite o código recebido por e-mail ou abra o link de confirmação. Se não recebeu, solicite outro abaixo.';
 }else{
  const secaoCodigo=document.getElementById('confirmacao-codigo');if(secaoCodigo)secaoCodigo.hidden=true;
  try{
   const r=await api('/auth/verificar-email',{method:'POST',body:{token}});
   el.textContent=r.mensagem;
   const reenvio=document.getElementById('confirmacao-reenvio');if(reenvio)reenvio.hidden=true;
   const login=document.getElementById('confirmacao-login');if(login)login.textContent=r.aguardandoAprovacao?'Voltar ao login (acesso após aprovação)':'Ir para o login';
   history.replaceState(null,'','verificar-email.html');
  }catch(e){el.textContent=e.message;}
 }

 verificandoToken=false;botao.disabled=false;
});
