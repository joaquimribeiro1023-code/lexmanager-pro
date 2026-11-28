const papeisDisponiveis=['ADMIN','ADVOGADO','ESTAGIARIO','FINANCEIRO','SECRETARIA'];
let pendentes=[];
function apresentarLink(url,titulo,alvo='link-gerado'){
 const root=document.getElementById(alvo);root.closest('details')?.setAttribute('open','');
 const full=new URL(url,location.origin||location.href).href;
 root.replaceChildren();
 const label=document.createElement('p');label.textContent=titulo+' — copie e compartilhe o link:';
 const inp=document.createElement('input');inp.value=full;inp.readOnly=true;inp.setAttribute('aria-label',titulo);
 const btn=document.createElement('button');btn.className='btn btn-light';btn.type='button';btn.textContent='Copiar link';
 btn.onclick=()=>navigator.clipboard?.writeText(full).then(()=>toast('Link copiado')).catch(()=>{inp.select();toast('Selecione e copie o link');}) || inp.select();
 root.append(label,inp,btn);
}
async function criarLink(tipo='FUNCIONARIO'){
 const botao=document.getElementById(tipo==='CLIENTE'?'link-cliente':'link-funcionario');botao.disabled=true;
 try{const r=await api('/aprovacoes/links',{method:'POST',body:{tipo}});apresentarLink(r.url,tipo==='CLIENTE'?'Link de cadastro dos clientes do escritório':'Link individual de cadastro de funcionário',tipo==='CLIENTE'?'link-clientes-gerado':'link-gerado');toast(r.mensagem||'Link gerado');avisarEnderecoConvite(r);}
 catch(err){toast(err.message,'error');}
 finally{botao.disabled=false;}
}
function detalhesPedido(s){
 const dados=s.dados_cliente;
 const identidade=`<p><strong>${esc(s.nome)}</strong> — ${esc(s.email)}</p>${dados?`<p>${dados.tipo==='PJ'?'CNPJ':'CPF'}: <strong>${esc(fmtDoc(dados.documento))}</strong>${dados.telefone?`<br>Telefone: ${esc(dados.telefone)}`:''}</p>`:''}`;
 if(dados&&!s.email_verificado_em){
  dialogLeitura('Cadastro aguardando confirmação do e-mail',identidade+'<p>O cliente precisa confirmar o e-mail antes da aprovação. Ele pode solicitar outro link em Confirmar meu e-mail, na tela de login.</p>');return;
 }
 const sugestao=s.cliente_sugerido;
 const configuracao=s.tipo==='CLIENTE'
  ?`${dados?`<p class="muted">Confira a identidade do solicitante antes de liberar o portal. A ficha escolhida define quais informações ele poderá consultar.</p>${sugestao?`<p class="notice">Já existe uma ficha com este documento: <strong>${esc(sugestao.nome)}</strong>${sugestao.ativo?'':'. A ficha está desativada; reative-a em Clientes antes de aprovar.'}</p>`:''}<label for="modo-cliente">Como aprovar este cadastro?</label><select id="modo-cliente"><option value="NOVO"${sugestao?'':' selected'}>Criar ficha com os dados informados</option><option value="EXISTENTE"${sugestao?' selected':''}>Vincular a uma ficha existente</option></select>`:''}<div id="vinculo-cliente"${dados&&!sugestao?' hidden':''}><label for="buscar-cliente">Buscar ficha por início do nome ou CPF/CNPJ</label><div class="table-actions" style="justify-content:flex-start"><input id="buscar-cliente" type="text" maxlength="100" placeholder="Nome ou documento"><button id="buscar-cliente-botao" type="button" class="btn btn-light">Buscar</button></div><p id="busca-cliente-mensagem" class="help" role="status"></p><label for="cliente-pedido">Ficha que receberá o acesso</label><select id="cliente-pedido"><option value="">Selecione um cliente...</option>${sugestao?.ativo?`<option value="${Number(sugestao.id)}" selected>${esc(sugestao.nome)} · ${esc(fmtDoc(sugestao.documento))}</option>`:''}</select></div>${!dados?'<p class="muted">Pedido antigo: selecione uma ficha existente. Se necessário, cadastre-a em Clientes primeiro.</p>':''}`
  :`<label>Perfil do funcionário</label><select id="papel-pedido">${papeisDisponiveis.map(p=>`<option value="${p}" ${p==='SECRETARIA'?'selected':''}>${p}</option>`).join('')}</select>`;
 const box=dialog('Analisar solicitação de '+s.nome,`${identidade}<div class="field">${configuracao}</div>`,async()=>{
  const body={decisao:'APROVAR'};
  if(s.tipo==='CLIENTE'){
   if(dados&&document.getElementById('modo-cliente').value==='NOVO')body.criarCliente=true;
   else{
    body.clienteId=Number(document.getElementById('cliente-pedido')?.value);
    if(!body.clienteId)throw Error('Busque e selecione a ficha do cliente.');
   }
  }else body.papel=document.getElementById('papel-pedido').value;
  const r=await api('/aprovacoes/'+s.id+'/decidir',{method:'POST',body});
  mostrarResultado(r);await carregarPedidos();
 },'Aprovar cadastro');
 if(s.tipo!=='CLIENTE')return;
 const modo=document.getElementById('modo-cliente'),vinculo=document.getElementById('vinculo-cliente');
 if(modo)modo.onchange=()=>{vinculo.hidden=modo.value!=='EXISTENTE';};
 const busca=document.getElementById('buscar-cliente'),btn=document.getElementById('buscar-cliente-botao');
 const buscar=async()=>{
  if(btn.disabled)return;
  if(btn.disabled)return;
  const termo=busca.value.trim(),mensagem=document.getElementById('busca-cliente-mensagem');
  if(termo.length<2){mensagem.textContent='Digite pelo menos 2 caracteres para buscar.';return;}
  btn.disabled=true;mensagem.textContent='Buscando clientes...';
  try{
   const consulta=/^[\d.\-/\s]+$/.test(termo)||/^[A-Za-z0-9]{2}\.[A-Za-z0-9]{3}\.[A-Za-z0-9]{3}\/[A-Za-z0-9]{4}-\d{2}$/.test(termo)?termo.replace(/[.\-/\s]/g,'').toUpperCase():termo;
   const clientes=await listarOpcoes('/clientes?q='+encodeURIComponent(consulta));
   if(!box.isConnected)return;
   document.getElementById('cliente-pedido').innerHTML='<option value="">Selecione um cliente...</option>'+clientes.map(c=>`<option value="${Number(c.id)}">${esc(c.nome)} · ${esc(fmtDoc(c.documento))}</option>`).join('');
   mensagem.textContent=clientes.length?clientes.length+' ficha(s) encontrada(s). Selecione a ficha correta.':'Nenhuma ficha ativa encontrada. Confira a busca ou consulte os clientes desativados.';
  }catch(err){mensagem.textContent=err.message;}
  finally{btn.disabled=false;}
 };
 btn.onclick=buscar;
 busca.onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();buscar();}};
}
function mostrarResultado(r){
 toast(r.aviso||r.mensagem,r.aviso?'error':'success');
 if(r.linkDev)apresentarLink(r.linkDev,'Confirmação do e-mail em ambiente local');
 avisarEnderecoConvite(r);
}
function estadoPedido(s){
 if(s.status==='PENDENTE'&&s.dados_cliente)return s.email_verificado_em?selo('Aguardando sua aprovação','alerta'):selo('Cliente precisa confirmar o e-mail','alerta');
 if(s.status!=='APROVADO')return tag(s.status);
 if(!s.ativo)return selo('Acesso desativado');
 return s.email_verificado_em?selo('Acesso ativo','info'):selo('Confirmação de e-mail pendente','alerta');
}
function acoesPedido(s){
 if(s.status==='PENDENTE')return `<button class="btn btn-primary btn-sm" data-aprovar="${Number(s.id)}">${s.dados_cliente&&!s.email_verificado_em?'Conferir cadastro':'Analisar'}</button><button class="btn btn-light btn-sm" data-recusar="${Number(s.id)}">Recusar</button>`;
 return s.status==='APROVADO'&&s.ativo&&!s.email_verificado_em?`<button class="btn btn-light btn-sm" data-reenviar="${Number(s.id)}">Reenviar confirmação</button>`:'—';
}
async function carregarPedidos(){
 try{
  const pedidos=await api('/aprovacoes');
  pendentes=pedidos;
  document.getElementById('pedidos-count').textContent=pedidos.filter(s=>s.status==='PENDENTE').length+' pendente(s)';
  const root=document.getElementById('pedidos-root');
  root.innerHTML=pedidos.length?`<div class="table-wrap"><table><thead><tr><th>Solicitante</th><th>Tipo</th><th>Data</th><th>Status</th><th>Ações</th></tr></thead><tbody>${pedidos.map(s=>`<tr><td><strong>${esc(s.nome)}</strong><br><small>${esc(s.email)}</small></td><td>${s.tipo==='CLIENTE'?'Cliente':'Funcionário'}</td><td>${esc(dataBR(s.solicitado_em))}</td><td>${estadoPedido(s)}</td><td><div class="table-actions">${acoesPedido(s)}</div></td></tr>`).join('')}</tbody></table></div>`:placeholder('✉','Nenhuma solicitação recebida','Compartilhe o link de cadastro dos clientes. Quando alguém solicitar acesso, o pedido aparecerá aqui.');
 }catch(err){document.getElementById('pedidos-root').textContent=err.message;}
}
document.addEventListener('DOMContentLoaded',async()=>{
 if(!await iniciarPagina('aprovacoes',['ADMIN']))return;
 document.getElementById('link-funcionario').onclick=()=>criarLink('FUNCIONARIO');
 document.getElementById('link-cliente').onclick=()=>criarLink('CLIENTE');
 document.getElementById('atualizar-pedidos').onclick=carregarPedidos;
 document.getElementById('pedidos-root').onclick=async ev=>{
  const b=ev.target.closest('button');if(!b)return;
  const id=b.dataset.aprovar||b.dataset.recusar||b.dataset.reenviar;
  const s=pendentes.find(p=>String(p.id)===String(id));if(!s)return;
  if(b.dataset.aprovar)return detalhesPedido(s);
  if(b.dataset.recusar){if(!confirm('Recusar o pedido de '+s.nome+'?'))return;
   try{mostrarResultado(await api('/aprovacoes/'+id+'/decidir',{method:'POST',body:{decisao:'RECUSAR'}}));await carregarPedidos();}catch(err){toast(err.message,'error');}}
  if(b.dataset.reenviar){b.disabled=true;try{mostrarResultado(await api('/aprovacoes/'+id+'/reenviar',{method:'POST'}));await carregarPedidos();}catch(err){toast(err.message,'error');}finally{b.disabled=false;}}
 };
 await carregarPedidos();
 setInterval(carregarPedidos,30000);
});
