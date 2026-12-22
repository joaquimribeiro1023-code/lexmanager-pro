const ICONS={
 building:'<path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-7h6v7M9 9h.01M15 9h.01"/>',
 home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M9 21v-7h6v7"/>',
 folder:'<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
 users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h8"/>',
 wallet:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 9h18M16 15h2"/>',
 chart:'<path d="M3 3v18h18M7 16v-4M12 16V8M17 16V5"/>',
 inbox:'<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
 bolt:'<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
 news:'<path d="M4 4h13v16H6a2 2 0 0 1-2-2zM17 8h3v10a2 2 0 0 1-2 2"/><path d="M8 8h5M8 12h5M8 16h3"/>',
 settings:'<path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"/><path d="M10 2h4l.7 2.5 2.3 1 2.3-1.2 2.8 2.8-1.2 2.3 1 2.3 2.1.6v4l-2.5.7-1 2.3 1.2 2.3-2.8 2.8-2.3-1.2-2.3 1L14 22h-4l-.7-2.5-2.3-1-2.3 1.2-2.8-2.8 1.2-2.3-1-2.3L0 12v-2l2.5-.7 1-2.3-1.2-2.3 2.8-2.8 2.3 1.2 2.3-1z" transform="translate(1 1) scale(.9)"/>',
 check:'<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12 3 3 5-6"/>',
 search:'<circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/>',
 bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
 chevron:'<path d="m9 18 6-6-6-6"/>',
 logout:'<path d="M10 17l5-5-5-5M15 12H3M11 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7"/>',
 menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',
 briefcase:'<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
 arrow:'<path d="M5 12h14M13 6l6 6-6 6"/>',
 layers:'<path d="m12 2 9 5-9 5-9-5 9-5zM3 12l9 5 9-5M3 17l9 5 9-5"/>',
 book:'<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
 timer:'<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6M12 2v3"/>',
 pen:'<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
 funnel:'<path d="M3 4h18l-7 8.5V19l-4 2v-8.5z"/>'
};
function ico(name,size=19){return `<svg class="icon-svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]||ICONS.folder}</svg>`}
// Telas afins viram abas de um único item do menu (mesmo padrão do OfficeManager).
// A barra de abas aparece no topo de cada tela do grupo; o item fica ativo em qualquer aba.
const GRUPOS_TELAS={
 agenda:{titulo:'Agenda',icone:'calendar',abas:[['agenda','agenda.html','Compromissos'],['prazos','prazos.html','Prazos'],['tarefas','tarefas.html','Tarefas']]},
 juridico:{titulo:'Ferramentas jurídicas',icone:'book',abas:[['assistente-prazos','assistente-prazos.html','Calcular prazos'],['consulta-tribunais','consulta-tribunais.html','Consulta CNJ'],['legislacao','legislacao.html','Legislação']]},
 // Pessoas: clientes (registros com CPF/CNPJ) e equipe (contas com perfil) num só lugar, com "+ Cadastrar pessoa".
 pessoas:{titulo:'Pessoas',icone:'users',abas:[['clientes','clientes.html','Clientes'],['usuarios','usuarios.html','Equipe'],['portal-admin','portal-admin.html','Acesso ao portal'],['aprovacoes','aprovacoes.html','Solicitações']]}
};
function grupoDaTela(id){return Object.entries(GRUPOS_TELAS).find(([,g])=>g.abas.some(a=>a[0]===id))?.[0]||null;}
function telaLiberada(href){const u=usuarioAtual();return !!u&&(PERMISSOES_PAGINAS[href]||[]).includes(u.papel);}
function abasDoGrupo(nome){return GRUPOS_TELAS[nome].abas.filter(a=>telaLiberada(a[1]));}
// Itens "@nome" são grupos de GRUPOS_TELAS.
const NAV=[
 ['PRINCIPAL',[['dashboard','dashboard.html','Dashboard','home'],['processos','processos.html','Processos','folder'],['@pessoas']]],
 ['GESTÃO JURÍDICA',[['publicacoes','publicacoes.html','Publicações','news'],['@agenda'],['@juridico'],['horas','horas.html','Horas','timer'],['documentos','documentos.html','Documentos','file']]],
 ['COMERCIAL E FINANCEIRO',[['oportunidades','oportunidades.html','Funil comercial','funnel'],['contratos','contratos.html','Contratos de honorários','pen'],['financeiro','financeiro.html','Financeiro','wallet'],['relatorios','relatorios.html','Relatórios','chart']]],
 ['ADMINISTRAÇÃO',[['administracao','administracao.html','Administração','settings'],['automacoes','automacoes.html','Automações','bolt'],['auditoria','auditoria.html','Auditoria','file'],['assinatura','assinatura.html','Assinatura','layers'],['perfil','perfil.html','Meu perfil','settings']]]
];
// Favoritos do menu: cada pessoa escolhe telas que sobem para PRINCIPAL. Ficam salvos na conta
// (GET/PUT /preferencias/favoritos) e copiados no navegador (lex_favoritos_<id>) para o menu abrir
// na hora; o servidor continua decidindo o acesso a cada tela.
const MAX_FAVORITOS=12;
function chaveFavoritos(u){return 'lex_favoritos_'+u.id;}
function lerFavoritos(u){
 try{const v=JSON.parse(localStorage.getItem(chaveFavoritos(u))||'[]');return Array.isArray(v)?[...new Set(v.filter(x=>typeof x==='string'&&/^@?[a-z-]{1,40}$/.test(x)))].slice(0,MAX_FAVORITOS):[];}
 catch{return [];}
}
function gravarFavoritos(u,lista){try{localStorage.setItem(chaveFavoritos(u),JSON.stringify(lista.slice(0,MAX_FAVORITOS)));}catch{}}
// "Administrador · Escritório Exemplo": deixa claro em qual conta e escritório a pessoa está.
// Avisos das automações (botão ao lado do sino): contador a cada 2 minutos e lista ao abrir.
// Só links internos simples são aceitos; o texto é sempre escapado.
const LINK_AVISO=/^[a-z0-9-]+\.html(\?[A-Za-z0-9=&_.%-]*)?$/;
function iniciarAvisos(){
 const btn=document.getElementById('avisos-btn'),painel=document.getElementById('avisos-painel'),alvo=document.getElementById('avisos-alert');
 if(!btn||!painel||!alvo)return;
 let indisponivel=false;
 const mostrar=n=>{alvo.hidden=!n;alvo.textContent=n>99?'99+':String(n);btn.title=n?n+' aviso(s) não lido(s)':'Avisos';};
 const contar=async()=>{if(indisponivel)return;try{const r=await api('/avisos/contador');mostrar(Number(r?.naoLidos)||0);}catch(err){if(err?.status===503||err?.status===404)indisponivel=true;}};
 const fechar=()=>{painel.hidden=true;btn.setAttribute('aria-expanded','false');};
 const abrir=async()=>{
  painel.hidden=false;btn.setAttribute('aria-expanded','true');painel.innerHTML='<div class="loading">Carregando...</div>';
  try{
   const r=await api('/avisos');
   painel.innerHTML='<div class="avisos-topo"><strong>Avisos</strong>'+(r.naoLidos?'<button type="button" class="btn-link" data-ler-avisos>Marcar todos como lidos</button>':'')+'</div>'+
    (r.itens.length?'<ul class="avisos-lista">'+r.itens.map(a=>{const link=LINK_AVISO.test(a.link||'')?a.link:null,corpo='<strong>'+esc(a.titulo)+'</strong><span>'+esc(a.texto||'')+'</span><time>'+esc(dataBR(a.criado_em))+'</time>';
     return '<li class="'+(a.lido_em?'':'avisos-novo')+'">'+(link?'<a href="'+esc(link)+'" data-aviso-id="'+Number(a.id)+'">'+corpo+'</a>':'<div>'+corpo+'</div>')+'</li>';}).join('')+'</ul>'
     :'<p class="muted avisos-vazio">Nenhum aviso por enquanto. As automações ligadas pelo administrador mandam avisos para cá.</p>');
   mostrar(Number(r.naoLidos)||0);
  }catch(err){painel.innerHTML='<p class="pub-erro avisos-vazio">'+esc(err?.status===503?'Avisos indisponíveis: o banco precisa da migração dos avisos.':(err?.message||'Erro ao carregar'))+'</p>';}
 };
 btn.addEventListener('click',e=>{e.stopPropagation();if(painel.hidden)abrir();else fechar();});
 painel.addEventListener('click',async e=>{
  e.stopPropagation();
  const item=e.target.closest('[data-aviso-id]');
  if(item)api('/avisos/lidos',{method:'POST',body:{ids:[Number(item.dataset.avisoId)]}}).catch(()=>{});
  if(e.target.closest('[data-ler-avisos]')){try{await api('/avisos/lidos',{method:'POST',body:{}});await abrir();}catch(err){toast(err.message,'error');}}
 });
 document.addEventListener('click',()=>{if(painel.hidden===false)fechar();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&painel.hidden===false){fechar();btn.focus();}});
 contar();if(typeof setInterval==='function')setInterval(contar,2*60_000);
}
// Publicações do DJEN não lidas: número no item do menu, atualizado a cada 5 minutos.
var totalPublicacoesNaoLidas=0;
function mostrarContadorPublicacoes(){
 const el=document.getElementById('nav-publicacoes');if(!el)return;
 el.hidden=!totalPublicacoesNaoLidas;el.textContent=totalPublicacoesNaoLidas>99?'99+':String(totalPublicacoesNaoLidas);
 el.title=totalPublicacoesNaoLidas?totalPublicacoesNaoLidas+' publicação(ões) não lida(s)':'';
}
async function atualizarContadorPublicacoes(){
 if(!telaLiberada('publicacoes.html'))return;
 try{const r=await api('/publicacoes/contador');totalPublicacoesNaoLidas=Number(r?.naoLidas)||0;mostrarContadorPublicacoes();}
 catch{/* Sem a migração (503) ou sem rede: o menu segue sem o número. */}
}
function descricaoConta(u){return [typeof rotulo==='function'?rotulo(u.papel):u.papel,u.escritorioNome].filter(Boolean).join(' · ');}
function montarSidebar(ativo){
 const u=usuarioAtual();if(!u)return;
 const s=document.querySelector('#sidebar-root');
 const grupoAtivo=grupoDaTela(ativo);
 // Um grupo aparece se o perfil vê ao menos uma aba; o link abre a primeira. Grupo de uma aba só usa o nome dela.
 const item=i=>{
  if(!i[0].startsWith('@'))return telaLiberada(i[1])?i:null;
  const nome=i[0].slice(1),abas=abasDoGrupo(nome),g=GRUPOS_TELAS[nome];
  if(!abas.length)return null;
  const pendentes=abas.some(a=>a[0]==='aprovacoes');
  return [abas.length===1?abas[0][0]:'@'+nome,abas[0][1],abas.length===1?abas[0][2]:g.titulo,g.icone,pendentes];
 };
 const ehAtivo=i=>i[0]===ativo||(grupoAtivo&&i[0]==='@'+grupoAtivo);
 // Seções sem nenhum item permitido ao perfil não aparecem. Favoritos saem da seção de origem
 // e entram em PRINCIPAL, depois dos itens fixos; telas que o perfil não vê são ignoradas.
 const htmlMenu=()=>{
  let grupos=NAV.map(g=>[g[0],g[1].map(item).filter(Boolean)]);
  const fixos=new Set(grupos[0][1].map(i=>i[0])),favoritos=lerFavoritos(u).filter(id=>!fixos.has(id));
  const marcados=[];
  for(const id of favoritos)for(const g of grupos.slice(1)){const n=g[1].findIndex(i=>i[0]===id);if(n>=0){marcados.push(g[1].splice(n,1)[0]);break;}}
  grupos[0][1].push(...marcados);
  grupos=grupos.filter(g=>g[1].length);
  const favs=new Set(marcados.map(i=>i[0]));
  const estrela=i=>{
   if(fixos.has(i[0]))return '';
   const on=favs.has(i[0]),acao=on?'Tirar dos favoritos':'Favoritar';
   return `<button type="button" class="nav-fav" data-fav="${esc(i[0])}" aria-pressed="${on}" aria-label="${acao}: ${esc(i[2])}" title="${acao}"><svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" fill="${on?'currentColor':'none'}" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg></button>`;
  };
  return grupos.map(g=>`<div class="nav-group">${g[0]}</div>${g[1].map(i=>{const pend=i[0]==='aprovacoes'||i[4];return `<div class="nav-linha${favs.has(i[0])?' nav-linha--fav':''}"><a class="nav-item ${ehAtivo(i)?'active':''}" ${ehAtivo(i)?'aria-current="page"':''} href="${i[1]}"${pend?' data-pendentes':''}><span class="nav-icon">${ico(i[3],19)}</span>${esc(i[2])}${pend?'<span id="nav-pendentes" class="pending-count-inline" hidden></span>':''}${i[0]==='publicacoes'?'<span id="nav-publicacoes" class="pending-count-inline" hidden></span>':''}${ehAtivo(i)?'<span class="nav-active-dot"></span>':''}</a>${estrela(i)}</div>`;}).join('')}`).join('');
 };
 s.innerHTML=`<a class="sidebar-brand" href="${paginaInicialPorPapel(u.papel)}"><span class="mark"><img src="img/logo-temis.svg" alt="" width="42" height="42"></span><span class="brand-name">LexManager <b>Pro</b><small class="brand-sub">Gestão jurídica inteligente</small></span></a><nav class="nav-scroll" aria-label="Menu principal">${htmlMenu()}</nav><div class="sidebar-promo"><span class="promo-icon">✦</span><strong>Organização para cada etapa do seu escritório.</strong><span class="promo-rule"></span></div><div class="sidebar-bottom"><a href="perfil.html" class="profile-mini"><span class="avatar">${esc((u.nome||'U').charAt(0).toUpperCase())}</span><div style="min-width:0;flex:1"><strong>${esc(u.nome)}</strong><small>${esc(descricaoConta(u))}</small></div></a><button id="logout-btn" class="mini-logout" title="Sair de todos os dispositivos" aria-label="Sair de todos os dispositivos">${ico('logout',18)}</button></div>`;
 document.getElementById('logout-btn').onclick=sair;
 const header=document.getElementById('topbar-root');
 // O Financeiro não acessa processos nem prazos: a busca procura lançamentos e o sino leva aos vencidos.
 const financeiro=u.papel==='FINANCEIRO';
 const busca=financeiro?{destino:'financeiro.html',rotulo:'Buscar lançamentos',dica:'Buscar lançamentos pela descrição...'}:{destino:'processos.html',rotulo:'Buscar processos',dica:'Buscar processos pelo número ou título...'};
 const sino=u.papel==='ADMIN'?['aprovacoes.html','Solicitações pendentes']:financeiro?['financeiro.html?situacao=VENCIDO','Lançamentos vencidos']:['prazos.html','Consultar prazos'];
 header.innerHTML=`<button class="mobile-btn" id="menu-btn" type="button" aria-label="Abrir menu">${ico('menu',23)}</button><form class="global-search" id="global-search" role="search"><span>${ico('search',18)}</span><input aria-label="${busca.rotulo}" name="q" placeholder="${busca.dica}" autocomplete="off"/><kbd>/</kbd></form><div class="topbar-right">${u.papel!=='CLIENTE'?`<div class="avisos-wrap"><button type="button" class="top-icon-btn" id="avisos-btn" aria-label="Avisos" aria-expanded="false" aria-controls="avisos-painel" title="Avisos">${ico('inbox',19)}<span id="avisos-alert" class="pending-count" hidden></span></button><div id="avisos-painel" class="avisos-painel" role="region" aria-label="Avisos" hidden></div></div>`:''}<a class="top-icon-btn" href="${sino[0]}" aria-label="${sino[1]}" title="${sino[1]}">${ico('bell',19)}<span id="pending-alert" class="pending-count" hidden></span></a><span class="topbar-divider"></span><a href="perfil.html" class="top-user"><span class="top-avatar">${esc(u.nome.charAt(0).toUpperCase())}</span><span class="top-user-meta"><strong>${esc(u.nome)}</strong><small>${esc(descricaoConta(u))}</small></span><span class="top-chevron">⌄</span></a></div>`;
 if(telaLiberada('publicacoes.html')){atualizarContadorPublicacoes();setInterval(atualizarContadorPublicacoes,5*60_000);}
 iniciarAvisos();
 if(u.papel==='ADMIN'){
  const atualizarNotificacoes=async()=>{
   try{
    const r=await api('/aprovacoes/contador');const total=Number(r.pendentes||0);
    const alvo=document.getElementById('pending-alert');
    if(alvo){alvo.hidden=!total;alvo.textContent=total>99?'99+':String(total);}
    const small=document.getElementById('nav-pendentes');if(small){small.hidden=!total;small.textContent=String(total>99?'99+':total);}
    const aba=document.getElementById('aba-pendentes');if(aba){aba.hidden=!total;aba.textContent=String(total>99?'99+':total);}
    const item=document.querySelector('.nav-item[data-pendentes]');
    if(item)item.title=total?`${total} solicitações pendentes`:'Nenhuma solicitação pendente';
   }catch{} // O restante do painel continua disponível se a notificação falhar.
  };
  atualizarNotificacoes();setInterval(atualizarNotificacoes,30000);
 }
 if(financeiro){
  const atualizarVencidos=async()=>{
   try{
    const r=await api('/financeiro/resumo');const total=Number(r.qtdVencidos||0);
    const alvo=document.getElementById('pending-alert');
    if(alvo){alvo.hidden=!total;alvo.textContent=total>99?'99+':String(total);}
    const sinoLink=header.querySelector('.top-icon-btn');if(sinoLink)sinoLink.title=total?`${total} lançamento(s) vencido(s)`:'Nenhum lançamento vencido';
   }catch{} // O restante do painel continua disponível se a contagem falhar.
  };
  atualizarVencidos();setInterval(atualizarVencidos,60000);
 }
 // Menu lateral no celular: abre pelo botão e fecha ao tocar fora, em um link ou com Esc.
 const fundo=document.createElement('div');fundo.className='sidebar-backdrop';document.body.appendChild(fundo);
 const alternarMenu=(abrir)=>{s.classList.toggle('show',abrir===undefined?!s.classList.contains('show'):abrir);fundo.classList.toggle('show',s.classList.contains('show'));};
 document.getElementById('menu-btn').onclick=()=>alternarMenu();
 fundo.onclick=()=>alternarMenu(false);
 // Redesenha só a lista do menu, mantendo o contador de pendências e o foco na estrela.
 const redesenhar=(focoId)=>{
  const lista=s.querySelector('.nav-scroll');if(!lista)return;
  const pend=document.getElementById('nav-pendentes'),estado=pend?{hidden:pend.hidden,texto:pend.textContent}:null;
  lista.innerHTML=htmlMenu();
  const novo=document.getElementById('nav-pendentes');if(novo&&estado){novo.hidden=estado.hidden;novo.textContent=estado.texto;}
  mostrarContadorPublicacoes();
  if(focoId)s.querySelector(`[data-fav="${CSS.escape(focoId)}"]`)?.focus();
 };
 // Grava na conta. Sem a migração (503) ou sem rede, os favoritos continuam neste navegador.
 const salvarNoServidor=async(lista)=>{
  try{await api('/preferencias/favoritos',{method:'PUT',body:{favoritos:lista}});}
  catch(err){if(err?.status!==503&&typeof toast==='function')toast('Favorito salvo só neste aparelho: '+err.message,'error');}
 };
 // Ao abrir: a conta manda. Se a pessoa nunca salvou na conta, envia os que já estavam no navegador.
 (async()=>{
  let r;try{r=await api('/preferencias/favoritos');}catch{return;}
  if(!r||!Array.isArray(r.favoritos))return;
  const locais=lerFavoritos(u);
  if(!r.salvos){if(locais.length)salvarNoServidor(locais);return;}
  const daConta=r.favoritos.filter(x=>typeof x==='string').slice(0,MAX_FAVORITOS);
  if(JSON.stringify(daConta)!==JSON.stringify(locais)){gravarFavoritos(u,daConta);redesenhar();}
 })();
 s.addEventListener('click',e=>{
  const fav=e.target.closest('[data-fav]');
  if(fav&&fav.dataset&&fav.dataset.fav){
   e.preventDefault();e.stopPropagation();
   const id=fav.dataset.fav,atuais=lerFavoritos(u),on=atuais.includes(id);
   if(!on&&atuais.length>=MAX_FAVORITOS){if(typeof toast==='function')toast('Limite de '+MAX_FAVORITOS+' favoritos. Tire um antes de adicionar outro.','error');return;}
   const nova=on?atuais.filter(x=>x!==id):[...atuais,id];
   gravarFavoritos(u,nova);redesenhar(id);
   if(typeof toast==='function')toast(on?'Tela tirada dos favoritos':'Tela adicionada em Principal');
   salvarNoServidor(nova);
   return;
  }
  if(e.target.closest('a'))alternarMenu(false);
 });
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&s.classList.contains('show'))alternarMenu(false);});
 document.getElementById('global-search').onsubmit=(ev)=>{ev.preventDefault();const q=ev.target.elements.q.value.trim();if(q)location.href=busca.destino+'?q='+encodeURIComponent(q)};
 document.addEventListener('keydown',(ev)=>{if(ev.key==='/'&&!['INPUT','TEXTAREA'].includes(document.activeElement.tagName)&&!document.getElementById('dialog-root')){ev.preventDefault();header.querySelector('.global-search input').focus();}});
}
// Barra de abas no topo das telas de um grupo (GRUPOS_TELAS).
function montarAbasGrupo(ativo){
 const u=usuarioAtual(),nome=grupoDaTela(ativo);if(!u||!nome)return;
 const conteudo=document.querySelector('main .content');
 if(!conteudo||typeof conteudo.insertAdjacentHTML!=='function'||document.getElementById('grupo-abas'))return;
 const abas=abasDoGrupo(nome);if(abas.length<2)return;
 const links=abas.map(([id,href,titulo])=>`<a href="${href}"${id===ativo?' aria-current="page"':''}>${esc(titulo)}${id==='aprovacoes'?'<span id="aba-pendentes" class="pending-count-inline" hidden></span>':''}</a>`).join('');
 conteudo.insertAdjacentHTML('afterbegin',`<nav class="grupo-abas" id="grupo-abas" aria-label="${esc(GRUPOS_TELAS[nome].titulo)}">${links}</nav>`);
}
async function iniciarPagina(ativo,papeis=null){
 if(!await protegerPagina(papeis)) return false;
 montarSidebar(ativo);
 montarAbasGrupo(ativo);
 orientarSegurancaAdmin();
 return true;
}

async function orientarSegurancaAdmin(){
 if(usuarioAtual()?.papel!=='ADMIN'||document.body.dataset.page==='perfil')return;
 const conteudo=document.querySelector('main .content');
 if(!conteudo||document.getElementById('aviso-seguranca-admin'))return;
 try{
  const estado=await api('/auth/mfa/status');
  if(estado.protegido??estado.ativo)return;
  const aviso=document.createElement('aside');aviso.id='aviso-seguranca-admin';aviso.className='notice';
  aviso.setAttribute('aria-label','Segurança da conta do administrador');
  const texto=document.createElement('p');
  texto.textContent='Proteja sua conta de administrador: ative a verificação em duas etapas e guarde os códigos de recuperação.';
  const link=document.createElement('a');link.href='perfil.html#seguranca';link.className='btn btn-light';link.textContent='Configurar segurança';
  aviso.append(texto,link);conteudo.prepend(aviso);
 }catch{/* Uma falha na consulta de segurança não bloqueia o restante do painel. */}
}
