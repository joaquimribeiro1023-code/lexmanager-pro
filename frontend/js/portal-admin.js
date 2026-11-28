function estadoConvitePortal(convite){
 if(['PENDENTE','EXPIRADO','ACEITO','REVOGADO'].includes(convite.status))return convite.status;
 if(convite.utilizado_em)return 'ACEITO';
 if(convite.revogado_em)return 'REVOGADO';
 return new Date(String(convite.expira_em).replace(' ','T')).getTime()<=Date.now()?'EXPIRADO':'PENDENTE';
}
function acoesConvitePortal(convite){
 if(!['PENDENTE','EXPIRADO'].includes(estadoConvitePortal(convite)))return '<span class="muted">—</span>';
 return `<button type="button" class="btn btn-light btn-sm" data-reenviar="${Number(convite.id)}">Reenviar convite</button><button type="button" class="btn btn-light btn-sm" data-cancelar="${Number(convite.id)}">Cancelar convite</button>`;
}
function linhaConvitePortal(convite){
 const estado=estadoConvitePortal(convite),rotulos={PENDENTE:'Convite pendente',EXPIRADO:'Convite expirado',ACEITO:'Acesso ativado',REVOGADO:'Convite cancelado'};
 return `<tr><td>${esc(convite.cliente_nome)}</td><td>${esc(convite.email)}</td><td>${esc(dataBR(convite.criado_em))}</td><td>${esc(dataBR(convite.expira_em))}</td><td>${selo(rotulos[estado],estado==='EXPIRADO'?'alerta':estado==='ACEITO'?'info':'')}</td><td><div class="table-actions">${acoesConvitePortal(convite)}</div></td></tr>`;
}
document.addEventListener('DOMContentLoaded',async()=>{
 const form=document.getElementById('convite-form'),botaoEnviar=form.querySelector('button');
 form.onsubmit=evento=>evento.preventDefault();botaoEnviar.disabled=true;
 if(!await iniciarPagina('portal-admin',['ADMIN']))return;
 const select=document.getElementById('cliente'),lista=document.getElementById('convites-tabela');
 let convites=[],emailSugerido='';const ocupados=new Set();
 async function recarregar(){
  try{
   convites=await api('/portal/admin/convites');
   lista.innerHTML=convites.length?`<div class="table-wrap"><table><thead><tr><th>Cliente</th><th>E-mail</th><th>Criado</th><th>Validade</th><th>Status</th><th>Ações</th></tr></thead><tbody>${convites.map(linhaConvitePortal).join('')}</tbody></table></div>`:placeholder('✉','Nenhum convite emitido','Selecione um cliente cadastrado e envie o primeiro convite.');
  }catch(err){lista.innerHTML=placeholder('!','Não foi possível carregar os convites',err.message);throw err;}
 }
 function mostrarResultado(resultado){
  const bloco=document.getElementById('convite-link'),campo=document.getElementById('link-copiavel');
  campo.value=resultado.url?new URL(resultado.url,location.href).href:'';bloco.hidden=!resultado.url;
  toast(resultado.mensagem||(resultado.url?'Nenhum e-mail foi enviado. Copie o convite e entregue somente ao destinatário.':'Convite enviado ao destinatário.'));
  avisarEnderecoConvite(resultado);
 }
 const campoEmail=document.getElementById('email');
 try{
  const clientes=await listarOpcoes('/clientes');
  select.innerHTML='<option value="">Selecione um cliente</option>'+clientes.map(cliente=>`<option value="${Number(cliente.id)}">${esc(cliente.nome)}</option>`).join('');
  select.onchange=()=>{const cliente=clientes.find(item=>String(item.id)===select.value);if(campoEmail.value===''||campoEmail.value===emailSugerido){emailSugerido=cliente?.email||'';campoEmail.value=emailSugerido;}};
  // Atalho "Convidar para o Portal" vindo do cadastro de cliente (?cliente=ID).
  const pedido=new URLSearchParams(location.search).get('cliente');
  if(pedido&&clientes.some(cliente=>String(cliente.id)===pedido)){select.value=pedido;select.onchange();}
 }catch(err){toast('Não foi possível carregar os clientes: '+err.message,'error');}
 try{await recarregar();}catch(err){toast(err.message,'error');}
 form.onsubmit=async evento=>{
  evento.preventDefault();const botao=form.querySelector('button');if(botao.disabled)return;botao.disabled=true;
  try{
   const resultado=await api('/portal/admin/convites',{method:'POST',body:{clienteId:Number(select.value),email:campoEmail.value.trim()}});
   mostrarResultado(resultado);await recarregar();
  }catch(err){toast(err.message,'error');}finally{botao.disabled=false;}
 };
 botaoEnviar.disabled=false;
 lista.onclick=async evento=>{
  const botao=evento.target.closest('button');if(!botao)return;
  const id=Number(botao.dataset.reenviar||botao.dataset.cancelar),convite=convites.find(item=>Number(item.id)===id);
  if(!convite||ocupados.has(id)||!['PENDENTE','EXPIRADO'].includes(estadoConvitePortal(convite)))return;
  if(botao.dataset.cancelar&&!confirm(`Cancelar o convite de ${convite.cliente_nome}? O link deixará de funcionar.`))return;
  ocupados.add(id);botao.disabled=true;
  try{
   const resultado=await api('/portal/admin/convites/'+id+(botao.dataset.reenviar?'/reenviar':''),{method:botao.dataset.reenviar?'POST':'DELETE'});
   mostrarResultado(resultado);await recarregar();
  }catch(err){toast(err.message,'error');}finally{ocupados.delete(id);botao.disabled=false;}
 };
 document.getElementById('atualizar-convites').onclick=async()=>{try{await recarregar();}catch(err){toast(err.message,'error');}};
 document.getElementById('copiar-convite').onclick=async()=>{try{await navigator.clipboard.writeText(document.getElementById('link-copiavel').value);toast('Link copiado');}catch{document.getElementById('link-copiavel').select();toast('Copie o link selecionado');}};
});
