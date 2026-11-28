// Relatórios: fluxo de caixa do ano (Administrador e Financeiro) e horas/rentabilidade por cliente
// (Administrador, Advogado e Financeiro). Os números vêm prontos da API; aqui só se formata.
const MESES_NOMES=['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
function linhaValor(v,tom){return `<td class="num ${tom||''}">${esc(dinheiro(v))}</td>`;}
function barrasFluxo(meses){
 const max=Math.max(1,...meses.flatMap(m=>[m.receita,m.despesa]));
 return `<div class="rel-barras" role="img" aria-label="Receitas e despesas realizadas por mês">${meses.map(m=>`<div class="rel-mes"><div class="rel-par"><span class="rel-barra receita" style="height:${Math.round(m.receita/max*100)}%"></span><span class="rel-barra despesa" style="height:${Math.round(m.despesa/max*100)}%"></span></div><small>${MESES_NOMES[m.mes-1]}</small></div>`).join('')}</div>
 <p class="rel-legenda"><span class="ponto receita"></span> Receitas pagas <span class="ponto despesa"></span> Despesas pagas</p>`;
}
function tabelaGrupos(titulo,lista){
 if(!lista.length)return `<section class="panel"><div class="panel-head"><h3>${esc(titulo)}</h3></div>${vazio('Nada pago no ano ainda')}</section>`;
 return `<section class="panel"><div class="panel-head"><h3>${esc(titulo)}</h3></div><div class="table-wrap"><table><thead><tr><th>Nome</th><th class="num">Receitas</th><th class="num">Despesas</th><th class="num">Resultado</th></tr></thead><tbody>${lista.map(g=>`<tr><td><strong>${esc(g.nome)}</strong></td>${linhaValor(g.receita)}${linhaValor(g.despesa)}${linhaValor(g.resultado,g.resultado<0?'neg':'pos')}</tr>`).join('')}</tbody></table></div></section>`;
}
async function carregarFluxo(ano){
 const alvo=document.getElementById('rel-fluxo');alvo.innerHTML='<div class="loading">Carregando fluxo de caixa...</div>';
 try{
  const r=await api('/relatorios/fluxo?ano='+ano);
  alvo.innerHTML=`<section class="admin-stat-grid fin-resumo" aria-label="Resultado do ano">
   <div class="admin-stat admin-stat-mint"><small>Receitas pagas em ${r.ano}</small><strong>${esc(dinheiro(r.total.receita))}</strong></div>
   <div class="admin-stat admin-stat-slate"><small>Despesas pagas</small><strong>${esc(dinheiro(r.total.despesa))}</strong></div>
   <div class="admin-stat ${r.total.resultado<0?'admin-stat-amber':'admin-stat-indigo'}"><small>Resultado</small><strong>${esc(dinheiro(r.total.resultado))}</strong></div></section>
  <section class="panel"><div class="panel-head"><h3>Fluxo de caixa ${r.ano}</h3><span>${esc(r.nota)}</span></div><div class="panel-body">${barrasFluxo(r.meses)}</div>
   <div class="table-wrap"><table><thead><tr><th>Mês</th><th class="num">Previsto a receber</th><th class="num">Previsto a pagar</th><th class="num">Recebido</th><th class="num">Pago</th><th class="num">Saldo do mês</th><th class="num">Acumulado</th></tr></thead>
   <tbody>${r.meses.map(m=>`<tr><td><strong>${MESES_NOMES[m.mes-1]}</strong></td>${linhaValor(m.previstoReceita)}${linhaValor(m.previstoDespesa)}${linhaValor(m.receita)}${linhaValor(m.despesa)}${linhaValor(m.saldo,m.saldo<0?'neg':'')}${linhaValor(m.acumulado,m.acumulado<0?'neg':'')}</tr>`).join('')}</tbody></table></div></section>
  <div class="rel-duas">${tabelaGrupos('Por categoria',r.categorias)}${tabelaGrupos('Por centro de custo',r.centros)}</div>`;
 }catch(err){alvo.innerHTML=placeholder('!','Erro ao carregar o fluxo de caixa',err.message);}
}
async function carregarHoras(de,ate){
 const alvo=document.getElementById('rel-horas-dados');alvo.innerHTML='<div class="loading">Carregando horas...</div>';
 try{
  const r=await api(`/relatorios/horas?de=${encodeURIComponent(de)}&ate=${encodeURIComponent(ate)}`);
  const tabela=(titulo,lista,cliente)=>lista.length?`<section class="panel"><div class="panel-head"><h3>${esc(titulo)}</h3></div><div class="table-wrap"><table><thead><tr><th>${cliente?'Cliente':'Pessoa'}</th><th class="num">Horas</th><th class="num">Faturáveis</th><th class="num">Valor das horas</th>${cliente?'<th class="num">Recebido</th><th class="num">Recebido por hora</th>':''}</tr></thead><tbody>${lista.map(x=>`<tr><td><strong>${esc(x.nome)}</strong></td><td class="num">${esc(x.horas.toLocaleString('pt-BR'))}</td><td class="num">${esc(x.horasFaturaveis.toLocaleString('pt-BR'))}</td>${linhaValor(x.valorHoras)}${cliente?linhaValor(x.recebido)+`<td class="num">${x.recebidoPorHora==null?'—':esc(dinheiro(x.recebidoPorHora))}</td>`:''}</tr>`).join('')}</tbody></table></div></section>`
   :`<section class="panel"><div class="panel-head"><h3>${esc(titulo)}</h3></div>${vazio('Nenhuma hora lançada no período','Lance em Horas.')}</section>`;
  alvo.innerHTML=`<p class="muted rel-nota">${esc(r.nota)}</p>${tabela('Por cliente',r.clientes,true)}${tabela('Por pessoa',r.pessoas,false)}`;
 }catch(err){alvo.innerHTML=placeholder('!','Erro ao carregar as horas',err.message);}
}
document.addEventListener('DOMContentLoaded',async()=>{
 if(!(await iniciarPagina('relatorios')))return;
 const root=document.getElementById('relatorios-root');
 const hoje=new Date().toLocaleDateString('sv-SE'),ano=Number(hoje.slice(0,4));
 const fluxo=['ADMIN','FINANCEIRO'].includes(usuarioAtual()?.papel);
 root.innerHTML=`${fluxo?`<div class="rel-filtro"><label for="rel-ano">Ano</label><select id="rel-ano">${[ano+1,ano,ano-1,ano-2,ano-3].map(a=>`<option value="${a}" ${a===ano?'selected':''}>${a}</option>`).join('')}</select></div><div id="rel-fluxo"></div>`:''}
  <section class="rel-bloco"><h2>Horas e rentabilidade</h2><form id="rel-horas-form" class="rel-filtro"><label for="rel-de">De</label><input id="rel-de" type="date" value="${hoje.slice(0,7)}-01" required><label for="rel-ate">Até</label><input id="rel-ate" type="date" value="${hoje}" required><button class="btn btn-primary" type="submit">Atualizar</button></form><div id="rel-horas-dados"></div></section>`;
 if(fluxo){const sel=document.getElementById('rel-ano');sel.onchange=()=>carregarFluxo(Number(sel.value));carregarFluxo(ano);}
 const form=document.getElementById('rel-horas-form');
 form.onsubmit=e=>{e.preventDefault();const de=form.querySelector('#rel-de').value,ate=form.querySelector('#rel-ate').value;if(ate<de){toast('A data final é anterior à inicial.','error');return;}carregarHoras(de,ate);};
 carregarHoras(`${hoje.slice(0,7)}-01`,hoje);
});
