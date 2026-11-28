// Componentes de leitura do portal; a API valida a propriedade de cada registro.
async function iniciarPortalCliente(){
 if(!await protegerPagina(['CLIENTE']))return false;
 const u=usuarioAtual();
 const nome=document.getElementById('portal-user');if(nome)nome.textContent=u.nome;
 const sairBtn=document.getElementById('portal-sair');if(sairBtn)sairBtn.onclick=sair;
 return true;
}
function portalProcessoLink(id){
 const n=Number(id);
 return Number.isSafeInteger(n)&&n>0?`portal-processo.html?id=${n}`:'portal.html';
}
function portalLista(id,itens,render,vazio='Nenhuma informação disponível no momento.'){
 const el=document.getElementById(id);if(!el)return;
 el.innerHTML=itens.length?itens.map(render).join(''):`<li class="portal-empty">${esc(vazio)}</li>`;
}
function portalCompromisso(x){
 const numero=x.processo_numero?`<small>Processo ${esc(x.processo_numero)}</small>`:'';
 const link=x.processo_id?`<a class="portal-anchor" href="${portalProcessoLink(x.processo_id)}">Ver processo →</a>`:'';
 return `<li><strong class="portal-item-title">${esc(x.titulo)}</strong><small>${esc(dataBR(x.inicio))} · ${esc(x.tipo?rotulo(x.tipo):'Compromisso')}</small>${x.local?`<small>Local: ${esc(x.local)}</small>`:''}${numero}${link}</li>`;
}
function portalDocumento(x){
 const numero=x.processo_numero?`<small>Processo ${esc(x.processo_numero)}</small>`:'';
 const link=x.processo_id?`<a class="portal-anchor" href="${portalProcessoLink(x.processo_id)}">Ver processo →</a>`:'';
 return `<li><strong class="portal-item-title portal-filename">${esc(x.nome_original)}</strong>${numero}<small>Disponível para download</small><button type="button" class="file-open" data-doc-id="${Number(x.id)}">Baixar documento ↓</button> ${link}</li>`;
}
function portalCobrancaVencida(x){
 return x.status==='PENDENTE'&&!!x.vencimento&&diasAte(String(x.vencimento).slice(0,10))<0;
}
function portalCobranca(x){
 const situacao=portalCobrancaVencida(x)?selo('Vencido','perigo'):tag(x.status);
 return `<li><div class="portal-charge-heading"><strong class="portal-item-title">${esc(x.descricao)}</strong>${situacao}</div><small>Valor: ${esc(dinheiro(x.valor))} · Vencimento: ${esc(dataBR(x.vencimento))}</small></li>`;
}
async function portalBaixarDocumento(id,nome){
 // O cookie é HttpOnly. A autorização acontece novamente no endpoint de download.
 const r=await fetch(window.LEX_API_BASE+`/portal/documentos/${encodeURIComponent(id)}/baixar`,{
  credentials:'same-origin',headers:{'X-Lex-Request':'1'}
 });
 if(!r.ok){const err=await r.json().catch(()=>({}));throw Error(err.erro||'Arquivo não disponível');}
 const url=URL.createObjectURL(await r.blob());
 try{const a=document.createElement('a');a.href=url;a.download=nome;a.style.display='none';document.body.appendChild(a);a.click();a.remove();}
 finally{setTimeout(()=>URL.revokeObjectURL(url),2000);}
}
function portalAtivarDownloads(elemento,itens){
 elemento.addEventListener('click',async e=>{
  const botao=e.target.closest('[data-doc-id]');if(!botao||!elemento.contains(botao))return;
  const id=botao.dataset.docId;
  const doc=itens.find(x=>String(x.id)===id);if(!doc)return;
  botao.disabled=true;
  try{await portalBaixarDocumento(id,doc.nome_original);}catch(err){toast(err.message,'error');}
  finally{botao.disabled=false;}
 });
}
