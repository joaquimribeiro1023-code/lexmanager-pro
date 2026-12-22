// Publicações do DJEN: OABs monitoradas e intimações recebidas (API /publicacoes).
// O texto vem do servidor já convertido em texto puro e aqui é sempre escapado (esc).
const UFS_OAB=['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
function dataCurta(v){if(!v)return '—';const [a,m,d]=String(v).slice(0,10).split('-');return `${d}/${m}/${a}`;}
// Prazo novo já preenchido com o processo, o título e a origem (a pessoa confere e escolhe a data).
function linkNovoPrazo(p){
 const qs=new URLSearchParams({novo:'1'});
 if(p.processo_id)qs.set('processo',String(p.processo_id));
 qs.set('titulo',`${p.tipo_documento||p.tipo_comunicacao||'Intimação'} · ${p.numero_processo_mascara||'processo'}`.slice(0,180));
 qs.set('origem',`DJEN ${dataCurta(p.data_disponibilizacao)} · ${p.sigla_tribunal||''} · ${p.orgao||''}`.slice(0,255));
 return 'prazos.html?'+qs.toString();
}
function cartaoPublicacao(p,podeGerir){
 const lida=!!p.lida_em,processo=p.processo_id
  ?`<a href="processo.html?id=${Number(p.processo_id)}">${esc(p.processo_numero||p.numero_processo_mascara)}</a>${p.processo_titulo?` <span class="muted">· ${esc(p.processo_titulo)}</span>`:''}`
  :`${esc(p.numero_processo_mascara||'Sem número')} <span class="pub-sem-processo">não cadastrado</span>`;
 const texto=String(p.texto||''),longo=texto.length>420;
 return `<article class="pub-item${lida?' pub-item--lida':''}" data-id="${Number(p.id)}">
  <header class="pub-item__topo"><span class="pub-data">${esc(dataCurta(p.data_disponibilizacao))}</span><span class="badge">${esc(p.tipo_comunicacao||'Comunicação')}</span>${p.tipo_documento?`<span class="muted">${esc(p.tipo_documento)}</span>`:''}<span class="pub-tribunal">${esc(p.sigla_tribunal||'')}</span></header>
  <p class="pub-processo"><strong>Processo:</strong> ${processo}</p>
  <p class="pub-orgao muted">${esc(p.orgao||'')}${p.classe?` · ${esc(p.classe)}`:''}</p>
  ${p.partes?`<p class="pub-partes"><strong>Partes:</strong> ${esc(p.partes)}</p>`:''}
  <div class="pub-texto${longo?' pub-texto--curto':''}" id="pub-texto-${Number(p.id)}">${esc(texto)}</div>
  ${longo?`<button type="button" class="btn-link" data-expandir="${Number(p.id)}" aria-expanded="false" aria-controls="pub-texto-${Number(p.id)}">Ler tudo</button>`:''}
  <footer class="pub-acoes">
   <button type="button" class="btn ${lida?'btn-light':'btn-primary'}" data-lida="${lida?'0':'1'}">${lida?'Marcar como não lida':'Marcar como lida'}</button>
   <a class="btn btn-light" href="${esc(linkNovoPrazo(p))}">Criar prazo</a>
   ${!p.processo_id&&podeGerir&&p.numero_processo_mascara?`<a class="btn btn-light" href="processos.html?novo=1">Cadastrar processo</a>`:''}
   ${p.link?`<a class="btn-link" href="${esc(p.link)}" target="_blank" rel="noopener noreferrer">Ver no tribunal ↗</a>`:''}
   ${lida&&p.lida_por_nome?`<span class="muted pub-lida-por">Lida por ${esc(p.lida_por_nome)}</span>`:''}
  </footer></article>`;
}
document.addEventListener('DOMContentLoaded',async()=>{
 if(!await iniciarPagina('publicacoes',['ADMIN','ADVOGADO','ESTAGIARIO','SECRETARIA']))return;
 const $=id=>document.getElementById(id),u=usuarioAtual(),podeGerir=['ADMIN','ADVOGADO'].includes(u?.papel);
 let situacao='nao_lidas',busca='',cursor=null,itens=[],versao=0;
 $('pub-uf').innerHTML=UFS_OAB.map(uf=>`<option${uf==='SP'?' selected':''}>${uf}</option>`).join('');
 $('pub-termo-form').hidden=!podeGerir;$('pub-buscar').hidden=!podeGerir;

 async function carregarTermos(){
  try{
   const r=await api('/publicacoes/termos');
   $('pub-termos-estado').textContent=r.sincronizando?'Buscando publicações agora…':'';
   $('pub-termos').innerHTML=r.itens.length?`<ul class="pub-termos-lista">${r.itens.map(t=>`<li><strong>OAB ${esc(t.numero_oab)}/${esc(t.uf_oab)}</strong>${t.nome?` · ${esc(t.nome)}`:''}<small class="muted">${t.ultima_consulta_em?`Última busca: ${esc(dataBR(t.ultima_consulta_em))}`:'Primeira busca pendente'}</small>${t.ultimo_erro?`<small class="pub-erro">${esc(t.ultimo_erro)}</small>`:''}${podeGerir?`<button type="button" class="btn-link" data-remover-termo="${Number(t.id)}">Parar de monitorar</button>`:''}</li>`).join('')}</ul>`
    :`<p class="muted">${podeGerir?'Cadastre a OAB de cada advogado do escritório para receber as publicações automaticamente.':'Nenhuma OAB monitorada. Peça a um advogado ou ao administrador para cadastrar.'}</p>`;
   return r;
  }catch(err){$('pub-termos').innerHTML=`<p class="pub-erro">${esc(err.status===503?'O banco precisa da migração das publicações (veja o README).':err.message)}</p>`;return null;}
 }
 async function carregar(mais=false){
  const atual=++versao;
  if(!mais){cursor=null;itens=[];$('pub-lista').innerHTML='<div class="loading">Carregando...</div>';}
  const qs=new URLSearchParams({situacao});if(busca)qs.set('q',busca);if(mais&&cursor)qs.set('antes',String(cursor));
  try{
   const r=await api('/publicacoes?'+qs.toString());if(atual!==versao)return;
   itens=mais?[...itens,...r.itens]:r.itens;cursor=r.proximoCursor;
   $('pub-total').textContent=`${r.total} publicação(ões)${situacao==='nao_lidas'?' não lida(s)':''}`;
   $('pub-lista').innerHTML=itens.length?itens.map(p=>cartaoPublicacao(p,podeGerir)).join(''):placeholder('✓',situacao==='nao_lidas'?'Nenhuma publicação nova':'Nenhuma publicação encontrada',situacao==='nao_lidas'?'Tudo lido por aqui.':'Cadastre uma OAB acima ou aguarde a próxima busca.');
   $('pub-mais').hidden=!cursor;$('pub-ler-todas').hidden=situacao!=='nao_lidas'||!itens.length;
  }catch(err){if(atual!==versao)return;$('pub-lista').innerHTML=placeholder('!','Publicações indisponíveis',err.status===503?'O banco precisa da migração das publicações (veja o README).':err.message);}
 }
 document.querySelector('.leg-tabs').onclick=e=>{const b=e.target.closest('[data-situacao]');if(!b)return;situacao=b.dataset.situacao;document.querySelectorAll('.leg-tab').forEach(x=>x.setAttribute('aria-selected',String(x===b)));carregar();};
 let espera;$('pub-busca').addEventListener('input',e=>{clearTimeout(espera);espera=setTimeout(()=>{busca=e.target.value.trim();carregar();},300);});
 $('pub-mais').onclick=()=>carregar(true);
 $('pub-ler-todas').onclick=async()=>{
  const ids=itens.filter(p=>!p.lida_em).map(p=>p.id).slice(0,100);if(!ids.length)return;
  if(!confirm(`Marcar ${ids.length} publicação(ões) como lida(s)? Confira se todas foram analisadas.`))return;
  try{const r=await api('/publicacoes/lidas',{method:'POST',body:{ids}});toast(r.mensagem);carregar();atualizarContadorPublicacoes?.();}catch(err){toast(err.message,'error');}
 };
 $('pub-lista').onclick=async e=>{
  const exp=e.target.closest('[data-expandir]');
  if(exp){const t=$('pub-texto-'+exp.dataset.expandir);const aberto=t.classList.toggle('pub-texto--curto')===false;exp.textContent=aberto?'Mostrar menos':'Ler tudo';exp.setAttribute('aria-expanded',String(aberto));return;}
  const b=e.target.closest('[data-lida]');if(!b)return;
  const id=Number(b.closest('[data-id]').dataset.id),lida=b.dataset.lida==='1';b.disabled=true;
  try{await api(`/publicacoes/${id}/lida`,{method:'PATCH',body:{lida}});toast(lida?'Marcada como lida':'Voltou para não lidas');await carregar();atualizarContadorPublicacoes?.();}
  catch(err){toast(err.message,'error');b.disabled=false;}
 };
 $('pub-termos').onclick=async e=>{
  const b=e.target.closest('[data-remover-termo]');if(!b)return;
  if(!confirm('Parar de monitorar esta OAB? As publicações já recebidas continuam na lista.'))return;
  try{const r=await api('/publicacoes/termos/'+Number(b.dataset.removerTermo),{method:'DELETE'});toast(r.mensagem);carregarTermos();}catch(err){toast(err.message,'error');}
 };
 $('pub-termo-form').onsubmit=async e=>{
  e.preventDefault();const f=e.target,botao=f.querySelector('[type=submit]');botao.disabled=true;
  try{
   const r=await api('/publicacoes/termos',{method:'POST',body:{numero_oab:f.numero_oab.value.trim(),uf_oab:f.uf_oab.value,nome:f.nome.value.trim()}});
   toast(r.mensagem);f.reset();$('pub-uf').value='SP';await carregarTermos();acompanhar();
  }catch(err){toast(err.message,'error');}finally{botao.disabled=false;}
 };
 $('pub-buscar').onclick=async()=>{
  $('pub-buscar').disabled=true;
  try{const r=await api('/publicacoes/sincronizar',{method:'POST'});toast(r.mensagem);await carregarTermos();acompanhar();}
  catch(err){toast(err.message,'error');}finally{$('pub-buscar').disabled=false;}
 };
 // Enquanto a busca roda no servidor, confere a cada 10 s e atualiza a lista quando termina.
 let acompanhando=false;
 async function acompanhar(){
  if(acompanhando)return;acompanhando=true;
  try{for(let i=0;i<60;i++){await new Promise(r=>setTimeout(r,10_000));const r=await carregarTermos();if(!r?.sincronizando)break;}}
  finally{acompanhando=false;carregar();atualizarContadorPublicacoes?.();}
 }
 const termos=await carregarTermos();
 await carregar();
 if(termos?.sincronizando)acompanhar();
});
