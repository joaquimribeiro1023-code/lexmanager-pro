const $admin=id=>document.getElementById(id);
let ultimoResumo=null;
function sigla(nome){return String(nome||'?').trim().slice(0,1).toLocaleUpperCase('pt-BR')||'?';}
function dataAdmin(valor){return valor?dataBR(valor):'—';}
function estadoAcesso(p){return p==='CLIENTE'?'Cliente':({ADMIN:'Administrador',ADVOGADO:'Advogado',ESTAGIARIO:'Estagiário',FINANCEIRO:'Financeiro',SECRETARIA:'Secretaria'})[p]||p;}
function estadoAssinatura(status){return ({ATIVA:'Ativa',TRIAL:'Avaliação',ATRASADA:'Atrasada',SUSPENSA:'Suspensa',CANCELADA:'Cancelada'})[status]||status||'Não configurada';}
function renderAdministracao(d){
  ultimoResumo=d;
  $admin('escritorio-titulo').textContent=d.escritorio.nome;
  $admin('office-name').value=d.escritorio.nome;
  $admin('admin-plano').textContent='Plano '+(d.escritorio.plano_nome||'não configurado');
  $admin('admin-sub-status').textContent='Assinatura: '+estadoAssinatura(d.escritorio.assinatura_status);
  const c=d.contadores;
  const metricas=[
    ['Solicitações pendentes',c.pendentes,'aprovacoes.html','amber'],
    ['Colaboradores ativos',c.colaboradores,'usuarios.html','indigo'],
    ['Clientes cadastrados',c.clientes,'clientes.html','mint'],
    ['Processos ativos',c.processosAtivos,'processos.html','slate']
  ];
  $admin('admin-stats').innerHTML=metricas.map(([titulo,valor,href,cor])=>`<a href="${href}" class="admin-stat admin-stat-${cor}"><small>${esc(titulo)}</small><strong>${Number(valor)}</strong><span>Ver detalhes →</span></a>`).join('');
  $admin('admin-requests').innerHTML=d.solicitacoes.length?d.solicitacoes.map(s=>`<div class="admin-list-row"><span class="admin-list-avatar warning">${esc(sigla(s.nome))}</span><div class="admin-list-info"><strong>${esc(s.nome)}</strong><small>${s.tipo==='CLIENTE'?'Acesso de cliente':'Novo colaborador'} · ${esc(dataAdmin(s.solicitado_em))}</small></div><a class="btn btn-light btn-sm" href="aprovacoes.html">Analisar</a></div>`).join(''):'<div class="admin-empty">Nenhuma solicitação aguardando aprovação.</div>';
  $admin('admin-team').innerHTML=d.equipe.length?d.equipe.map(u=>`<div class="admin-list-row"><span class="admin-list-avatar">${esc(sigla(u.nome))}</span><div class="admin-list-info"><strong>${esc(u.nome)}</strong><small>${esc(estadoAcesso(u.papel))} · ${u.ativo?'Ativo':'Inativo'}</small></div><a class="admin-row-arrow" href="usuarios.html" aria-label="Gerenciar equipe">↗</a></div>`).join(''):'<div class="admin-empty">Nenhum usuário encontrado.</div>';
  $admin('admin-activity').innerHTML=d.atividade.length?d.atividade.map(a=>`<div class="admin-list-row"><span class="admin-list-avatar audit">✓</span><div class="admin-list-info"><strong>${esc(String(a.acao).replaceAll('_',' ').toLocaleLowerCase('pt-BR'))}</strong><small>${esc(a.autor||'Sistema')} · ${esc(dataAdmin(a.criado_em))}</small></div></div>`).join(''):'<div class="admin-empty">Nenhuma atividade recente registrada.</div>';
}
async function carregarAdministracao(){
  $admin('admin-refresh').disabled=true;
  const erro=$admin('admin-error');erro.hidden=true;
  try {renderAdministracao(await api('/administracao/resumo'));}
  catch(e){erro.textContent='Não foi possível carregar a Administração: '+e.message;erro.hidden=false;}
  finally{$admin('admin-refresh').disabled=false;}
}
document.addEventListener('DOMContentLoaded',async()=>{
  if(!await iniciarPagina('administracao',['ADMIN']))return;
  $admin('admin-refresh').addEventListener('click',carregarAdministracao);
  $admin('office-form').addEventListener('submit',async e=>{
    e.preventDefault();const nome=$admin('office-name').value.trim();
    if(nome.length<3)return toast('Informe um nome com pelo menos 3 caracteres.','error');
    const botao=$admin('office-save');botao.disabled=true;
    try{const r=await api('/administracao/escritorio',{method:'PATCH',body:{nome}});toast(r.mensagem);await carregarAdministracao();}
    catch(err){toast(err.message,'error');}
    finally{botao.disabled=false;}
  });
  // Dados em JSON; o arquivo completo usa o download nativo do navegador para
  // que documentos grandes não sejam acumulados em um Blob na memória da página.
  $admin('exportar-dados').addEventListener('click',async ev=>{
    const botao=ev.currentTarget;botao.disabled=true;
    try{
      const r=await fetch(window.LEX_API_BASE+'/administracao/exportar',{credentials:'same-origin',headers:{'X-Lex-Request':'1'}});
      if(!r.ok){const d=await r.json().catch(()=>({}));throw Error(d.erro||'Não foi possível gerar a exportação');}
      const url=URL.createObjectURL(await r.blob());const a=document.createElement('a');
      a.href=url;a.download=`lexmanager-exportacao-${new Date().toISOString().slice(0,10)}.json`;a.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Exportação gerada. Guarde o arquivo em local seguro.');
    }catch(err){toast(err.message,'error');}
    finally{botao.disabled=false;}
  });
  $admin('exportar-arquivos').addEventListener('click',()=>{
    window.open(window.LEX_API_BASE+'/administracao/exportar-arquivos','_blank','noopener,noreferrer');
    toast('Exportação solicitada. O download começa após a preparação; confira o manifesto incluído no arquivo.');
  });
  carregarAdministracao();
});
