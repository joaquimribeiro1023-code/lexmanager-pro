function documentoCadastroValido(tipo,valor){
 const doc=String(valor).trim().toUpperCase().replace(/[.\-/\s]/g,'');
 if(tipo==='PF'){
  if(!/^\d{11}$/.test(doc)||/^([0-9])\1{10}$/.test(doc))return false;
  const digito=(base,peso)=>{let soma=0;for(let i=0;i<base.length;i++)soma+=Number(base[i])*(peso-i);const resto=(soma*10)%11;return resto===10?0:resto;};
  return digito(doc.slice(0,9),10)===Number(doc[9])&&digito(doc.slice(0,10),11)===Number(doc[10]);
 }
 if(!/^[A-Z0-9]{12}\d{2}$/.test(doc)||/^([A-Z0-9])\1{11}\d{2}$/.test(doc))return false;
 const digito=(base,pesos)=>{const soma=[...base].reduce((total,ch,i)=>total+(ch.charCodeAt(0)-48)*pesos[i],0);const resto=soma%11;return String(resto<2?0:11-resto);};
 const primeiro=digito(doc.slice(0,12),[5,4,3,2,9,8,7,6,5,4,3,2]);
 return doc.slice(-2)===primeiro+digito(doc.slice(0,12)+primeiro,[6,5,4,3,2,9,8,7,6,5,4,3,2]);
}
function tokenCadastroDoLink(valor){
 const texto=String(valor||'').trim();if(/^[a-f0-9]{64}$/.test(texto))return texto;
 try{const url=new URL(texto,location.href);return new URLSearchParams(url.hash.slice(1)).get('escritorio')||url.searchParams.get('escritorio')||'';}catch{return '';}
}
document.addEventListener('DOMContentLoaded',async()=>{
 const form=document.getElementById('form-cadastro-cliente'),entrada=document.getElementById('form-link-escritorio');
 const aviso=document.getElementById('cadastro-escritorio'),mensagem=document.getElementById('cadastro-cliente-mensagem');
 const repetir=document.getElementById('cadastro-verificar-novamente'),botao=form.querySelector('[type="submit"]');
 let token=tokenCadastroDoLink(location.href),validado=false,enviando=false;
 botao.disabled=true;
 const verificar=async()=>{
  validado=false;botao.disabled=true;form.hidden=true;repetir.hidden=true;repetir.disabled=true;mensagem.textContent='';mensagem.className='error-line';
  if(!/^[a-f0-9]{64}$/.test(token)){
   aviso.textContent='Para começar, use o link de cadastro do escritório.';entrada.hidden=false;repetir.disabled=false;return;
  }
  aviso.textContent='Verificando o link do escritório...';entrada.hidden=true;
  try{
   const r=await api('/auth/cadastro-cliente/verificar',{method:'POST',body:{token}});
   aviso.textContent='Cadastro para '+r.escritorio.nome+'. Confira se este é o escritório responsável pelo seu atendimento.';
   validado=true;form.hidden=false;botao.disabled=false;
  }catch(err){
   aviso.textContent=err.message;
   if(err.status===400||err.status===410){entrada.hidden=false;aviso.textContent+=' Peça um link atualizado ao escritório.';}
   else repetir.hidden=false;
  }finally{repetir.disabled=false;}
 };
 repetir.onclick=verificar;
 entrada.onsubmit=async ev=>{
  ev.preventDefault();const btn=entrada.querySelector('[type="submit"]');if(btn.disabled)return;btn.disabled=true;
  try{
   token=tokenCadastroDoLink(entrada.elements.link.value);
   if(!/^[a-f0-9]{64}$/.test(token)){mensagem.textContent='Cole o link completo de cadastro fornecido pelo escritório.';return;}
   history.replaceState(null,'','cadastro-cliente.html#escritorio='+token);await verificar();
  }finally{btn.disabled=false;}
 };
 const atualizarDocumento=()=>{
  const pj=form.elements.tipo.value==='PJ';document.getElementById('documento-label').textContent=pj?'CNPJ':'CPF';
  form.elements.documento.inputMode=pj?'text':'numeric';form.elements.documento.placeholder=pj?'00.000.000/0000-00':'000.000.000-00';
 };
 form.elements.tipo.onchange=atualizarDocumento;atualizarDocumento();
 form.onsubmit=async ev=>{
  ev.preventDefault();if(!validado||enviando||botao.disabled)return;
  enviando=true;botao.disabled=true;mensagem.textContent='';mensagem.className='error-line';
  try{
   const dados={token,nome:form.elements.nome.value.trim(),email:form.elements.email.value.trim(),senha:form.elements.senha.value,tipo:form.elements.tipo.value,documento:form.elements.documento.value.trim().toUpperCase(),telefone:form.elements.telefone.value.trim(),aceiteTermos:form.elements.aceiteTermos.checked};
   if(!documentoCadastroValido(dados.tipo,dados.documento))throw Error(dados.tipo==='PF'?'Confira o CPF informado.':'Confira o CNPJ informado.');
   if(dados.senha!==form.elements.confirmarSenha.value)throw Error('As senhas não coincidem.');
   if(dados.senha.length<12)throw Error('A senha precisa ter pelo menos 12 caracteres.');
   if(!dados.aceiteTermos)throw Error('Aceite os Termos de Uso e a Política de Privacidade para continuar.');
   const r=await api('/auth/cadastro-cliente',{method:'POST',body:dados});
   mensagem.textContent=r.mensagem;mensagem.className='notice';form.reset();form.hidden=true;validado=false;
   document.getElementById('cadastro-cliente-concluido').hidden=false;
   document.getElementById('cadastro-confirmar-email').href='verificar-email.html#email='+encodeURIComponent(dados.email);
   if(r.linkDev){
    const local=document.getElementById('cadastro-cliente-link-local');local.hidden=false;local.textContent='Modo local: nenhum e-mail foi enviado. ';
    const link=document.createElement('a');link.href=r.linkDev;link.textContent='Confirmar e-mail no ambiente local';local.append(link);
   }
  }catch(err){mensagem.textContent=err.message;if(err.status===410){validado=false;form.hidden=true;entrada.hidden=false;aviso.textContent='Este link não está mais disponível. Peça um novo link ao escritório.';}}
  finally{enviando=false;botao.disabled=!validado;}
 };
 await verificar();
});
