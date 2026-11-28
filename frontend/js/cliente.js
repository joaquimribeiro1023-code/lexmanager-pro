const clienteElemento=id=>document.getElementById(id);
function clienteIdValido(valor){return /^[1-9]\d*$/.test(valor||'')&&Number.isSafeInteger(Number(valor));}
function renderFichaCliente(cliente){
 clienteElemento('cliente-nome').textContent=cliente.nome;
 clienteElemento('cliente-iniciais').textContent=String(cliente.nome||'C').trim().split(/\s+/).filter(Boolean).slice(0,2).map(s=>s[0]).join('').toUpperCase();
 clienteElemento('cliente-tipo').textContent=cliente.tipo==='PJ'?'Pessoa jurídica':'Pessoa física';
 clienteElemento('cliente-documento').textContent=(cliente.tipo==='PJ'?'CNPJ ':'CPF ')+fmtDoc(cliente.documento);
 clienteElemento('cliente-observacoes').textContent=cliente.observacoes||'Nenhuma observação registrada.';
 const campo=(titulo,valor)=>`<div><dt>${esc(titulo)}</dt><dd>${esc(valor||'Não informado')}</dd></div>`;
 clienteElemento('cliente-dados').innerHTML=campo('E-mail',cliente.email)+campo('Telefone',cliente.telefone)+campo('Cadastrado em',cliente.criado_em?dataBR(cliente.criado_em):null);
 const id=Number(cliente.id);
 clienteElemento('cliente-acoes').innerHTML=`<a class="btn btn-light" href="clientes.html?editar=${id}">Editar cadastro</a>`+(usuarioAtual()?.papel==='ADMIN'?`<a class="btn btn-primary" href="portal-admin.html?cliente=${id}">Convidar ao portal →</a>`:'');
 clienteElemento('cliente-novo-processo').href=`processos.html?novo=1&cliente=${id}`;
 document.title=`${cliente.nome} — Clientes — LexManager`;
}
function renderProcessosCliente(processos){
 return processos.map(p=>`<a class="ficha-processo" href="processo.html?id=${Number(p.id)}"><div class="ficha-processo-topo"><span class="ficha-processo-ref">${esc(p.numero)}</span><span>${tag(p.situacao)} ${Number(p.sigilo)?selo('Sigiloso','alerta'):''}</span></div><strong>${esc(p.titulo)}</strong><div class="ficha-processo-meta"><span>${esc(p.responsavel_nome||'Sem responsável')}</span>${p.area?`<span>${esc(p.area)}</span>`:''}${p.tribunal?`<span>${esc(p.tribunal)}</span>`:''}<span>Abrir ficha →</span></div></a>`).join('');
}
document.addEventListener('DOMContentLoaded',async()=>{
 if(!await iniciarPagina('clientes',['ADMIN','ADVOGADO','SECRETARIA']))return;
 const ids=new URLSearchParams(location.search).getAll('id'),id=ids.length===1?ids[0]:null;
 const estado=clienteElemento('cliente-estado'),conteudo=clienteElemento('cliente-conteudo'),atualizar=clienteElemento('cliente-atualizar');
 if(!clienteIdValido(id)){
  estado.innerHTML=placeholder('!','Selecione um cliente','Abra a ficha pela lista de clientes.');atualizar.hidden=true;return;
 }
 let versao=0,registros=[],cursor=0,maisDisponivel=false,carregando=false;
 const mais=clienteElemento('cliente-processos-mais'),estadoLista=clienteElemento('cliente-processos-estado');
 async function carregarProcessos(adicionar=false,versaoAtual=versao){
  if(carregando||adicionar&&!maisDisponivel)return;
  carregando=true;mais.disabled=true;estadoLista.innerHTML='<div class="loading">Carregando processos…</div>';
  try{
   const pagina=await api(`/processos?cliente=${id}`+(adicionar&&cursor?`&antes=${cursor}`:''));
   if(versaoAtual!==versao)return;
   if(!Array.isArray(pagina))throw Error('Não foi possível ler os processos.');
   registros=adicionar?[...registros,...pagina]:pagina;
   cursor=pagina.length?Number(pagina[pagina.length-1].id):0;maisDisponivel=pagina.length===50;
   clienteElemento('cliente-processos').innerHTML=registros.length?renderProcessosCliente(registros):vazio('Nenhum processo vinculado disponível','Crie um processo ou confira as permissões com o administrador.');
   clienteElemento('cliente-processos-contador').textContent=`${registros.length} processo(s) carregado(s)`;
   estadoLista.innerHTML='';mais.hidden=!maisDisponivel;mais.textContent='Carregar mais processos ↓';
  }catch(err){
   if(versaoAtual!==versao)return;
   estadoLista.innerHTML=`<div class="ficha-erro" role="alert"><p>${esc(err.message)}</p></div>`;
   if(!registros.length)clienteElemento('cliente-processos-contador').textContent='Consulta não concluída';
   mais.hidden=false;mais.textContent='Tentar novamente';
  }finally{if(versaoAtual===versao){carregando=false;mais.disabled=false;}}
 }
 async function carregarFicha(){
  const atual=++versao;carregando=false;atualizar.disabled=true;conteudo.hidden=true;estado.innerHTML='<div class="loading">Carregando ficha do cliente…</div>';
  registros=[];cursor=0;maisDisponivel=false;mais.hidden=true;clienteElemento('cliente-processos').innerHTML='';clienteElemento('cliente-processos-contador').textContent='Carregando…';
  try{
   const cliente=await api('/clientes/'+id);
   if(atual!==versao)return;
   renderFichaCliente(cliente);estado.innerHTML='';conteudo.hidden=false;
   await carregarProcessos(false,atual);
  }catch(err){
   if(atual!==versao)return;
   estado.innerHTML=`<div class="panel ficha-erro" role="alert"><h2>${err.status===404?'Cliente não encontrado':'Não foi possível abrir a ficha'}</h2><p>${esc(err.status===404?'O cadastro pode estar desativado ou indisponível para sua conta. Consulte a lista de clientes.':err.message)}</p><a class="btn btn-light" href="clientes.html">Voltar aos clientes</a></div>`;
  }finally{if(atual===versao)atualizar.disabled=false;}
 }
 atualizar.onclick=carregarFicha;mais.onclick=()=>carregarProcessos(registros.length>0);
 await carregarFicha();
});
