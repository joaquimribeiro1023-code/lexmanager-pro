const timeFriendly=(d)=>{if(!d)return '';return dataBR(d)};
const TIPOS_AGENDA={AUDIENCIA:'Audiência',REUNIAO:'Reunião',DILIGENCIA:'Diligência',OUTRO:'Compromisso'};
function chartSVG(pontos){
 // SVG desenhado somente com resultados mensais da API; sem números fictícios.
 const yMax=Math.max(1,...pontos.map(p=>p.processos));const total=pontos.length;
 const left=38,right=14,top=19,bottom=39,W=950,H=244,w=W-left-right,h=H-top-bottom;
 const x=i=>left+(i+.5)*w/total; const y=v=>top+h-v/yMax*h;
 const grid=Array.from({length:5},(_,i)=>{const n=Math.ceil(yMax*(4-i)/4);const gy=top+h*i/4;return `<line x1="${left}" y1="${gy}" x2="${W-right}" y2="${gy}" stroke="#e8edf3" stroke-width="1"/><text x="${left-9}" y="${gy+4}" font-size="11" text-anchor="end" fill="#91a1b4">${n}</text>`}).join('');
 const bars=pontos.map((p,i)=>{const px=x(i), yy=y(p.processos),hh=top+h-yy;return `<rect x="${px-14}" y="${yy}" width="28" height="${Math.max(hh,0)}" rx="4" fill="#77baff" opacity=".82"><title>${p.label}: ${p.processos} processo(s)</title></rect>`}).join('');
 const months=pontos.map((p,i)=>`<text x="${x(i)}" y="${H-14}" text-anchor="middle" font-size="12" fill="#74859a">${esc(p.label)}</text>`).join('');
 return `<svg class="activity-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico mensal de processos cadastrados"><g>${grid}</g>${bars}${months}</svg>`;
}
function months12(){const today=new Date(),r=[];for(let a=11;a>=0;a--){const d=new Date(today.getFullYear(),today.getMonth()-a,1);r.push({mes:`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`,label:d.toLocaleDateString('pt-BR',{month:'short'}).replace('.','')});}return r;}
function processChart(d){const m=months12();const monthly=new Map((d.processosMensais||[]).map(x=>[String(x.mes),Number(x.total)]));return m.map(x=>({...x,processos:monthly.get(x.mes)||0}));}
function prepararKpis(d){
 const finance=d.receitaMes!==null;
 const cards=[
  {title:'Processos ativos',value:d.processos,icon:'folder',tone:'blue',meta:'Carteira em acompanhamento',href:'processos.html'},
  {title:'Clientes cadastrados',value:d.clientes,icon:'users',tone:'cyan',meta:'Clientes ativos do escritório',href:'clientes.html'},
  finance?{title:'Receitas quitadas no mês',value:dinheiro(d.receitaMes),icon:'wallet',tone:'green',meta:'Por mês de vencimento',href:'financeiro.html'}:{title:'Tarefas em aberto',value:d.tarefas,icon:'check',tone:'green',meta:'Atividades pendentes',href:'tarefas.html'},
  {title:'Audiências no mês',value:d.audienciasMes,icon:'calendar',tone:'purple',meta:'Eventos cadastrados na agenda',href:'agenda.html'}
 ];
 document.getElementById('kpis').innerHTML=cards.map(c=>`<a class="kpi kpi-interactive" href="${c.href}"><div class="kpi-upper"><span class="kpi-icon tone-${c.tone}">${ico(c.icon,23)}</span><span class="kpi-corner">↗</span></div><small>${esc(c.title)}</small><strong>${typeof c.value==='number'?c.value.toLocaleString('pt-BR'):esc(c.value)}</strong><div class="kpi-footer">${esc(c.meta)}</div></a>`).join('');
}
function montarPendencias(d){
 const alvo=document.getElementById('dashboard-pendencias');if(!alvo)return;
 const prazos=Number(d.prazosVencidos||0),tarefas=Number(d.tarefasVencidas||0),links=[];
 if(prazos>0)links.push(`<a class="btn btn-danger btn-sm" href="prazos.html?situacao=VENCIDO">${esc(prazos)} prazo(s) em atraso →</a>`);
 if(tarefas>0)links.push(`<a class="btn btn-light btn-sm" href="tarefas.html?situacao=VENCIDO">${esc(tarefas)} tarefa(s) em atraso →</a>`);
 alvo.hidden=!links.length;
 alvo.innerHTML=links.length?`<strong>Pendências vencidas exigem atenção.</strong><div class="table-actions">${links.join('')}</div>`:'';
}
function montarTimeline(d){const a=[...(d.agenda||[]).map(x=>({...x,kind:'agenda',moment:x.inicio})) ,...(d.proximosPrazos||[]).map(x=>({...x,kind:'prazo',moment:x.data_final}))].sort((x,y)=>String(x.moment).localeCompare(String(y.moment))).slice(0,6);
 document.getElementById('proximos-eventos').innerHTML=a.length?`<ul class="leg-list sem-borda">${a.map(x=>{const prazo=x.kind==='prazo',dias=diasAte(x.moment);
  const alerta=prazo&&dias<=3?selo(dias<0?'Vencido':dias===0?'Hoje':`Em ${dias} dia(s)`,dias<=0?'perigo':'alerta'):'';
  return `<li><a class="leg-linha" href="${prazo?'prazos.html':'agenda.html'}">${caixaData(x.moment)}<div class="leg-info"><strong>${esc(x.titulo)}</strong><span>${prazo?selo('Prazo','info')+' '+esc(x.processo_numero||''):esc(TIPOS_AGENDA[x.tipo]||'Compromisso')}</span> ${alerta}</div></a></li>`;}).join('')}</ul>`
  :vazio('Sem compromissos futuros','Cadastre uma audiência ou um prazo.');
}
function montarRecentes(d){document.getElementById('ultimos-processos').innerHTML=d.recentes.length?`<div class="leg-grid">${d.recentes.map(p=>`<a class="leg-card" href="processo.html?id=${Number(p.id)}"><div class="leg-ref"><span class="leg-mono">${esc(p.numero)}</span>${tag(p.situacao)}</div><h4>${esc(p.titulo)}</h4><p>${esc(p.cliente_nome||'—')}</p><div class="leg-meta">${p.area?`<span>${esc(p.area)}</span>`:''}<span>Resp.: ${esc(p.responsavel_nome||'—')}</span></div><div class="leg-meta">${p.proximo_prazo?`<span>${diasAte(p.proximo_prazo)<0?'Prazo vencido em':'Próximo prazo:'} ${esc(diaBR(p.proximo_prazo))}</span>`:'<span>Sem prazo aberto</span>'}</div></a>`).join('')}</div>`:vazio('Nenhum processo cadastrado','Seus processos aparecerão aqui.');}
function abasDashboard(){
 const abas=[...document.querySelectorAll('[data-aba-dash]')];
 abas.forEach(b=>b.onclick=()=>{abas.forEach(x=>x.setAttribute('aria-selected',String(x===b)));document.querySelectorAll('[data-painel-dash]').forEach(p=>p.hidden=p.dataset.painelDash!==b.dataset.abaDash);});
}
function montarBoard(d){const cols=[{title:'A fazer',situacao:'A_FAZER',cor:'blue'},{title:'Em andamento',situacao:'EM_ANDAMENTO',cor:'cyan'},{title:'Concluído',situacao:'CONCLUIDA',cor:'green'}];
 // API retorna tarefas abertas; tarefas concluídas ficam disponíveis na página de tarefas.
 document.getElementById('workflow-board').innerHTML=cols.map(c=>{const totalTarefas=(d.workflow||[]).filter(t=>t.situacao===c.situacao);const tarefas=totalTarefas.slice(0,4);return `<div class="flow-column"><div class="flow-heading flow-${c.cor}"><strong>${c.title}</strong><span>${totalTarefas.length}</span></div><div class="flow-card-list">${tarefas.length?tarefas.map(t=>`<a href="tarefas.html?situacao=${c.situacao}&amp;q=${encodeURIComponent(t.titulo)}" class="flow-card"><strong>${esc(t.titulo)}</strong><small>${esc(t.responsavel_nome)}</small><span class="flow-card-bottom"><span>${ico('calendar',13)} ${esc(t.data_entrega?timeFriendly(t.data_entrega).split(' · ')[0]:'Sem data')}</span>${tag(t.prioridade)}</span></a>`).join(''):'<div class="flow-empty">Sem tarefas nesta etapa</div>'}</div></div>`}).join('');
}
function montarSituacoes(d){const max=Math.max(1,...d.status.map(i=>Number(i.total)));document.getElementById('status-processos').innerHTML=d.status.length?`<div class="stack">${d.status.map(i=>`<div class="status-item"><div class="status-head"><span>${tag(i.situacao)}</span><strong>${i.total}</strong></div><div class="status-track"><span style="width:${Math.max(0,Math.min(100,Number(i.total)/max*100))}%"></span></div></div>`).join('')}</div>`:placeholder('▤','Sem processos cadastrados');}
document.addEventListener('DOMContentLoaded',async()=>{
 if(!await iniciarPagina('dashboard'))return;
 abasDashboard();
 const u=usuarioAtual(), hora=new Date().getHours();const saudacao=hora<12?'Bom dia':hora<18?'Boa tarde':'Boa noite';
 document.getElementById('dashboard-greeting').textContent=`${saudacao}, ${String(u?.nome||'').split(' ')[0]}!`;
 document.getElementById('dashboard-date').textContent=`Aqui está o panorama do seu escritório em ${new Date().toLocaleDateString('pt-BR',{day:'numeric',month:'long',year:'numeric'})}.`;
 try{
  const d=await api('/dashboard');prepararKpis(d);montarPendencias(d);montarTimeline(d);montarRecentes(d);montarBoard(d);montarSituacoes(d);
  const pontos=processChart(d), soma=pontos.reduce((sum,p)=>sum+p.processos,0);
  document.getElementById('chart-container').innerHTML=soma?chartSVG(pontos):placeholder('▥','Ainda não há dados para o gráfico','Cadastre processos para acompanhar a evolução mensal.');
  document.getElementById('chart-footnote').textContent='Processos cadastrados por mês nos últimos 12 meses · Dados do MySQL';
 }catch(err){toast(err.message,'error');for(const id of ['kpis','ultimos-processos','proximos-eventos','workflow-board','status-processos','chart-container'])document.getElementById(id).innerHTML=placeholder('!','Não foi possível carregar',err.message);}
});
