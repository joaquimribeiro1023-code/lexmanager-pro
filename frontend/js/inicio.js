// Página inicial: o LexManager funcionando com dados fictícios (grammar "live surface" do scroll-craft).
// Tudo o que aparece nos painéis é calculado aqui, a partir dos dados abaixo: a contagem do prazo,
// o livro do Financeiro e a regra do portal, que é a mesma do servidor (backend/src/routes/portal.ts).
(()=>{
 'use strict';
 const reduzir=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
 const limitar=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));

 // ---------- 2 · Prazo em dias úteis -------------------------------------------------
 // Publicação em 06/11/2026 (sexta). Conta a partir do dia útil seguinte, sem fins de semana e feriados.
 const FERIADOS={'2026-11-15':'Proclamação da República','2026-11-20':'Dia da Consciência Negra'};
 const SEMANA=['dom','seg','ter','qua','qui','sex','sáb'];
 const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
 const br=d=>`${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`;
 function contarPrazo(publicacao,dias){
  const lista=[];const d=new Date(publicacao+'T12:00:00');let uteis=0;
  while(uteis<dias){
   d.setDate(d.getDate()+1);
   const dia=d.getDay(),chave=iso(d),feriado=FERIADOS[chave];
   const tipo=dia===0||dia===6?'fds':feriado?'feriado':'util';
   if(tipo==='util')uteis++;
   lista.push({data:new Date(d),tipo,feriado,n:tipo==='util'?uteis:0});
  }
  return lista;
 }
 const DIAS=contarPrazo('2026-11-06',15),FIM=DIAS[DIAS.length-1].data;
 const cal=$('[data-lx-cal]');
 if(cal)cal.innerHTML=DIAS.map(x=>`<li class="lx-dia lx-dia--${x.tipo}" title="${x.feriado?x.feriado:x.tipo==='fds'?'Fim de semana':'Dia útil '+x.n}"><span>${SEMANA[x.data.getDay()]}</span><b>${x.data.getDate()}</b>${x.n?`<i>${x.n}º</i>`:x.feriado?'<i>feriado</i>':''}</li>`).join('');
 const chips=$$('.lx-dia');

 // ---------- 3 · Livro do Financeiro -------------------------------------------------
 const LIVRO=[
  ['Honorários · parcela 1/3','10/11/2026',1500,'Sim','Paga'],
  ['Honorários · parcela 2/3','10/12/2026',1500,'Sim',''],
  ['Honorários · parcela 3/3','11/01/2027',1500,'Sim',''],
  ['Custas periciais (despesa)','20/11/2026',-850,'Nunca','']
 ];
 const reais=v=>(v<0?'− ':'')+Math.abs(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 const livro=$('[data-lx-livro]');
 if(livro)livro.innerHTML=LIVRO.map(([d,v,valor,portal,sit])=>`<tr${valor<0?' class="lx-livro__interno"':''}><td>${d}${sit?` <small>${sit}</small>`:''}</td><td>${v}</td><td class="num">${reais(valor)}</td><td>${portal==='Nunca'?'<span class="lx-tag-lacre">Só o escritório</span>':'Liberado'}</td></tr>`).join('');

 // ---------- 4 · O que o cliente vê --------------------------------------------------
 // Mesma regra do portal no servidor: processo sem sigilo; compromisso e documento só se
 // compartilhados; do Financeiro, só receitas compartilhadas. Prazo, anotação e horas: nunca.
 const ITENS=[
  {tipo:'Compromisso',titulo:'Audiência de instrução',detalhe:'03/12/2026, 14h · 33ª Vara do Trabalho de São Paulo',compartilhar:1},
  {tipo:'Prazo',titulo:'Réplica à contestação',detalhe:'Vence em '+br(FIM)+' · Dra. Helena Prado',motivo:'Prazo processual (interno)'},
  {tipo:'Anotação',titulo:'Anotação da equipe',detalhe:'Testemunha da empresa pode mudar a versão. Preparar contradita.',motivo:'Anotação interna'},
  {tipo:'Documento',titulo:'Petição inicial.pdf',detalhe:'Liberado ao cliente em 02/10/2026',compartilhar:1},
  {tipo:'Documento',titulo:'Parecer sobre acordo.docx',detalhe:'Rascunho da equipe',compartilhar:0,motivo:'Documento não liberado'},
  {tipo:'Receita',titulo:'Honorários · parcela 1/3',detalhe:'R$ 1.500,00 · paga em 10/11/2026',compartilhar:1},
  {tipo:'Despesa',titulo:'Custas periciais',detalhe:'R$ 850,00 · despesa do escritório',motivo:'Despesa do escritório'},
  {tipo:'Horas',titulo:'Horas da equipe',detalhe:'6h40 lançadas neste processo',motivo:'Horas da equipe'},
  {tipo:'Processo',titulo:'Execução de acordo',detalhe:'Processo vinculado · sigilo ativo',sigilo:1,motivo:'Processo sigiloso'}
 ];
 function visivelAoCliente(i){
  if(i.tipo==='Processo')return !i.sigilo;
  if(i.tipo==='Compromisso'||i.tipo==='Documento'||i.tipo==='Receita')return i.compartilhar===1;
  return false;
 }
 const lista=$('[data-lx-itens]'),margem=$('[data-lx-margem]');
 const ocultos=ITENS.filter(i=>!visivelAoCliente(i));
 if(lista)lista.innerHTML=ITENS.map((i,n)=>{
  const oculto=!visivelAoCliente(i);
  return `<li class="lx-item${oculto?' lx-item--interno':''}" data-n="${n}"><div class="lx-item__folha"><span class="lx-item__tipo">${i.tipo}</span><span class="lx-item__texto"><b>${i.titulo}</b><small>${i.detalhe}</small></span></div>${oculto?`<div class="lx-item__lacre" aria-hidden="true"><span class="lx-lacre lx-lacre--mini"><span>LM</span></span><span>Lacrado · ${i.motivo}</span></div>`:''}</li>`;
 }).join('');
 if(margem)margem.innerHTML=ocultos.map(i=>`<li>${i.motivo}</li>`).join('');
 const linhas=$$('.lx-item--interno'),notas=margem?[...margem.children]:[];

 // ---------- Motor da página -----------------------------------------------------------
 if(window.ScrollCraft)ScrollCraft.mount(document.body);

 const secPrazo=$('#prazo'),secPortal=$('#portal');
 const contaEl=$('[data-lx-conta]'),fimEl=$('[data-lx-fim]'),estadoPrazo=$('[data-lx-prazo-estado]');
 const quem=$('[data-lx-quem]'),estadoPortal=$('[data-lx-portal-estado]'),margemFim=$('[data-lx-margem-fim]');
 const botoes=$$('[data-lx-ver]');
 let manual=null,pManual=0,ultimo='';

 // Progresso 0..1 de uma seção fixada (mesma conta do motor: (y - topo) / (altura - janela)).
 function progresso(sec){if(!sec)return 0;const r=sec.getBoundingClientRect(),curso=Math.max(r.height-innerHeight,1);return limitar(-r.top/curso);}

 function desenharPrazo(p){
  const t=reduzir?(p>0.05?1:0):limitar((p-0.08)/0.72);
  const mostrar=Math.round(t*chips.length);let util=0;
  chips.forEach((c,i)=>{const on=i<mostrar;c.classList.toggle('lx-dia--on',on);if(on&&c.classList.contains('lx-dia--util'))util++;});
  if(contaEl)contaEl.textContent=String(util);
  const pronto=util===15;
  if(fimEl)fimEl.textContent=pronto?`${['domingo','segunda','terça','quarta','quinta','sexta','sábado'][FIM.getDay()]}, ${br(FIM)}`:'—';
  if(estadoPrazo){estadoPrazo.textContent=pronto?'Prazo cadastrado':'Contando…';estadoPrazo.classList.toggle('lx-estado--ok',pronto);}
 }

 function aplicarModo(modo,lacrados){
  const cliente=modo==='cliente';
  document.body.classList.toggle('lx--cliente',cliente);
  botoes.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.lxVer===modo)));
  linhas.forEach((l,i)=>l.classList.toggle('lx-item--lacrado',cliente&&i<lacrados));
  notas.forEach((l,i)=>l.classList.toggle('lx-on',cliente&&i<lacrados));
  const tudo=cliente&&lacrados>=linhas.length;
  if(quem)quem.textContent=cliente?'Portal de Marina Duarte':'Visão do escritório';
  if(estadoPortal){estadoPortal.textContent=cliente?(tudo?`${linhas.length} itens lacrados`:'Aplicando o portal…'):'Tudo visível';estadoPortal.classList.toggle('lx-estado--lacre',cliente);}
  if(margemFim)margemFim.hidden=!tudo;
 }

 function quadro(){
  desenharPrazo(progresso(secPrazo));
  const p=progresso(secPortal);
  // Mexer na rolagem dentro do ápice devolve o controle à página.
  if(manual&&Math.abs(p-pManual)>0.05)manual=null;
  const r=secPortal?secPortal.getBoundingClientRect():null,dentro=r&&r.top<innerHeight*0.5&&r.bottom>innerHeight*0.5;
  let modo,lacrados;
  if(manual){modo=manual;lacrados=manual==='cliente'?linhas.length:0;}
  else if(dentro&&p>=0.16){modo='cliente';lacrados=reduzir?linhas.length:Math.floor(limitar((p-0.22)/0.48)*linhas.length+0.0001);}
  else{modo='escritorio';lacrados=0;}
  const chave=modo+lacrados;if(chave!==ultimo){ultimo=chave;aplicarModo(modo,lacrados);}
  requestAnimationFrame(quadro);
 }
 requestAnimationFrame(quadro);

 // "Ver como": fora do ápice, leva até ele; dentro, alterna na hora.
 botoes.forEach(b=>b.addEventListener('click',()=>{
  const modo=b.dataset.lxVer,r=secPortal.getBoundingClientRect(),dentro=r.top<innerHeight*0.5&&r.bottom>innerHeight*0.5;
  if(!dentro&&modo==='cliente'){
   const topo=scrollY+r.top,curso=r.height-innerHeight;
   scrollTo({top:topo+curso*0.8,behavior:reduzir?'auto':'smooth'});return;
  }
  manual=modo;pManual=progresso(secPortal);ultimo='';
 }));

 // Menu lateral: marca a seção em que o visitante está.
 const navs=$$('[data-lx-nav]');
 if('IntersectionObserver' in window){
  const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting)navs.forEach(a=>{const on=a.dataset.lxNav===e.target.id;a.classList.toggle('lx-ativo',on);if(on)a.setAttribute('aria-current','location');else a.removeAttribute('aria-current');});}),{rootMargin:'-45% 0px -50% 0px'});
  $$('main > section[id]').forEach(s=>io.observe(s));
 }

 // Herói: as camadas se inclinam de leve com o ponteiro (só mouse; desligado em "reduzir movimento").
 if(!reduzir&&matchMedia('(hover: hover) and (pointer: fine)').matches){
  const heroi=$('.lx-heroi'),camadas=$$('[data-lx-lean]',heroi);let alvoX=0,alvoY=0,x=0,y=0,vivo=false;
  heroi.addEventListener('pointermove',e=>{const r=heroi.getBoundingClientRect();alvoX=(e.clientX-r.left)/r.width-0.5;alvoY=(e.clientY-r.top)/r.height-0.5;if(!vivo){vivo=true;requestAnimationFrame(inclinar);}});
  heroi.addEventListener('pointerleave',()=>{alvoX=0;alvoY=0;});
  function inclinar(){
   x+=(alvoX-x)*0.08;y+=(alvoY-y)*0.08;
   camadas.forEach(c=>{const k=parseFloat(c.dataset.lxLean)||0;c.style.translate=`${(-x*k*14).toFixed(2)}px ${(-y*k*10).toFixed(2)}px`;});
   if(Math.abs(alvoX-x)+Math.abs(alvoY-y)>0.001)requestAnimationFrame(inclinar);else vivo=false;
  }
 }

 // Módulos: o filtro do índice de ajuda.
 const filtro=$('[data-lx-filtro]'),itensIndice=$$('[data-lx-indice] > li'),vazio=$('[data-lx-vazio]');
 const sem=t=>t.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
 if(filtro)filtro.addEventListener('input',()=>{
  const q=sem(filtro.value.trim());let n=0;
  itensIndice.forEach(li=>{const ok=!q||sem(li.textContent).includes(q);li.hidden=!ok;if(ok)n++;});
  if(vazio)vazio.hidden=n>0;
 });

 // Fecho: guarda o nome do escritório só nesta aba e abre o cadastro já preenchido.
 // Sem JavaScript, o formulário abre o cadastro sem pôr nada no endereço (o campo não tem "name").
 const comecar=$('[data-lx-comecar]');
 if(comecar)comecar.addEventListener('submit',e=>{
  e.preventDefault();
  const nome=$('#lx-nome-escritorio').value.trim().slice(0,180);
  try{if(nome)sessionStorage.setItem('lex_nome_escritorio',nome);}catch{}
  location.href='cadastro.html';
 });
})();
