let cobrancasPortal=[],cursorCobrancas=null,maisCobrancas=false,carregandoCobrancas=false,versaoCobrancas=0,falhaCobrancasMais=false;
const $cobrancas=id=>document.getElementById(id);
function resumoCobrancasPortal(itens){
 const resumo={pendente:0,vencido:0,pago:0};
 for(const item of itens){const valor=Math.round(Number(item.valor)*100);if(!Number.isFinite(valor))continue;
  if(item.status==='PAGO')resumo.pago+=valor;
  else if(item.status==='PENDENTE'){resumo.pendente+=valor;if(portalCobrancaVencida(item))resumo.vencido+=valor;}
 }
 return resumo;
}
function renderCobrancasPortal(){
 const resumo=resumoCobrancasPortal(cobrancasPortal);
 const cartoes=[['Pendente',resumo.pendente,'Inclui valores vencidos'],['Vencido',resumo.vencido,'Pendentes com vencimento anterior a hoje'],['Pago',resumo.pago,'Pagamentos registrados pelo escritório']];
 $cobrancas('cobrancas-resumo').innerHTML=cartoes.map(([titulo,centavos,nota])=>`<article class="kpi"><small>${esc(titulo)}</small><strong>${esc(dinheiro(centavos/100))}</strong><span class="kpi-footer">${esc(nota)}</span></article>`).join('');
 $cobrancas('cobrancas-resumo').hidden=false;
 portalLista('cobrancas-lista',cobrancasPortal,portalCobranca,'Nenhuma cobrança compartilhada corresponde a esta situação.');
 $cobrancas('cobrancas-contagem').textContent=`${cobrancasPortal.length} cobrança(s) carregada(s)${maisCobrancas?' · há mais registros':''}`;
 $cobrancas('cobrancas-mais').hidden=!maisCobrancas;
}
async function carregarCobrancasPortal(adicionar=false){
 if(adicionar&&carregandoCobrancas)return;
 const versao=++versaoCobrancas;carregandoCobrancas=true;falhaCobrancasMais=adicionar;
 const lista=$cobrancas('cobrancas-lista'),mais=$cobrancas('cobrancas-mais'),erro=$cobrancas('cobrancas-erro');
 erro.hidden=true;$cobrancas('cobrancas-tentar').hidden=true;lista.setAttribute('aria-busy','true');mais.disabled=true;mais.textContent='Carregando…';
 if(!adicionar){cobrancasPortal=[];cursorCobrancas=null;maisCobrancas=false;$cobrancas('cobrancas-resumo').hidden=true;mais.hidden=true;lista.innerHTML='<li class="portal-loading">Carregando cobranças…</li>';$cobrancas('cobrancas-contagem').textContent='Carregando cobranças…';}
 try{
  const query=new URLSearchParams();const situacao=$cobrancas('cobrancas-situacao').value;
  if(situacao)query.set('situacao',situacao);
  if(adicionar&&cursorCobrancas)query.set('antes',String(cursorCobrancas));
  const pagina=await api('/portal/cobrancas'+(query.size?'?'+query.toString():''));
  if(versao!==versaoCobrancas)return;
  if(!Array.isArray(pagina))throw Error('Não foi possível ler suas cobranças. Tente novamente.');
  const ultimo=pagina.length?Number(pagina[pagina.length-1].id):null;
  if(pagina.length&&(!Number.isSafeInteger(ultimo)||ultimo<1||(adicionar&&ultimo>=cursorCobrancas)))throw Error('Não foi possível continuar a lista. Atualize as cobranças.');
  const ids=new Set(cobrancasPortal.map(x=>String(x.id)));cobrancasPortal.push(...pagina.filter(x=>!ids.has(String(x.id))));
  if(ultimo)cursorCobrancas=ultimo;maisCobrancas=pagina.length===50;renderCobrancasPortal();
 }catch(falha){
  if(versao!==versaoCobrancas)return;
  erro.textContent=falha.message||'Não foi possível carregar suas cobranças. Tente novamente.';erro.hidden=false;$cobrancas('cobrancas-tentar').hidden=false;
  if(!adicionar){lista.innerHTML='';$cobrancas('cobrancas-contagem').textContent='Cobranças indisponíveis';}mais.hidden=true;
 }finally{
  if(versao===versaoCobrancas){carregandoCobrancas=false;lista.setAttribute('aria-busy','false');mais.disabled=false;mais.textContent='Carregar mais cobranças';}
 }
}
document.addEventListener('DOMContentLoaded',async()=>{
 if(!await iniciarPortalCliente())return;
 const filtroInicial=new URLSearchParams(location.search).get('situacao');
 if(['PENDENTE','PAGO','VENCIDO'].includes(filtroInicial))$cobrancas('cobrancas-situacao').value=filtroInicial;
 $cobrancas('cobrancas-filtros').addEventListener('submit',e=>{e.preventDefault();carregarCobrancasPortal();});
 $cobrancas('cobrancas-atualizar').addEventListener('click',()=>carregarCobrancasPortal());
 $cobrancas('cobrancas-mais').addEventListener('click',()=>carregarCobrancasPortal(true));
 $cobrancas('cobrancas-tentar').addEventListener('click',()=>carregarCobrancasPortal(falhaCobrancasMais));
 await carregarCobrancasPortal();
});
