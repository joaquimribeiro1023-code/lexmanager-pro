document.addEventListener('DOMContentLoaded',async()=>{
 if(!await iniciarPortalCliente())return;
 const container=document.getElementById('portal-detalhe');
 const pid=Number(new URLSearchParams(location.search).get('id'));
 if(!Number.isSafeInteger(pid)||pid<=0){
  container.innerHTML='<p class="portal-error">Processo inválido. Volte à página inicial do portal.</p>';
  return;
 }
 try{
  const d=await api(`/portal/processos/${pid}`),p=d.processo;
  document.title=`Processo ${p.numero} — Portal LexManager`;
  container.innerHTML=`<div class="portal-summary-head"><div><small>PROCESSO ${esc(p.numero)}</small><h2>${esc(p.titulo)}</h2></div>${tag(p.situacao)}</div>
  <div class="portal-fields">
   <div class="portal-field"><small>Número do processo</small><strong>${esc(p.numero)}</strong></div>
   <div class="portal-field"><small>Área jurídica</small><strong>${esc(p.area||'Não informada')}</strong></div>
   <div class="portal-field"><small>Tribunal</small><strong>${esc(p.tribunal||'Não informado')}</strong></div>
   <div class="portal-field"><small>Advogado responsável</small><strong>${esc(p.responsavel_nome||'Escritório')}</strong></div>
   <div class="portal-field"><small>Situação</small><strong>${esc(p.situacao)}</strong></div>
   <div class="portal-field"><small>Data de cadastro</small><strong>${esc(dataBR(p.criado_em))}</strong></div>
  </div><p class="portal-info">As movimentações, anotações e informações internas do processo não são publicadas automaticamente. Consulte o escritório para obter atualizações adicionais.</p>`;
  portalLista('portal-processo-agenda',d.agenda,portalCompromisso,'Nenhum compromisso futuro liberado para este processo.');
  portalLista('portal-processo-documentos',d.documentos,portalDocumento,'Nenhum documento liberado para este processo.');
  portalAtivarDownloads(document.getElementById('portal-processo-documentos'),d.documentos);
  document.getElementById('portal-processo-secoes').hidden=false;
 }catch(err){
  container.innerHTML='<p class="portal-error">Processo indisponível ou acesso não autorizado.</p>';
  toast(err.message,'error');
 }
});
