document.addEventListener('DOMContentLoaded',()=>{
 const form=document.getElementById('form-solicitacao');
 const msg=document.getElementById('solicitacao-mensagem');
 const token=new URLSearchParams(location.hash.slice(1)).get('token');
 if(!token||!/^[a-f0-9]{64}$/.test(token)){
  form.hidden=true;msg.textContent='Este cadastro exige um link individual do escritório. Peça um novo link ao administrador.';return;
 }
 // O token fica só em memória: some da barra e do histórico assim que é lido.
 history.replaceState(null,'','solicitar-acesso.html');
 form.onsubmit=async ev=>{
  ev.preventDefault();const btn=form.querySelector('[type="submit"]');btn.disabled=true;msg.textContent='';
  try{
   const dados={token,nome:form.elements.nome.value.trim(),email:form.elements.email.value.trim(),senha:form.elements.senha.value};
   if(dados.senha!==form.elements.confirme.value)throw Error('As senhas não coincidem.');
   const r=await api('/auth/solicitar-acesso',{method:'POST',body:dados});
   msg.textContent=r.mensagem;msg.style.color='#16734a';form.querySelectorAll('input').forEach(i=>i.disabled=true);
   btn.textContent='Solicitação recebida';
   history.replaceState(null,'','solicitar-acesso.html');
  }catch(err){msg.textContent=err.message;btn.disabled=false;}
 };
});
