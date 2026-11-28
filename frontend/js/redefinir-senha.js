document.addEventListener('DOMContentLoaded',async()=>{
 const aviso=document.getElementById('redefinir-aviso');
 const form=document.getElementById('redefinir-form');
 const mensagem=document.getElementById('redefinir-mensagem');
 // O token vem no fragmento (#token=...), que não é enviado ao servidor em requisições de página.
 // convite=1 marca o convite de colaborador: mesma tela, com texto de boas-vindas.
 const params=new URLSearchParams(location.hash.replace(/^#/,''));
 const token=params.get('token');
 const convite=params.get('convite')==='1';
 // Remove o token da barra de endereço assim que for lido.
 history.replaceState(null,'','redefinir-senha.html');
 const titulo=document.getElementById('redefinir-titulo');
 const botao=form.querySelector('button[type="submit"]');
 const tentarNovamente=document.getElementById('convite-tentar-novamente');
 if(convite){
  document.title='Criar senha — LexManager';
  titulo.textContent='Criar sua senha';
  botao.textContent='Criar senha e ativar acesso';
 }
 // Sem link: é o pedido de recuperação (antiga tela esqueci-senha.html).
 if(!token&&!convite){pedirRecuperacao(titulo,aviso,mensagem);return;}
 if(!/^[a-f0-9]{64}$/.test(token||'')){
  if(!convite)mostrarPedirOutro();
  aviso.textContent=convite?'Link inválido ou expirado. Peça ao administrador do escritório que reenvie o convite.':'Link inválido. Solicite uma nova recuperação de senha.';
  return;
 }
 const verificarConvite=async()=>{
  if(tentarNovamente){tentarNovamente.hidden=true;tentarNovamente.disabled=true;}
  aviso.textContent='Verificando seu convite...';
  try{
   await api('/auth/convite/verificar',{method:'POST',body:{token}});
   aviso.textContent='Convite válido. Crie sua senha para confirmar o e-mail e ativar o acesso ao escritório.';
   form.hidden=false;
  }catch(erro){
   form.hidden=true;aviso.textContent=erro.message;
   if(tentarNovamente)tentarNovamente.hidden=erro.status===410||erro.status===400;
  }finally{if(tentarNovamente)tentarNovamente.disabled=false;}
 };
 if(tentarNovamente)tentarNovamente.onclick=verificarConvite;
 form.onsubmit=async event=>{
  event.preventDefault();
  const novaSenha=form.elements.novaSenha.value;
  if(novaSenha!==form.elements.confirma.value){mensagem.textContent='As senhas não coincidem.';return;}
  botao.disabled=true;mensagem.textContent='';
  try{
   const resposta=await api('/auth/redefinir-senha',{method:'POST',body:{token,novaSenha}});
   form.hidden=true;aviso.textContent='';
   mensagem.textContent=resposta.mensagem;
  }catch(e){mensagem.textContent=e.message;if(e.status===410){form.hidden=true;if(!convite)mostrarPedirOutro();aviso.textContent=convite?'Este convite não está mais disponível. Peça ao administrador que envie um novo.':'Solicite uma nova recuperação de senha.';}}
  finally{botao.disabled=false;}
 };
 if(convite)await verificarConvite();
 else{aviso.textContent='Escolha uma nova senha para sua conta.';form.hidden=false;}
});

function mostrarPedirOutro(){const link=document.getElementById('pedir-outro-link');if(link)link.hidden=false;}
function pedirRecuperacao(titulo,aviso,mensagem){
 const pedido=document.getElementById('esqueci-form');
 document.title='Recuperar senha — LexManager';titulo.textContent='Recuperar senha';
 aviso.textContent='Informe o e-mail da sua conta. Se ele estiver cadastrado e confirmado, enviaremos um link válido por 1 hora.';
 pedido.hidden=false;
 pedido.onsubmit=async event=>{
  event.preventDefault();
  const botao=pedido.querySelector('button[type="submit"]');
  botao.disabled=true;mensagem.textContent='';
  try{
   const resposta=await api('/auth/esqueci-senha',{method:'POST',body:{email:pedido.elements.email.value.trim()}});
   mensagem.textContent=resposta.mensagem;
   // Link de desenvolvimento só é devolvido ao computador local (ver linkDevPermitido no servidor).
   if(resposta.linkDev){
    const link=document.createElement('a');link.href=resposta.linkDev;link.textContent='Abrir link de redefinição (ambiente local)';
    mensagem.append(document.createElement('br'),link);
   }
  }catch(e){mensagem.textContent=e.message;}
  finally{botao.disabled=false;}
 };
}
