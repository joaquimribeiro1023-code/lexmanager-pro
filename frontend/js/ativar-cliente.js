document.addEventListener('DOMContentLoaded',async()=>{
 const form=document.getElementById('ativacao');
 const aviso=document.getElementById('ativacao-aviso');
 const erro=document.getElementById('erro');
 const repetir=document.getElementById('ativacao-tentar-novamente');
 // Links antigos continuam válidos; novos convites usam o fragmento privado.
 const token=new URLSearchParams(location.hash.slice(1)).get('token')||new URLSearchParams(location.search).get('token')||'';
 history.replaceState(null,'','ativar-cliente.html');
 form.hidden=true;
 if(!/^[a-f0-9]{64}$/.test(token)){
  aviso.textContent='Link inválido. Peça ao escritório que envie um novo convite para o portal.';
  return;
 }
 const verificar=async()=>{
  repetir.hidden=true;repetir.disabled=true;aviso.textContent='Verificando seu convite...';erro.textContent='';
  try{
   await api('/portal/convite/verificar',{method:'POST',body:{token}});
   aviso.textContent='Convite válido. Crie sua senha para confirmar seu e-mail e entrar no portal do cliente.';
   form.hidden=false;
  }catch(falha){
   form.hidden=true;aviso.textContent=falha.message;
   repetir.hidden=falha.status===410||falha.status===400;
  }finally{repetir.disabled=false;}
 };
 repetir.onclick=verificar;
 form.onsubmit=async evento=>{
  evento.preventDefault();const botao=form.querySelector('button[type="submit"]');
  botao.disabled=true;erro.textContent='';
  try{
   const senha=document.getElementById('senha').value;
   if(senha!==document.getElementById('confirmar').value)throw Error('As senhas não coincidem.');
   const resposta=await api('/portal/ativar',{method:'POST',body:{token,nome:document.getElementById('nome').value.trim(),senha}});
   if(resposta.usuario?.papel!=='CLIENTE')throw Error('Não foi possível confirmar a ativação. Tente entrar pela página de login.');
   sessionStorage.setItem(STORAGE_USER,JSON.stringify(resposta.usuario));
   form.reset();location.replace('portal.html');
  }catch(falha){
   erro.textContent=falha.message;
   if(falha.status===410){form.hidden=true;aviso.textContent='Este convite não está mais disponível. Peça ao escritório que envie um novo.';}
  }finally{botao.disabled=false;}
 };
 await verificar();
});
