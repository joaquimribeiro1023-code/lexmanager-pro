const armazenamento=mb=>{const n=Number(mb)||0;return n>=1024?`${(n/1024).toLocaleString('pt-BR',{maximumFractionDigits:1})} GB`:`${n} MB`;};
const limiteEquipe=plano=>plano.limite_funcionarios_ativo===false?`Limite de funcionários suspenso durante os testes (limite registrado: ${Number(plano.max_usuarios)} usuários).`:`Até ${Number(plano.max_usuarios)} usuários.`;
document.addEventListener('DOMContentLoaded',async()=>{
 if(!await iniciarPagina('assinatura'))return;
 const box=document.getElementById('plan-info'),lista=document.getElementById('planos-list');
 const admin=usuarioAtual().papel==='ADMIN';
 let assinatura=null,config=null;
 try{
  const chamadas=[api('/assinatura'),api('/assinatura/planos')];if(admin)chamadas.push(api('/cobranca/estado'));
  const resultados=await Promise.all(chamadas);
  assinatura=resultados[0];const planos=resultados[1];config=resultados[2]||null;
  box.innerHTML=assinatura?`<div class="plan-banner"><div><div class="eyebrow">Plano do escritório</div><strong>${esc(assinatura.plano)}</strong><p>${esc(assinatura.escritorio)} · Situação: ${esc(assinatura.status)}</p></div><div>${tag(assinatura.status)}</div></div><p class="muted">${limiteEquipe(assinatura)} ${armazenamento(assinatura.armazenamento_mb)} de armazenamento.</p><p>Validade para alterações: ${esc(dataBR(assinatura.data_fim))}. A consulta e a exportação continuam disponíveis após o cancelamento.</p>`:placeholder('◇','Nenhuma assinatura cadastrada');
  lista.innerHTML=planos.map(x=>`<article class="plan-card"><h3>${esc(x.nome)}</h3><p class="muted">${limiteEquipe(x)} ${armazenamento(x.armazenamento_mb)}</p><strong>${Number(x.preco_mensal)>0?`${dinheiro(x.preco_mensal)} / mês`:'Valor ainda não definido'}</strong></article>`).join('');
  if(admin){
   const area=document.getElementById('billing-action');area.hidden=false;
   const estados={authorized:'Autorizada',pending:'Aguardando autorização',paused:'Pausada',cancelled:'Cancelada',canceled:'Cancelada',creating:'Em criação',creation_unknown:'Confirmação da criação pendente',creation_failed:'Criação recusada'};
   const estado=config?.cobranca?.status_provider;
   const cancelada=['cancelled','canceled'].includes(estado);
   document.getElementById('billing-status').textContent=config?.cobranca?`Situação no provedor: ${estados[estado]||estado} · Última tentativa de atualização: ${config.cobranca.conciliado_em?dataBR(config.cobranca.conciliado_em):'—'}`:'Nenhuma recorrência vinculada ao escritório.';
   document.getElementById('billing-invoices').innerHTML=config?.parcelas?.length?'<h3>Faturas recorrentes</h3><ul>'+config.parcelas.map(p=>`<li>${esc(p.referencia_provider)} · ${dinheiro(p.valor)} · ${esc(p.status_provider)} · Período: ${esc(dataBR(p.competencia_inicio))} a ${esc(dataBR(p.competencia_fim))}</li>`).join('')+'</ul>':'<p class="muted">Sem faturas registradas.</p>';
   const iniciar=document.getElementById('btn-assinar'),sincronizar=document.getElementById('btn-sincronizar'),cancelar=document.getElementById('btn-cancelar');
   iniciar.disabled=!config?.configurado || !assinatura || Number(assinatura.preco_mensal)<=0 || !!config?.cobranca?.preapproval_id&&!cancelada&&estado!=='pending';
   iniciar.textContent=estado==='pending'?'Continuar no Mercado Pago':estado==='creation_unknown'||estado==='creating'?'Localizar autorização pendente':'Iniciar assinatura no Mercado Pago';
   sincronizar.disabled=!config?.configurado||!config?.cobranca;
   cancelar.disabled=!config?.configurado||!config?.cobranca?.preapproval_id||cancelada;
   document.getElementById('billing-warning').textContent=!config?.configurado?'A cobrança ainda não está disponível. Entre em contato com o suporte.':config?.cobranca?.conciliacao_erro?'Não foi possível confirmar a última atualização. Use Atualizar situação ou entre em contato com o suporte.':'A cobrança é recorrente e exige autorização do pagador no Mercado Pago. Confira o preço antes de continuar.';
   document.getElementById('btn-assinar').onclick=async()=>{
    if(!confirm(`Autorizar a criação de uma assinatura recorrente de ${dinheiro(assinatura.preco_mensal)} por mês para o plano ${assinatura.plano}?`))return;
    iniciar.disabled=true;
    try{const res=await api('/cobranca/assinar',{method:'POST',body:{}});location.assign(res.url);}catch(e){toast(e.message,'error');iniciar.disabled=false;}
   };
   document.getElementById('btn-sincronizar').onclick=async()=>{
    sincronizar.disabled=true;
    try{const r=await api('/cobranca/sincronizar',{method:'POST',body:{}});toast(`Situação atualizada: ${estados[r.estado]||r.estado||'sem vínculo'}`);location.reload();}catch(e){toast(e.message,'error');sincronizar.disabled=false;}
   };
   cancelar.onclick=async()=>{
    if(!confirm('Cancelar a cobrança recorrente no Mercado Pago? As alterações serão bloqueadas. Você continuará podendo consultar e exportar seus dados.'))return;
    cancelar.disabled=true;
    try{const r=await api('/cobranca/cancelar',{method:'POST',body:{}});toast(r.mensagem);location.reload();}catch(e){toast(e.message,'error');cancelar.disabled=false;}
   };
  }
 }catch(err){box.innerHTML=placeholder('!','Erro ao carregar',err.message);}
});
