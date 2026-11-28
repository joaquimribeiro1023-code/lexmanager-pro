function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function dinheiro(v){return Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});}
// Seletores precisam de toda a carteira, inclusive registros fora da primeira página.
// Use apenas com listagens da API que paginam por id decrescente (50 por página).
async function listarOpcoes(rota){
 const itens=[],vistos=new Set();let cursor=null;
 while(true){
  const pagina=await api(rota+(cursor===null?'':`${rota.includes('?')?'&':'?'}antes=${cursor}`));
  if(!Array.isArray(pagina))throw Error('Não foi possível carregar as opções. Atualize a página.');
  for(const item of pagina)if(!vistos.has(item.id)){vistos.add(item.id);itens.push(item);}
  if(pagina.length<50)return itens;
  const proximo=Number(pagina[pagina.length-1].id);
  if(!Number.isSafeInteger(proximo)||proximo<=0||(cursor!==null&&proximo>=cursor))throw Error('Não foi possível carregar todas as opções. Atualize a página.');
  cursor=proximo;
 }
}
function dataBR(d){if(!d)return '—';
 // Coluna só de data (AAAA-MM-DD): formatar como texto, pois new Date() a lê como UTC e recua um dia no fuso do Brasil.
 if(/^\d{4}-\d{2}-\d{2}$/.test(String(d)))return String(d).split('-').reverse().join('/');
 const s=String(d).replace(' ','T');const x=new Date(s);return Number.isNaN(x.getTime())?String(d):x.toLocaleDateString('pt-BR')+(String(d).length>10?' · '+x.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):'');}
// Valores do banco que precisam de acento quando exibidos como rótulo.
const ROTULOS={MEDIA:'Média',ESTAGIARIO:'Estagiário',AUDIENCIA:'Audiência',REUNIAO:'Reunião',DILIGENCIA:'Diligência',CONCLUIDO:'Concluído',CONCLUIDA:'Concluída',SECRETARIA:'Secretaria',ADVOGADO:'Advogado',FINANCEIRO:'Financeiro',ADMIN:'Administrador',CLIENTE:'Cliente',CONVITE_PENDENTE:'Convite pendente',FIXO:'Honorários fixos',MENSAL:'Mensal (partido)',EXITO:'Êxito',MISTO:'Fixo + êxito',OUTRO:'Outro',VIGENTE:'Vigente',ENCERRADO:'Encerrado',CANCELADO:'Cancelado',PROSPECCAO:'Prospecção',PROPOSTA:'Proposta enviada',NEGOCIACAO:'Negociação',GANHA:'Ganha',PERDIDA:'Perdida'};
// CPF (11 dígitos) e CNPJ (14, inclusive alfanumérico) guardados sem pontuação.
function fmtDoc(d){const s=String(d||'');
 if(/^\d{11}$/.test(s))return s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/,'$1.$2.$3-$4');
 if(/^[A-Za-z0-9]{12}\d{2}$/.test(s))return s.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/,'$1.$2.$3/$4-$5');
 return s;}
function rotulo(s){const v=String(s??'');return ROTULOS[v]||v.replaceAll('_',' ');}
function tag(s){const c=String(s||'').toLowerCase().replace(/[^a-z_]/g,'');return `<span class="badge ${c}">${esc(s?rotulo(s):'—')}</span>`;}
function toast(text,tipo='success'){let root=document.querySelector('#toast-root');if(!root){root=document.createElement('div');root.id='toast-root';root.className='toast-root';document.body.appendChild(root);}const el=document.createElement('div');el.className='toast '+tipo;el.textContent=text;root.appendChild(el);setTimeout(()=>el.remove(),4200);}
function dialog(titulo,conteudo,submit,rotuloBotao='Salvar alterações →'){document.querySelector('#dialog-root')?.remove();let box=document.createElement('div');box.className='dialog-backdrop';box.id='dialog-root';box.innerHTML=`<section class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><header class="dialog-head"><h3 id="dialog-title">${esc(titulo)}</h3><button class="close" type="button" aria-label="Fechar">×</button></header><form id="dialog-form" class="dialog-body">${conteudo}<div class="form-foot"><button type="button" class="btn btn-light" data-cancel>Cancelar</button><button type="submit" class="btn btn-primary">${esc(rotuloBotao)}</button></div></form></section>`;
 document.body.appendChild(box);const form=box.querySelector('form');form.querySelector('input,select,textarea,button')?.focus();
 const onKey=e=>{if(e.key==='Escape')close()};
 const close=()=>{box.remove();document.removeEventListener('keydown',onKey)};box.querySelector('.close').onclick=close;box.querySelector('[data-cancel]').onclick=close;box.addEventListener('click',e=>{if(e.target===box)close()});
 document.addEventListener('keydown',onKey);
 form.onsubmit=async e=>{e.preventDefault();const btn=form.querySelector('[type="submit"]');btn.disabled=true;try{await submit(new FormData(form));close()}catch(err){toast(err.message,'error');}finally{btn.disabled=false}};
 return box;
}
function dialogLeitura(titulo,conteudo){
 document.querySelector('#dialog-root')?.remove();
 const box=document.createElement('div');box.className='dialog-backdrop';box.id='dialog-root';
 box.innerHTML=`<section class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><header class="dialog-head"><h3 id="dialog-title">${esc(titulo)}</h3><button class="close" type="button" aria-label="Fechar">×</button></header><div class="dialog-body">${conteudo}<div class="form-foot"><button type="button" class="btn btn-light" data-cancel>Fechar</button></div></div></section>`;
 document.body.appendChild(box);const removeBox=box.remove.bind(box);
 const onKey=e=>{if(e.key==='Escape')close()};
 const close=()=>{removeBox();document.removeEventListener('keydown',onKey)};
 box.querySelector('.close').onclick=close;box.querySelector('[data-cancel]').onclick=close;box.addEventListener('click',e=>{if(e.target===box)close()});document.addEventListener('keydown',onKey);
 return box;
}
// O servidor devolve avisoEndereco quando o link do convite usa um endereço que não abre fora deste
// computador/Wi-Fi (localhost, IP de rede local ou sem HTTPS). Sem o aviso, o convidado só vê o site "não carregar".
function avisarEnderecoConvite(resposta){
 if(!resposta||!resposta.avisoEndereco)return;
 dialogLeitura('Atenção: o link do convite pode não abrir para a pessoa convidada',`<p>${esc(resposta.avisoEndereco)}</p><p class="muted">Depois de ajustar o APP_PUBLIC_URL e reiniciar o sistema, reenvie o convite para gerar um link com o endereço correto. Veja o README, em "Testar no celular".</p>`);
}
function placeholder(icone,titulo,sub=''){return `<div class="empty"><div class="empty-icon">${icone}</div><strong>${esc(titulo)}</strong>${esc(sub)}</div>`;}
// Componentes visuais compartilhados (css/componentes.css).
// Datas são formatadas como texto: new Date('AAAA-MM-DD') é UTC e recua um dia no fuso do Brasil.
const MESES_CURTOS=['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
function diaBR(s){return s?String(s).slice(0,10).split('-').reverse().join('/'):'—';}
function caixaData(s){if(!s)return '<div class="leg-date">—</div>';const [,m,d]=String(s).slice(0,10).split('-');const hora=String(s).slice(11,16);return `<div class="leg-date">${esc(d)}<small>${MESES_CURTOS[Number(m)-1]||''}</small>${hora&&hora!=='00:00'&&hora!=='23:59'?`<small>${esc(hora)}</small>`:''}</div>`;}
function vazio(titulo,dica=''){return `<div class="leg-empty"><strong>${esc(titulo)}</strong>${dica?`<br>${esc(dica)}`:''}</div>`;}
// Dias corridos de hoje até a data (negativo = passou), sem fuso: compara só AAAA-MM-DD.
function diasAte(s){const [a,m,d]=String(s).slice(0,10).split('-').map(Number);const h=new Date();return Math.round((Date.UTC(a,m-1,d)-Date.UTC(h.getFullYear(),h.getMonth(),h.getDate()))/86400000);}
function selo(texto,tom=''){return `<span class="leg-selo ${tom}">${esc(texto)}</span>`;}
