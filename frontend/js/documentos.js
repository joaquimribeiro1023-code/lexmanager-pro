document.addEventListener('DOMContentLoaded',async()=>{
 const formUpload=document.getElementById('doc-form'),botaoEnviar=formUpload.querySelector('button');
 formUpload.onsubmit=evento=>evento.preventDefault();botaoEnviar.disabled=true;
 if(!await iniciarPagina('documentos',['ADMIN','ADVOGADO','ESTAGIARIO','SECRETARIA']))return;
 const lista=document.getElementById('doc-list');
 const select=document.getElementById('doc-processo');
 const processoPedido=new URLSearchParams(location.search).get('processo');
 const processoFiltro=/^[1-9]\d*$/.test(processoPedido||'')&&Number.isSafeInteger(Number(processoPedido))?processoPedido:null;
 if(processoFiltro){
  const aviso=document.createElement('div');aviso.className='notice';
  aviso.innerHTML=`Exibindo os documentos vinculados ao processo selecionado. <a href="processo.html?id=${Number(processoFiltro)}">Voltar ao processo</a> · <a href="documentos.html">Ver todos os documentos</a>`;
  document.querySelector('.content').insertBefore(aviso,document.querySelector('.content .panel'));
 }
 const podeCompartilhar=['ADMIN','ADVOGADO'].includes(usuarioAtual()?.papel);
 const podeExcluir=usuarioAtual()?.papel==='ADMIN';
 const exigeProcesso=usuarioAtual()?.papel==='ESTAGIARIO';
 select.required=exigeProcesso;
 try{
  const processos=await listarOpcoes('/processos');
  select.innerHTML=`<option value="">${exigeProcesso?'Selecione um processo sob sua responsabilidade':'Sem vinculação'}</option>`+processos.map(p=>`<option value="${p.id}">${esc(p.numero)} · ${esc(p.titulo)}</option>`).join('');
  if(processoFiltro&&processos.some(p=>String(p.id)===processoFiltro))select.value=processoFiltro;
 }catch(err){toast(err.message,'error');}
 let cursor=0,versaoLista=0,carregandoMais=false;
 async function carregar(mais=false){
  if(mais&&carregandoMais)return;
  const versao=mais?versaoLista:++versaoLista;carregandoMais=mais;
  try{
   const parametros=new URLSearchParams();if(processoFiltro)parametros.set('processo',processoFiltro);if(mais&&cursor)parametros.set('antes',cursor);
   const page=await api('/documentos'+(parametros.size?'?'+parametros.toString():''));
   if(versao!==versaoLista)return;
   const r=mais?[...(window.docs||[]),...page]:page;
   cursor=page.length?page[page.length-1].id:0;window.docs=r;
   const header=podeCompartilhar?'<th>Visível ao cliente</th>':'';
   const linhas=r.map(x=>`<tr><td><strong>${esc(x.nome_original)}</strong><div class="sub">${(x.tamanho_bytes/1024).toFixed(1)} KB</div></td><td>${esc(x.processo_numero||'—')}</td><td>${esc(dataBR(x.criado_em))}</td>${podeCompartilhar?`<td><button class="btn btn-light btn-sm" data-compartilhar="${x.id}" ${!x.processo_numero?'disabled title="Vincule a um processo"':''}>${x.compartilhar_cliente?'Sim · Revogar':'Não · Liberar'}</button></td>`:''}<td><div class="table-actions"><button class="btn btn-light btn-sm" data-baixar="${x.id}">Baixar ↓</button>${podeExcluir?`<button class="btn btn-danger btn-sm" data-excluir="${x.id}">Excluir</button>`:''}</div></td></tr>`).join('');
   lista.innerHTML=r.length?`<div class="table-wrap"><table><thead><tr><th>Arquivo</th><th>Processo</th><th>Enviado em</th>${header}<th>Ação</th></tr></thead><tbody>${linhas}</tbody></table></div>${page.length===50?'<div class="pagination"><button type="button" class="btn btn-light" data-mais="1">Carregar mais documentos ↓</button></div>':''}`:placeholder('▣','Nenhum documento','Envie o primeiro arquivo privado.');
  }catch(err){if(versao===versaoLista){lista.innerHTML=placeholder('!','Não foi possível carregar os documentos',err.message);toast(err.message,'error');}}
  finally{if(versao===versaoLista)carregandoMais=false;}
 }
 lista.onclick=async event=>{
  const botao=event.target.closest('button');if(!botao||botao.disabled)return;
  if(botao.dataset.mais){await carregar(true);return;}
  if(botao.dataset.excluir){
   const documento=window.docs.find(x=>String(x.id)===botao.dataset.excluir);if(!documento)return;
   if(!confirm(`Excluir definitivamente o documento "${documento.nome_original}"? O arquivo deixará de estar disponível ao escritório e no portal do cliente.`))return;
   botao.disabled=true;
   try{await api('/documentos/'+Number(documento.id),{method:'DELETE'});toast('Documento excluído');await carregar();}
   catch(err){toast(err.message,'error');}finally{botao.disabled=false;}
   return;
  }
  if(botao.dataset.compartilhar){
   const documento=window.docs.find(x=>String(x.id)===botao.dataset.compartilhar);if(!documento)return;
   botao.disabled=true;
   try{await api('/documentos/'+documento.id+'/compartilhar',{method:'PATCH',body:{compartilhar:!Boolean(documento.compartilhar_cliente)}});toast('Acesso do cliente atualizado');await carregar();}
   catch(err){toast(err.message,'error');}finally{botao.disabled=false;}
   return;
  }
  const documento=window.docs.find(x=>String(x.id)===botao.dataset.baixar);if(!documento)return;
  try{await baixarDocumento(documento.id,documento.nome_original);}catch(err){toast(err.message,'error');}
 };
 formUpload.onsubmit=async event=>{
  event.preventDefault();const form=event.target;const body=new FormData(form);const botao=form.querySelector('button');botao.disabled=true;
  try{await api('/documentos',{method:'POST',body,upload:true});toast('Documento enviado');form.reset();if(processoFiltro&&[...select.options].some(o=>o.value===processoFiltro))select.value=processoFiltro;carregar();}
  catch(err){toast(err.message,'error');}
  finally{botao.disabled=false;}
 };
 botaoEnviar.disabled=false;
 carregar();
});
