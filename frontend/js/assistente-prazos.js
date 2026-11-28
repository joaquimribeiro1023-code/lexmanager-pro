document.addEventListener('DOMContentLoaded',async()=>{
 if(!await iniciarPagina('assistente-prazos'))return;
 let entrada=null, previsao=null,versaoCalculo=0;
 const $=(id)=>document.getElementById(id),papel=usuarioAtual().papel;
 function invalidarCalculo(){
  ++versaoCalculo;entrada=null;previsao=null;
  $('resultado-prazo').textContent='Calcule novamente após alterar os dados.';
 }
 $('form-prazo').addEventListener('input',invalidarCalculo);
 $('form-prazo').addEventListener('change',invalidarCalculo);
 if(['ADMIN','ADVOGADO'].includes(papel)){
   $('salvar-prazo').hidden=false;
   try{
    const [processos,usuarios]=await Promise.all([listarOpcoes('/processos'),listarOpcoes('/usuarios')]);
    $('processo-prazo').innerHTML='<option value="">Selecione</option>'+processos.map(p=>`<option value="${Number(p.id)}">${esc(p.numero)} · ${esc(p.titulo)}</option>`).join('');
    $('responsavel-prazo').innerHTML='<option value="">Selecione</option>'+usuarios.filter(u=>['ADMIN','ADVOGADO','ESTAGIARIO'].includes(u.papel)&&u.ativo).map(u=>`<option value="${Number(u.id)}">${esc(u.nome)}</option>`).join('');
   }catch(err){toast('Não foi possível carregar os dados: '+err.message,'error');}
 }
 // Soma às datas já digitadas os feriados das leis federais e os dias cadastrados pelo escritório.
 // Itens que dependem de lei local não entram sozinhos: incluir um dia indevido adiaria o vencimento.
 $('preencher-feriados').onclick=async()=>{
   const inicio=$('inicio').value;if(!inicio)return toast('Informe a data inicial primeiro','error');
   const ano=Number(inicio.slice(0,4)),anos=[ano,ano+1,...(Number($('quantidade').value)>200?[ano+2]:[])];
   try{
    const resp=await Promise.all(anos.flatMap(a=>[api(`/legislacao/feriados?ano=${a}${$('feriados-jf').checked?'&justicaFederal=1':''}`),api(`/legislacao/dias-sem-expediente?ano=${a}`)]));
    const feriados=resp.filter((_,i)=>i%2===0).flatMap(r=>r.feriados).filter(f=>f.data>inicio);
    const doEscritorio=resp.filter((_,i)=>i%2===1).flat().filter(d=>d.dia>inicio);
    const datas=new Set($('feriados').value.split(/[\n,;]+/).map(s=>s.trim()).filter(Boolean));
    const antes=datas.size;
    feriados.filter(f=>!f.confirmar).forEach(f=>datas.add(f.data));doEscritorio.forEach(d=>datas.add(String(d.dia).slice(0,10)));
    $('feriados').value=[...datas].sort().join('\n');
    invalidarCalculo();
    const confirmar=feriados.filter(f=>f.confirmar).map(f=>`${f.data.split('-').reverse().join('/')} (${f.nome} — ${f.fundamento})`);
    $('aviso-feriados').textContent=`${datas.size-antes} data(s) adicionada(s). Revise a lista com o calendário do tribunal.`+(confirmar.length?` Não incluídos, confirme se valem no foro: ${confirmar.join('; ')}.`:'');
   }catch(err){toast(err.message,'error');}
 };
 $('form-prazo').onsubmit=async e=>{
   e.preventDefault();entrada=null;previsao=null;const versao=++versaoCalculo;$('resultado-prazo').textContent='Calculando...';
   const feriados=$('feriados').value.split(/[\n,;]+/).map(s=>s.trim()).filter(Boolean);
   const calculo={inicio:$('inicio').value,quantidade:Number($('quantidade').value),unidade:$('unidade').value,excluirRecessoCpc:$('recesso').checked,diasSemExpediente:feriados};
   try{
    const resultado=await api('/prazos-calculo/simular',{method:'POST',body:calculo});
    if(versao!==versaoCalculo)return;
    entrada=calculo;previsao=resultado;
    const semana=new Date(`${previsao.previsao}T12:00:00`).toLocaleDateString('pt-BR',{weekday:'long'});
    $('resultado-prazo').innerHTML=`<div class="leg-resultado">${caixaData(previsao.previsao)}<div><h4>Previsão: ${esc(diaBR(previsao.previsao))} (${esc(semana)})</h4>
     <p>${Number(previsao.quantidade)} dia(s) contado(s) · ${Number(previsao.diasIgnorados)} ignorado(s)${previsao.prorrogado?` · prorrogado de ${esc(diaBR(previsao.prorrogado.de))} por falta de expediente`:''}</p>
     <p class="muted">${esc(previsao.descricao)}</p></div></div>`;
   }catch(err){if(versao===versaoCalculo){$('resultado-prazo').textContent='';toast(err.message,'error');}}
 };
 $('form-conferencia').onsubmit=async e=>{
   e.preventDefault();if(!previsao||!entrada)return toast('Calcule novamente antes de registrar','error');
   if(!confirm('Você conferiu o início do prazo, as suspensões e o calendário oficial?'))return;
   try{
    const out=await api('/prazos-calculo/registrar',{method:'POST',body:{
      calculo:entrada,processo_id:Number($('processo-prazo').value),responsavel_id:Number($('responsavel-prazo').value),
      titulo:$('titulo-prazo').value,origem:$('origem-prazo').value,
      fundamentacao:$('fundamentacao').value,confirmarConferencia:$('confirmado').checked,horaLimite:$('horaLimite').value
    }});
    toast(out.mensagem);location.href='prazos.html';
   }catch(err){toast(err.message,'error');}
 };
});
