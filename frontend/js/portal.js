document.addEventListener('DOMContentLoaded',async()=>{
 if(!await iniciarPortalCliente())return;
 try{
  const d=await api('/portal/resumo');
  const kpi=[
   {label:'Meus processos',valor:d.processos.length,link:'#secao-processos',cta:'Ver meus processos →'},
   {label:'Compromissos futuros',valor:d.agenda.length,link:'#secao-compromissos',cta:'Ver minha agenda →'},
   {label:'Documentos disponíveis',valor:d.documentos.length,link:'#secao-documentos',cta:'Ver documentos →'}
  ];
  document.getElementById('portal-kpis').innerHTML=kpi.map(x=>`<a class="kpi" href="${x.link}"><small>${esc(x.label)}</small><strong>${x.valor}</strong><span class="kpi-cta">${esc(x.cta)}</span></a>`).join('');
  portalLista('portal-processos',d.processos,x=>`<li><a class="portal-process-link" href="${portalProcessoLink(x.id)}"><span><strong class="portal-item-title">${esc(x.titulo)}</strong><small>${esc(x.numero)} · ${esc(x.area||'Área não informada')} · ${tag(x.situacao)}</small><small>Ver detalhes do processo</small></span><span class="portal-chevron" aria-hidden="true">›</span></a></li>`,'Nenhum processo está vinculado à sua conta.');
  portalLista('portal-agenda',d.agenda,portalCompromisso,'Nenhum compromisso futuro foi compartilhado.');
  portalLista('portal-documentos',d.documentos,portalDocumento,'Nenhum documento foi compartilhado.');
  portalLista('portal-cobrancas',d.cobrancas,portalCobranca,'Nenhuma cobrança foi compartilhada.');
  portalAtivarDownloads(document.getElementById('portal-documentos'),d.documentos);
  ativarListasCompletas();
 }catch(err){
  toast(err.message,'error');
  document.getElementById('portal-kpis').textContent='Não foi possível carregar o portal.';
  for(const id of ['portal-processos','portal-agenda','portal-documentos','portal-cobrancas']){
   const el=document.getElementById(id);if(el)el.innerHTML='<li class="portal-error">Falha ao consultar suas informações. Atualize a página e tente novamente.</li>';
  }
 }
});

// "Ver todos" carrega a lista completa no mesmo painel (o resumo traz só os mais recentes).
function ativarListasCompletas(){
 for(const botao of document.querySelectorAll('[data-portal-todos]')){
  botao.onclick=async()=>{
   const docs=botao.dataset.portalTodos==='documentos',id=docs?'portal-documentos':'portal-agenda',el=document.getElementById(id);
   botao.disabled=true;el.setAttribute('aria-busy','true');
   try{
    const lista=await api(docs?'/portal/documentos':'/portal/compromissos');
    portalLista(id,lista,docs?portalDocumento:portalCompromisso,docs?'Nenhum documento foi compartilhado com você.':'Nenhum compromisso futuro foi compartilhado com você.');
    if(docs)portalAtivarDownloads(el,lista);
    botao.hidden=true;
    const total=document.createElement('span');total.textContent=lista.length+(docs?' documento(s)':' compromisso(s)');botao.after(total);
   }catch(err){toast(err.message,'error');botao.disabled=false;}
   finally{el.setAttribute('aria-busy','false');}
  };
 }
}
