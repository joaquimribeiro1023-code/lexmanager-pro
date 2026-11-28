document.addEventListener('DOMContentLoaded',async()=>{
 const login=document.getElementById('form-login');const signup=document.getElementById('form-cadastro');const form=login||signup;
 if(!form)return;
 // Nome do escritório digitado no fim da página inicial (guardado só nesta aba).
 if(signup&&signup.elements.nomeEscritorio){try{const nome=sessionStorage.getItem('lex_nome_escritorio');if(nome&&!signup.elements.nomeEscritorio.value)signup.elements.nomeEscritorio.value=nome.slice(0,180);sessionStorage.removeItem('lex_nome_escritorio');}catch{}}
 const msg=document.getElementById(login?'login-erro':'cadastro-erro');
 const botaoEntrar=form.querySelector('button[type="submit"]');
 const painelSessao=document.getElementById('login-sessao-atual');
 const continuar=document.getElementById('login-continuar');
 const trocarConta=document.getElementById('login-outra-conta');
 const erroSessao=document.getElementById('login-sessao-erro');
 let conferindoSessao=true;
 botaoEntrar.disabled=true;
 const confirmarEmail=document.getElementById('login-confirmar-email');
 if(login&&confirmarEmail)confirmarEmail.addEventListener('click',()=>{
  const email=form.elements.email.value.trim();
  confirmarEmail.href='verificar-email.html'+(email?'#email='+encodeURIComponent(email):'');
 });
 const toggle=document.getElementById('toggle-senha');
 if(toggle)toggle.onclick=()=>{const senha=form.elements.namedItem('senha');const show=senha.type==='password';senha.type=show?'text':'password';toggle.textContent=show?'Ocultar':'Mostrar';};
 const recuperacao=form.elements.namedItem('codigoRecuperacao');
 if(recuperacao)recuperacao.addEventListener('input',()=>{const totp=form.elements.namedItem('codigoMfa');totp.disabled=Boolean(recuperacao.value.trim());});
 form.onsubmit=async e=>{
  e.preventDefault();if(conferindoSessao)return;
  const btn=botaoEntrar;btn.disabled=true;msg.textContent='';msg.style.color='';
  try{
   let result;
   if(signup){
    const dados={nome:form.elements.nome.value.trim(),nomeEscritorio:form.elements.nomeEscritorio.value.trim(),email:form.elements.email.value.trim(),senha:form.elements.senha.value};
    if(dados.senha!==form.elements.confirmarSenha.value)throw Error('As senhas não coincidem.');
    if(!form.elements.aceiteTermos.checked)throw Error('Aceite os Termos de Uso e a Política de Privacidade para continuar.');
    dados.aceiteTermos=true;
    if(dados.senha.length<12)throw Error('A senha precisa ter pelo menos 12 caracteres.');
    result=await api('/auth/cadastro',{method:'POST',body:dados});
   }else{
    const codigoRecuperacao=recuperacao?.value.trim()||undefined;
    result=await api('/auth/login',{method:'POST',body:{email:form.elements.email.value.trim(),senha:form.elements.senha.value,codigoMfa:codigoRecuperacao?undefined:form.elements.codigoMfa?.value?.trim()||undefined,codigoRecuperacao}});
   }
   if(signup){
    msg.textContent=result.mensagem||'Cadastro registrado.';
    msg.style.color='#16734a';
    const paginaCodigo='verificar-email.html#modo=codigo&email='+encodeURIComponent(form.elements.email.value.trim());
    if(result.codigoDev){
     // Ambiente local sem e-mail configurado: o código aparece só no próprio computador.
     msg.textContent=`Modo local: nenhum e-mail foi enviado. Código de teste: ${result.codigoDev}`;
     const a=document.createElement('a');a.href=paginaCodigo;a.textContent='Digitar o código';
     msg.append(document.createElement('br'),a);
    } else if(result.confirmarPorCodigo){
     location.replace(paginaCodigo);
    } else if(result.emailVerificadoEmTeste){
     const a=document.createElement('a');a.href='login.html';a.textContent='Ir para login';
     msg.append(document.createElement('br'),a);
    } else if(result.linkDev){
     msg.textContent='Modo local: nenhum e-mail foi enviado. Use o link abaixo para confirmar o cadastro de teste.';
     const a=document.createElement('a');a.href=result.linkDev;a.textContent='Confirmar e-mail (ambiente local)';
     msg.append(document.createElement('br'),a);
    } else {
     const a=document.createElement('a');a.href='verificar-email.html#email='+encodeURIComponent(form.elements.email.value.trim());a.textContent='Não recebeu? Solicitar novo link';
     msg.append(document.createElement('br'),a);
    }
    return;
   }
   sessionStorage.setItem(STORAGE_USER,JSON.stringify(result.usuario));
   location.replace(result.recuperacaoMfa&&result.usuario.papel!=='CLIENTE'?'perfil.html?recuperacao=1':paginaInicialPorPapel(result.usuario.papel));
  }catch(err){
   msg.textContent=err.message;
   // Senha certa e verificação por e-mail ativa: o código foi enviado; o campo do código recebe o foco.
   const campoCodigo=form.elements.namedItem('codigoMfa');
   if(login&&campoCodigo&&['CODIGO_NECESSARIO','CODIGO_INVALIDO'].includes(err.codigo)){
    if(err.codigo==='CODIGO_NECESSARIO')msg.style.color='#0e2945';
    campoCodigo.disabled=false;campoCodigo.required=true;campoCodigo.placeholder='6 dígitos';
    campoCodigo.closest('.field')?.classList.add('field-destaque');campoCodigo.focus();campoCodigo.select?.();
   }
  }finally{btn.disabled=false;}
 };
 try{
  const usuario=await api('/auth/me',{timeoutMs:5000});
  sessionStorage.setItem(STORAGE_USER,JSON.stringify(usuario));
  if(signup||!painelSessao||!continuar||!trocarConta){location.replace(paginaInicialPorPapel(usuario.papel));return;}
  form.hidden=true;painelSessao.hidden=false;
  // Perfil e escritório evitam entrar como administrador achando que é a conta do funcionário.
  const PERFIS={ADMIN:'administrador',ADVOGADO:'advogado',ESTAGIARIO:'estagiário',FINANCEIRO:'financeiro',SECRETARIA:'secretaria',CLIENTE:'cliente'};
  const descricao=document.getElementById('login-sessao-descricao');
  const nome=usuario.nome||usuario.email||'usuário';
  if(descricao)descricao.textContent=`Conectado como ${nome}${usuario.email?' ('+usuario.email+')':''}, perfil ${PERFIS[usuario.papel]||usuario.papel||'—'}${usuario.escritorioNome?', escritório '+usuario.escritorioNome:''}. Para entrar com outro e-mail, use "Entrar com outra conta".`;
  continuar.textContent=`Continuar como ${String(nome).split(/\s+/)[0]}`;
  continuar.onclick=()=>location.replace(paginaInicialPorPapel(usuario.papel));
  trocarConta.onclick=async()=>{
   trocarConta.disabled=true;continuar.disabled=true;msg.textContent='';if(erroSessao)erroSessao.textContent='';
   try{
    await api('/auth/logout',{method:'POST',body:{}});
    sessionStorage.removeItem(STORAGE_USER);
    form.reset();painelSessao.hidden=true;form.hidden=false;botaoEntrar.disabled=false;
    form.elements.namedItem('email')?.focus?.();
   }catch(err){(erroSessao||msg).textContent='Não foi possível encerrar a sessão atual. '+err.message;}
   finally{trocarConta.disabled=false;continuar.disabled=false;}
  };
 }catch(err){sessionStorage.removeItem(STORAGE_USER);if(err.codigo==='CONEXAO_LENTA')msg.textContent='A verificação da sessão demorou. Informe seu e-mail e senha para entrar.';}
 finally{conferindoSessao=false;botaoEntrar.disabled=false;}
});
