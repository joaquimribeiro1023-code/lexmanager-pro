document.addEventListener('DOMContentLoaded',async()=>{
 if(!await iniciarPagina('consulta-tribunais'))return;
 const $=id=>document.getElementById(id);
 try{
  const procs=await listarOpcoes('/processos');
  $('p-tribunal').innerHTML='<option value="">Selecione...</option>'+procs.filter(p=>!p.sigilo).map(p=>`<option value="${Number(p.id)}">${esc(p.numero)} · ${esc(p.titulo)}</option>`).join('');
 }catch(e){toast(e.message,'error');}
 $('datajud-form').onsubmit=async ev=>{
  ev.preventDefault();$('consulta-resultado').textContent='Consultando o DataJud...';
  try{
   const r=await api('/tribunais/consultar',{method:'POST',body:{processoId:Number($('p-tribunal').value),tribunal:$('alias-tribunal').value}});
   if(!r.encontrado){$('consulta-resultado').innerHTML=`<div class="notice">Processo não encontrado no índice consultado. ${esc(r.aviso)}</div>`;return;}
   const s=r.resultado;
   // DataJud devolve datas ISO (2024-05-10T14:30:00.000Z) ou compactas (20240510143000); normaliza para AAAA-MM-DD HH:MM.
   const dataJud=v=>{const t=String(v||'');const c=/^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?/.exec(t);if(c&&!t.includes('-'))return `${c[1]}-${c[2]}-${c[3]} ${c[4]||'00'}:${c[5]||'00'}`;return t.replace('T',' ').slice(0,16);};
   const movs=[...s.movimentos].sort((a,b)=>dataJud(b.dataHora).localeCompare(dataJud(a.dataHora)));
   $('consulta-resultado').innerHTML=`<div class="notice"><strong>${esc(r.origem)}</strong><p>${esc(r.aviso)}</p></div>
   <div class="leg-cols" style="margin-top:14px"><article class="leg-card"><div class="leg-ref"><span class="leg-mono">${esc(s.numeroProcesso)}</span>${s.grau?selo(s.grau,'info'):''}</div><h4>${esc(s.classe||'Classe não informada')}</h4>
    <div class="leg-meta"><span>Tribunal: ${esc(s.tribunal||'—')}</span><span>Ajuizamento: ${esc(s.dataAjuizamento?diaBR(dataJud(s.dataAjuizamento)):'—')}</span></div><p>Órgão julgador: ${esc(s.orgaoJulgador||'—')}</p></article>
    <div><h4 style="margin:0 0 10px">Movimentações públicas recentes</h4>${movs.length?`<ul class="leg-list">${movs.map(m=>`<li>${caixaData(dataJud(m.dataHora))}<div class="leg-info"><strong>${esc(m.nome)}</strong><span>${esc(diaBR(dataJud(m.dataHora)))}</span></div></li>`).join('')}</ul>`:vazio('Sem movimentações retornadas')}</div></div>`;
  }catch(e){$('consulta-resultado').textContent='';toast(e.message,'error');}
 };
});
