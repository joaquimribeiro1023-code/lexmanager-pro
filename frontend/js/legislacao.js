document.addEventListener('DOMContentLoaded',async()=>{
 if(!await iniciarPagina('legislacao'))return;
 const $=id=>document.getElementById(id);
 const podeEscrever=['ADMIN','ADVOGADO'].includes(usuarioAtual().papel);
 if(podeEscrever)document.querySelectorAll('.pode-escrever').forEach(el=>el.hidden=false);
 const nomeNorma=n=>n.apelido||`${n.tipo.replaceAll('_',' ')} ${n.numero}`;
 const refNorma=n=>`${n.tipo.replaceAll('_',' ')} ${n.numero}/${String(n.data_norma).slice(0,4)}`;
 const links=n=>`${n.url_texto?`<a href="${esc(n.url_texto)}" target="_blank" rel="noopener noreferrer">Texto oficial ↗</a>`:''}<a href="${esc(n.link_lexml)}" target="_blank" rel="noopener noreferrer">LexML ↗</a>`;

 // Abas, com a aba atual guardada no endereço (#processo, #feriados...).
 const abas=[...document.querySelectorAll('.leg-tab')];
 function abrirAba(nome){
  if(!abas.some(a=>a.dataset.aba===nome&&!a.hidden))nome='normas';
  abas.forEach(a=>{const ativa=a.dataset.aba===nome;a.setAttribute('aria-selected',String(ativa));a.tabIndex=ativa?0:-1;$('painel-'+a.dataset.aba).hidden=!ativa;});
  history.replaceState(null,'','#'+nome);
 }
 abas.forEach(a=>a.onclick=()=>abrirAba(a.dataset.aba));

 // Catálogo
 let normas=[];
 async function buscarNormas(){
  const q=$('busca-norma').value.trim();
  document.querySelectorAll('.leg-chip').forEach(c=>c.setAttribute('aria-pressed',String(c.dataset.atalho===q)));
  try{
   const r=await api('/legislacao/normas'+(q?'?q='+encodeURIComponent(q):''));
   if(!q){normas=r.normas;$('vinculo-norma').innerHTML='<option value="">Selecione a norma</option>'+normas.map(n=>`<option value="${Number(n.id)}">${esc(nomeNorma(n))} — ${esc(refNorma(n))}</option>`).join('');}
   $('lista-normas').innerHTML=r.normas.length?`<div class="leg-grid">${r.normas.map(n=>`<article class="leg-card"><div class="leg-ref">${esc(refNorma(n))} · ${tag(n.geral?'CATÁLOGO':'ESCRITÓRIO')}</div><h4>${esc(nomeNorma(n))}</h4><p>${esc(n.resumo)}</p><div class="leg-actions">${links(n)}${podeEscrever?`<button class="btn btn-light btn-sm" type="button" data-vincular="${Number(n.id)}">Vincular a processo</button>`:''}</div></article>`).join('')}</div>`
    :vazio('Nenhuma norma encontrada',podeEscrever?'Tente outro termo ou use a aba “Cadastrar norma”.':'Tente outro termo.');
  }catch(e){$('lista-normas').innerHTML=vazio('Erro ao carregar',e.message);}
 }
 let espera;$('busca-norma').addEventListener('input',()=>{clearTimeout(espera);espera=setTimeout(buscarNormas,300);});
 $('form-busca').onsubmit=e=>{e.preventDefault();buscarNormas();};
 document.querySelectorAll('.leg-chip').forEach(c=>c.onclick=()=>{$('busca-norma').value=c.dataset.atalho;buscarNormas();});

 // Normas do processo
 async function carregarVinculos(){
  const pid=Number($('processo-sel').value);
  $('form-vinculo').hidden=!pid||!podeEscrever;
  $('contagem-vinculos').hidden=true;
  if(!pid){$('lista-vinculos').innerHTML=vazio('Escolha um processo para ver a legislação dele');return;}
  try{
   const r=await api(`/legislacao/processos/${pid}/normas`);
   $('contagem-vinculos').textContent=String(r.vinculos.length);$('contagem-vinculos').hidden=!r.vinculos.length;
   $('lista-vinculos').innerHTML=r.vinculos.length?`<div class="leg-grid">${r.vinculos.map(v=>`<article class="leg-card"><div class="leg-ref">${esc(refNorma(v))}</div><h4>${esc(nomeNorma(v))}</h4>${v.dispositivo?`<span class="leg-dispositivo">${esc(v.dispositivo)}</span>`:''}<p>${esc(v.observacao||v.resumo)}</p><div class="leg-actions">${links(v)}${podeEscrever?`<button class="btn btn-light btn-sm" type="button" data-remover-vinculo="${Number(v.id)}">Remover</button>`:''}</div></article>`).join('')}</div>`
    :vazio('Nenhuma norma ligada a este processo ainda',podeEscrever?'Use o formulário acima para adicionar a primeira.':'');
  }catch(e){$('lista-vinculos').innerHTML=vazio('Erro ao carregar',e.message);}
 }
 $('processo-sel').onchange=carregarVinculos;
 $('form-vinculo').onsubmit=async e=>{
  e.preventDefault();
  try{
   await api(`/legislacao/processos/${Number($('processo-sel').value)}/normas`,{method:'POST',body:{norma_id:Number($('vinculo-norma').value),dispositivo:$('vinculo-dispositivo').value,observacao:$('vinculo-obs').value}});
   toast('Norma adicionada ao processo');e.target.reset();carregarVinculos();
  }catch(err){toast(err.message,'error');}
 };

 // Feriados e dias sem expediente
 let ano=new Date().getFullYear();
 async function carregarAno(){
  $('ano-atual').textContent=String(ano);
  try{
   const [f,dias]=await Promise.all([api(`/legislacao/feriados?ano=${ano}${$('jf').checked?'&justicaFederal=1':''}`),api(`/legislacao/dias-sem-expediente?ano=${ano}`)]);
   $('lista-feriados').innerHTML=`<ul class="leg-list">${f.feriados.map(x=>`<li class="${x.confirmar?'leg-confirmar':''}">${caixaData(x.data)}<div class="leg-info"><strong>${esc(x.nome)}${x.confirmar?' '+tag('CONFIRMAR'):''}</strong><span>${esc(x.fundamento)}</span></div></li>`).join('')}</ul>`;
   $('lista-dias').innerHTML=dias.length?`<ul class="leg-list">${dias.map(d=>`<li>${caixaData(d.dia)}<div class="leg-info"><strong>${esc(d.descricao)}</strong><span>${esc(d.abrangencia)} · ${esc(d.fundamento)}</span></div>${podeEscrever?`<button class="btn btn-light btn-sm" type="button" data-remover-dia="${Number(d.id)}" aria-label="Excluir ${esc(d.descricao)} de ${esc(diaBR(d.dia))}">Excluir</button>`:''}</li>`).join('')}</ul>`
    :vazio(`Nenhum dia cadastrado em ${ano}`,podeEscrever?'Cadastre feriados locais e suspensões abaixo.':'');
  }catch(e){$('lista-feriados').innerHTML=vazio('Erro ao carregar',e.message);}
 }
 $('ano-anterior').onclick=()=>{ano--;carregarAno();};
 $('ano-seguinte').onclick=()=>{ano++;carregarAno();};
 $('jf').onchange=carregarAno;
 $('form-dia').onsubmit=async e=>{
  e.preventDefault();
  try{
   await api('/legislacao/dias-sem-expediente',{method:'POST',body:{dia:$('dia-data').value,descricao:$('dia-descricao').value,abrangencia:$('dia-abrangencia').value,fundamento:$('dia-fundamento').value}});
   toast('Dia sem expediente cadastrado');ano=Number($('dia-data').value.slice(0,4))||ano;e.target.reset();carregarAno();
  }catch(err){toast(err.message,'error');}
 };

 // Nova norma do escritório
 $('form-norma').onsubmit=async e=>{
  e.preventDefault();
  try{
   await api('/legislacao/normas',{method:'POST',body:{urn:$('norma-urn').value,tipo:$('norma-tipo').value,numero:$('norma-numero').value,data_norma:$('norma-data').value,apelido:$('norma-apelido').value,resumo:$('norma-resumo').value,url_texto:$('norma-url').value}});
   toast('Norma cadastrada no catálogo do escritório');e.target.reset();$('busca-norma').value='';await buscarNormas();abrirAba('normas');
  }catch(err){toast(err.message,'error');}
 };

 // Botões dentro das listas: a CSP bloqueia onclick inline, então usamos delegação.
 document.addEventListener('click',async e=>{
  const vinc=e.target.closest('[data-vincular]'),v=e.target.closest('[data-remover-vinculo]'),d=e.target.closest('[data-remover-dia]');
  if(vinc){
   abrirAba('processo');$('vinculo-norma').value=vinc.dataset.vincular;
   if(!$('processo-sel').value){$('processo-sel').focus();toast('Agora escolha o processo');}else $('vinculo-dispositivo').focus();
   return;
  }
  if(!v&&!d)return;
  try{
   if(v){await api(`/legislacao/processos-normas/${Number(v.dataset.removerVinculo)}`,{method:'DELETE'});toast('Norma removida do processo');carregarVinculos();}
   else{await api(`/legislacao/dias-sem-expediente/${Number(d.dataset.removerDia)}`,{method:'DELETE'});toast('Registro excluído');carregarAno();}
  }catch(err){toast(err.message,'error');}
 });

 abrirAba(location.hash.slice(1));
 try{
  const procs=await listarOpcoes('/processos');
  $('processo-sel').innerHTML='<option value="">Selecione um processo</option>'+procs.map(p=>`<option value="${Number(p.id)}">${esc(p.numero)} · ${esc(p.titulo)}</option>`).join('');
  // Vindo da tela de Processos: legislacao.html?processo=ID#processo
  const pedido=new URLSearchParams(location.search).get('processo');
  if(pedido&&procs.some(p=>String(p.id)===pedido)){$('processo-sel').value=pedido;abrirAba('processo');}
 }catch(e){toast(e.message,'error');}
 // Quando o vínculo foi pedido antes de a lista de processos carregar, mostra o formulário assim que houver processo.
 $('processo-sel').addEventListener('change',()=>{if(podeEscrever&&$('vinculo-norma').value)$('vinculo-dispositivo').focus();});
 buscarNormas();carregarVinculos();carregarAno();
});
