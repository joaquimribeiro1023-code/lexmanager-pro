let codigosAguardandoGuarda=false;

function mostrarCodigosRecuperacao(resultado){
 const codigos=resultado.codigosRecuperacao;
 if(!Array.isArray(codigos)||codigos.length!==10||!codigos.every(c=>/^[A-F0-9]{4}(?:-[A-F0-9]{4}){4}$/.test(c)))throw Error('Resposta de códigos inválida. Entre novamente para gerar outros códigos.');
 const painel=document.getElementById('codigos-recuperacao-painel');
 const campo=document.getElementById('codigos-recuperacao');
 document.getElementById('codigos-recuperacao-mensagem').textContent=resultado.mensagem+' Aguarde o próximo código do autenticador para fazer login.';
 campo.value=codigos.join('\n');
 painel.hidden=false;codigosAguardandoGuarda=true;
 document.querySelectorAll('#mfa-acoes button, #senha-form button, #avisos-email').forEach(botao=>botao.disabled=true);
 document.getElementById('baixar-codigos-mfa').onclick=()=>{
  const texto='LexManager — códigos de recuperação MFA\nCada código funciona uma vez e exige sua senha. Guarde este arquivo em local privado.\n\n'+campo.value+'\n';
  const url=URL.createObjectURL(new Blob([texto],{type:'text/plain;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download='lexmanager-codigos-recuperacao.txt';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 const guardados=document.getElementById('codigos-mfa-guardados'),continuar=document.getElementById('concluir-codigos-mfa');
 guardados.checked=false;continuar.disabled=true;
 guardados.onchange=()=>{continuar.disabled=!guardados.checked;};
 continuar.onclick=()=>{if(!guardados.checked)return;codigosAguardandoGuarda=false;campo.value='';sessionStorage.removeItem(STORAGE_USER);location.replace('login.html');};
 painel.scrollIntoView({behavior:'smooth',block:'center'});campo.focus();
}
window.addEventListener('beforeunload',evento=>{if(codigosAguardandoGuarda){evento.preventDefault();evento.returnValue='';}});

function campoSenhaMfa(){return '<div class="field"><label for="mfa-senha">Senha atual</label><input id="mfa-senha" name="senha" type="password" autocomplete="current-password" required></div>';}
function campoTotpMfa(){return '<div class="field"><label for="mfa-codigo">Código do autenticador</label><input id="mfa-codigo" name="codigo" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required><p class="help">Use um código novo, diferente do usado no último acesso.</p></div>';}

function campoCodigoEmail(){return '<div class="field"><label for="mfa-email-codigo">Código recebido por e-mail</label><input id="mfa-email-codigo" name="codigo" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required><p class="help">Confira também a caixa de spam. O código vale 10 minutos.</p></div>';}
// Pede o envio do código; "já enviado" (aguarde 60 s) não é erro para quem está confirmando.
async function pedirCodigoEmail(senha){
 try{const r=await api('/auth/mfa/email/enviar',{method:'POST',body:{senha}});toast(r.mensagem);return r.destino;}
 catch(err){if(err.codigo==='CODIGO_JA_ENVIADO'){toast(err.message,'error');return '';}throw err;}
}
function configurarMfaEmail(estado){
 const bloco=document.getElementById('mfa-email');
 const info=estado.email;
 if(!bloco||!info)return;
 bloco.hidden=false;
 const status=document.getElementById('mfa-email-status'),ativar=document.getElementById('ativar-mfa-email'),desativar=document.getElementById('desativar-mfa-email');
 status.textContent=!info.suportado?'Indisponível até o banco ser atualizado (database/migracao_mfa_email_2026_11_17.sql).'
  :info.ativo?`Ativo: a cada entrada enviamos um código para ${info.destino}.`
  :info.disponivel?'Desativado.':'Indisponível: o envio de e-mails não está configurado no servidor.';
 ativar.hidden=info.ativo||!info.disponivel;desativar.hidden=!info.ativo;
 ativar.onclick=()=>dialog('Ativar código por e-mail',`<p>Para confirmar que as mensagens chegam, enviaremos um código para ${esc(info.destino)}.</p>`+campoSenhaMfa(),async dados=>{
  const senha=String(dados.get('senha')||'');
  await pedirCodigoEmail(senha);
  setTimeout(()=>{
   const caixa=dialog('Confirmar código por e-mail',`<p>Digite o código de 6 dígitos enviado para ${esc(info.destino)}.</p>${campoCodigoEmail()}<p><button type="button" class="btn btn-light btn-sm" data-reenviar-codigo>Reenviar código</button></p>`,async confirmacao=>{
    const r=await api('/auth/mfa/email/ativar',{method:'POST',body:{senha,codigo:String(confirmacao.get('codigo')||'').trim()}});
    toast(r.mensagem);await configurarMfa();
   },'Ativar');
   caixa.querySelector('[data-reenviar-codigo]').onclick=async e=>{const b=e.currentTarget;b.disabled=true;try{await pedirCodigoEmail(senha);setTimeout(()=>{b.disabled=false;},60_000);}catch(err){toast(err.message,'error');b.disabled=false;}};
  },0);
 },'Enviar código');
 desativar.onclick=()=>{
  const caixa=dialog('Desativar código por e-mail',`<p>Confirme com a senha e um código: peça um novo código por e-mail${estado.ativo?' ou use o código atual do aplicativo autenticador':''}.</p>`+campoSenhaMfa()+`<p><button type="button" class="btn btn-light btn-sm" data-enviar-codigo>Enviar código para ${esc(info.destino)}</button></p><div class="field"><label for="mfa-email-prova">Código de confirmação</label><input id="mfa-email-prova" name="codigo" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></div>`,async dados=>{
   const r=await api('/auth/mfa/email/desativar',{method:'POST',body:{senha:String(dados.get('senha')||''),codigo:String(dados.get('codigo')||'').trim()}});
   toast(r.mensagem);await configurarMfa();
  },'Desativar');
  caixa.querySelector('[data-enviar-codigo]').onclick=async e=>{
   const senha=caixa.querySelector('#mfa-senha').value;
   if(!senha){toast('Digite sua senha antes de pedir o código.','error');caixa.querySelector('#mfa-senha').focus();return;}
   const b=e.currentTarget;b.disabled=true;try{await pedirCodigoEmail(senha);caixa.querySelector('#mfa-email-prova').focus();setTimeout(()=>{b.disabled=false;},60_000);}catch(err){toast(err.message,'error');b.disabled=false;}
  };
 };
}

async function configurarMfa(){
 try{
  const estado=await api('/auth/mfa/status');
  const orientacao=document.getElementById('mfa-orientacao-admin');
  if(orientacao)orientacao.hidden=(estado.protegido??estado.ativo)||usuarioAtual()?.papel!=='ADMIN';
  configurarMfaEmail(estado);
  document.getElementById('mfa-status').textContent=estado.ativo?`Verificação em duas etapas ativa. ${estado.codigosRestantes} código(s) de recuperação disponível(is).`:'Verificação em duas etapas ainda não ativada.';
  document.getElementById('ativar-mfa').hidden=estado.ativo;
  document.getElementById('renovar-codigos-mfa').hidden=!estado.ativo;
  document.getElementById('desativar-mfa').hidden=!estado.ativo;
  document.getElementById('mfa-recuperado').hidden=!(estado.ativo&&new URLSearchParams(location.search).get('recuperacao')==='1');
 }catch(err){document.getElementById('mfa-status').textContent='Não foi possível verificar a configuração do MFA. '+err.message;}
 document.getElementById('ativar-mfa').onclick=()=>dialog('Ativar verificação em duas etapas',campoSenhaMfa(),async dados=>{
  const segredo=await api('/auth/mfa/iniciar',{method:'POST',body:{senha:dados.get('senha')}});
  setTimeout(()=>dialog('Conectar seu autenticador',`<p>Adicione uma conta TOTP no aplicativo autenticador usando este segredo. Não compartilhe esta informação.</p><div class="field"><label for="mfa-segredo">Segredo do autenticador</label><input id="mfa-segredo" readonly autocomplete="off" spellcheck="false" value="${esc(segredo.segredo)}"></div>${campoTotpMfa()}`,async confirmacao=>{
   const resultado=await api('/auth/mfa/confirmar',{method:'POST',body:{codigo:confirmacao.get('codigo')}});
   mostrarCodigosRecuperacao(resultado);
  }),0);
 });
 document.getElementById('renovar-codigos-mfa').onclick=()=>dialog('Renovar códigos de recuperação','<p>Os códigos antigos serão invalidados e todas as sessões serão encerradas. Os novos códigos aparecem uma única vez.</p>'+campoSenhaMfa()+campoTotpMfa(),async dados=>{
  mostrarCodigosRecuperacao(await api('/auth/mfa/recuperacao',{method:'POST',body:{senha:dados.get('senha'),codigo:dados.get('codigo')}}));
 });
 document.getElementById('desativar-mfa').onclick=()=>dialog('Trocar ou desativar autenticador','<p>Esta operação desativa o MFA, invalida os códigos guardados e encerra todas as sessões. Depois de entrar novamente, ative o novo autenticador.</p>'+campoSenhaMfa()+'<div class="field"><label for="mfa-tipo">Confirme com</label><select id="mfa-tipo" name="tipo"><option value="totp">Código atual do autenticador</option><option value="recuperacao">Outro código de recuperação guardado</option></select></div><div class="field"><label for="mfa-prova">Código de confirmação</label><input id="mfa-prova" name="prova" type="password" autocomplete="off" maxlength="64" required></div>',async dados=>{
  const prova=String(dados.get('prova')).trim();
  const body={senha:dados.get('senha'),...(dados.get('tipo')==='recuperacao'?{codigoRecuperacao:prova}:{codigoMfa:prova})};
  await api('/auth/mfa/desativar',{method:'POST',body});sessionStorage.removeItem(STORAGE_USER);location.replace('login.html');
 });
 document.getElementById('revogar-sessoes').onclick=async()=>{
  if(!confirm('Desconectar todos os dispositivos?'))return;
  try{await api('/auth/logout-todos',{method:'POST'});sessionStorage.removeItem(STORAGE_USER);location.replace('login.html');}catch(err){toast(err.message,'error');}
 };
}

document.addEventListener('DOMContentLoaded',async()=>{
 const formSenha=document.getElementById('senha-form');
 const botaoSenha=formSenha.querySelector('button[type="submit"]');
 let paginaPronta=false;botaoSenha.disabled=true;
 // Interceptar antes das consultas evita que uma resposta lenta provoque o
 // envio nativo dos campos de senha enquanto a página ainda está iniciando.
 formSenha.onsubmit=async evento=>{
  evento.preventDefault();if(!paginaPronta||botaoSenha.disabled)return;
  botaoSenha.disabled=true;
  const body={senhaAtual:formSenha.elements.namedItem('senhaAtual').value,novaSenha:formSenha.elements.namedItem('novaSenha').value};
  try{await api('/auth/senha',{method:'PATCH',body});toast('Senha alterada. Faça login novamente.');formSenha.reset();setTimeout(()=>sair(),1500);}
  catch(err){toast(err.message,'error');}
  finally{botaoSenha.disabled=false;}
 };
 if(!await iniciarPagina('perfil'))return;
 try{const u=await api('/auth/me');document.getElementById('perfil-info').innerHTML=`<div class="field-grid"><div class="field"><label>Nome</label><input readonly value="${esc(u.nome)}"></div><div class="field"><label>E-mail</label><input readonly value="${esc(u.email)}"></div><div class="field"><label>Permissão atual</label><input readonly value="${esc(u.papel)}"></div><div class="field"><label>Escritório (ID)</label><input readonly value="${esc(u.escritorioId)}"></div></div>`;}catch(err){toast(err.message,'error');}
 try{
  const pref=await api('/auth/preferencias');
  if(pref.disponivel){
   const caixa=document.getElementById('avisos-email');caixa.checked=!!pref.notificacoesEmail;
   document.getElementById('painel-avisos').hidden=false;
   if(!pref.emailConfigurado)document.getElementById('avisos-nota').textContent='O envio de e-mail ainda não foi configurado neste servidor; sua preferência fica salva e passa a valer quando for. '+document.getElementById('avisos-nota').textContent;
   caixa.onchange=async()=>{caixa.disabled=true;try{const r=await api('/auth/preferencias',{method:'PATCH',body:{notificacoesEmail:caixa.checked}});toast(r.mensagem);}catch(err){caixa.checked=!caixa.checked;toast(err.message,'error');}finally{caixa.disabled=false;}};
  }
 }catch{/* O restante do perfil permanece disponível sem notificações. */}
 await configurarMfa();
 paginaPronta=true;botaoSenha.disabled=false;
});
