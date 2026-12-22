// Automações do escritório (API /automacoes): regras prontas que o administrador liga e ajusta.
// A tela é montada a partir do catálogo que o servidor envia (título, quando/então e campos).
// Nome curto de cada regra no histórico (vem do catálogo do servidor).
let NOMES_AUTOMACAO={};

function campoAutomacao(tipo,c,valor,equipe){
 const id=`aut-${tipo}-${c.chave}`;
 if(c.tipo==='booleano')return `<label class="aut-check"><input type="checkbox" id="${id}" data-campo="${esc(c.chave)}" data-tipo-campo="booleano"${valor?' checked':''}> ${esc(c.rotulo)}</label>`;
 let controle;
 if(c.tipo==='numero')controle=`<span class="aut-numero"><input type="number" id="${id}" data-campo="${esc(c.chave)}" data-tipo-campo="numero" min="${Number(c.min)}" max="${Number(c.max)}" step="1" required value="${esc(valor)}">${c.sufixo?`<span class="muted">${esc(c.sufixo)}</span>`:''}</span>`;
 else if(c.tipo==='usuario')controle=`<select id="${id}" data-campo="${esc(c.chave)}" data-tipo-campo="usuario"><option value="">${esc(c.ajuda||'—')}</option>${equipe.map(u=>`<option value="${Number(u.id)}"${Number(valor)===Number(u.id)?' selected':''}>${esc(u.nome)}</option>`).join('')}</select>`;
 else controle=`<textarea id="${id}" data-campo="${esc(c.chave)}" data-tipo-campo="lista" rows="4" maxlength="1300">${esc((valor||[]).join('\n'))}</textarea>`;
 return `<div class="field"><label for="${id}">${esc(c.rotulo)}</label>${controle}${c.tipo!=='usuario'&&c.ajuda?`<small class="muted">${esc(c.ajuda)}</small>`:''}</div>`;
}

function cartaoAutomacao(a,equipe,emailOk,horario){
 const estado=a.ultima_execucao_em?`Última verificação: ${esc(dataBR(a.ultima_execucao_em))} — ${esc(a.ultimo_resultado||'')}`:(a.ativo?'Aguardando a primeira verificação':'Desligada');
 return `<form class="panel aut-item${a.ativo?' aut-item--ativa':''}" data-tipo="${esc(a.tipo)}" novalidate>
  <header class="aut-item__topo"><h3>${esc(a.titulo)}</h3>
   <label class="aut-switch"><input type="checkbox" data-ativo${a.ativo?' checked':''} aria-label="Ligar a automação ${esc(a.titulo)}"><span aria-hidden="true"></span><b>${a.ativo?'Ligada':'Desligada'}</b></label></header>
  <dl class="aut-regra"><div><dt>Quando</dt><dd>${esc(a.quando)}</dd></div><div><dt>Então</dt><dd>${esc(a.entao)}</dd></div></dl>
  <p class="muted aut-obs">${esc(a.observacao)}${a.cliente?` <span class="aut-horario">E-mail ao cliente: dias úteis, das ${Number(horario.ini)}h às ${Number(horario.fim)}h.</span>`:''}${(a.cliente||a.tipo==='AUDIENCIA_LEMBRETE')&&!emailOk?' <strong class="pub-erro">E-mail a clientes precisa do envio configurado no servidor.</strong>':''}</p>
  ${a.campos.length?`<div class="aut-campos">${a.campos.map(c=>campoAutomacao(a.tipo,c,a.config[c.chave],equipe)).join('')}</div>`:''}
  <div class="aut-simulacao" hidden aria-live="polite"></div>
  <footer class="aut-item__rodape"><button type="submit" class="btn btn-light">Salvar ajustes</button><button type="button" class="btn-link" data-simular>Simular agora</button>
   <span class="muted aut-estado">${estado}${a.total_execucoes?` · ${a.total_execucoes} ação(ões) no total${a.falhas?`, ${a.falhas} com falha`:''}`:''}</span></footer>
 </form>`;
}

function lerFormularioAutomacao(form){
 const config={};
 for(const el of form.querySelectorAll('[data-campo]')){
  const t=el.dataset.tipoCampo,k=el.dataset.campo;
  if(t==='booleano')config[k]=el.checked;
  else if(t==='numero')config[k]=el.value===''?undefined:Number(el.value);
  else if(t==='usuario')config[k]=el.value?Number(el.value):null;
  else config[k]=el.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 }
 return {ativo:form.querySelector('[data-ativo]').checked,config};
}

document.addEventListener('DOMContentLoaded',async()=>{
 if(!await iniciarPagina('automacoes',['ADMIN']))return;
 const $=id=>document.getElementById(id);

 async function carregar(){
  try{
   const r=await api('/automacoes');
   NOMES_AUTOMACAO=Object.fromEntries(r.itens.map(a=>[a.tipo,a.titulo]));
   $('aut-aviso-email').hidden=r.emailConfigurado||!r.itens.some(a=>a.ativo&&(a.cliente||(a.tipo==='AUDIENCIA_LEMBRETE'&&a.config.avisar_cliente)));
   const grupos=[...new Set(r.itens.map(a=>a.grupo))];
   $('aut-lista').innerHTML=grupos.map(g=>{const itens=r.itens.filter(a=>a.grupo===g);const ligadas=itens.filter(a=>a.ativo).length;
    return `<section class="aut-grupo"><h2>${esc(g)} <small class="muted">${ligadas} de ${itens.length} ligada(s)</small></h2><div class="aut-grade">${itens.map(a=>cartaoAutomacao(a,r.equipe,r.emailConfigurado,r.horarioCliente)).join('')}</div></section>`;}).join('');
  }catch(err){$('aut-lista').innerHTML=placeholder('!','Automações indisponíveis',err.status===503?'O banco precisa da migração das automações (veja o README).':err.message);}
 }
 async function carregarHistorico(){
  try{
   const r=await api('/automacoes/historico');
   $('aut-historico').innerHTML=r.itens.length?`<ul class="aut-hist">${r.itens.map(h=>`<li class="${h.situacao==='FALHA'?'aut-hist--falha':''}"><time>${esc(dataBR(h.criado_em))}</time><span class="badge">${esc(NOMES_AUTOMACAO[h.tipo]||h.tipo)}</span><span>${esc(h.descricao||'')}</span>${h.situacao==='FALHA'?'<strong class="pub-erro">Falhou</strong>':''}</li>`).join('')}</ul>`
    :placeholder('✓','Nada por aqui ainda','As ações das automações aparecem aqui.');
  }catch(err){$('aut-historico').innerHTML=`<p class="pub-erro">${esc(err.status===503?'O banco precisa da migração das automações (veja o README).':err.message)}</p>`;}
 }
 async function salvar(form,origem){
  const corpo=lerFormularioAutomacao(form);
  const botoes=form.querySelectorAll('button,[data-ativo]');botoes.forEach(b=>b.disabled=true);
  try{const r=await api('/automacoes/'+encodeURIComponent(form.dataset.tipo),{method:'PUT',body:corpo});toast(r.mensagem);await carregar();}
  catch(err){
   toast(err.message,'error');
   if(origem==='switch'){const sw=form.querySelector('[data-ativo]');sw.checked=!sw.checked;}
   botoes.forEach(b=>b.disabled=false);
  }
 }
 $('aut-lista').addEventListener('click',async e=>{
  const b=e.target.closest('[data-simular]');if(!b)return;
  const form=b.closest('form'),caixa=form.querySelector('.aut-simulacao');b.disabled=true;caixa.hidden=false;caixa.innerHTML='<span class="muted">Simulando...</span>';
  try{
   const r=await api('/automacoes/'+encodeURIComponent(form.dataset.tipo)+'/simular',{method:'POST',body:{config:lerFormularioAutomacao(form).config}});
   caixa.innerHTML=`<strong>${esc(r.mensagem)}</strong>${r.amostra.length?`<ul>${r.amostra.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>${r.feitas>r.amostra.length?`<small class="muted">e mais ${r.feitas-r.amostra.length}</small>`:''}`:''}${r.observacao?`<small class="muted">${esc(r.observacao)}</small>`:''}<small class="muted">Simulação: nada foi gravado nem enviado.</small>`;
  }catch(err){caixa.innerHTML=`<span class="pub-erro">${esc(err.message)}</span>`;}
  finally{b.disabled=false;}
 });
 $('aut-lista').addEventListener('change',e=>{const sw=e.target.closest('[data-ativo]');if(sw)salvar(sw.closest('form'),'switch');});
 $('aut-lista').addEventListener('submit',e=>{e.preventDefault();salvar(e.target,'form');});
 $('aut-executar').onclick=async()=>{
  const b=$('aut-executar');b.disabled=true;
  try{const r=await api('/automacoes/executar',{method:'POST'});toast(r.mensagem);await Promise.all([carregar(),carregarHistorico()]);}
  catch(err){toast(err.message,'error');}finally{b.disabled=false;}
 };
 await Promise.all([carregar(),carregarHistorico()]);
});
