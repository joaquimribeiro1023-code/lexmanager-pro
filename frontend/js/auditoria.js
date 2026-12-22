const ACOES_AUDITORIA={
 CRIAR:'Criar registro',ATUALIZAR:'Atualizar registro',ALTERAR_STATUS:'Alterar situação',DESATIVAR:'Desativar cliente',REATIVAR:'Reativar cliente',
 CRIAR_USUARIO:'Convidar colaborador',REENVIAR_CONVITE:'Reenviar convite da equipe',CANCELAR_CONVITE:'Cancelar convite da equipe',ALTERAR_PERMISSAO:'Alterar permissão',
 APROVAR_ACESSO:'Aprovar acesso',RECUSAR_ACESSO:'Recusar acesso',SOLICITAR_ACESSO:'Solicitar acesso',SOLICITAR_CADASTRO:'Criar escritório',ACEITAR_CONVITE:'Aceitar convite',
 ATUALIZAR_ESCRITORIO:'Atualizar escritório',EXPORTAR_DADOS:'Exportar dados',EXPORTAR_DADOS_ARQUIVOS:'Exportar dados e documentos',
 ENVIAR:'Enviar documento',BAIXAR:'Baixar documento',EXCLUIR:'Excluir registro',GERAR_CONTRATO:'Gerar contrato do funil',GERAR_PARCELAS:'Gerar parcelas do contrato',CRIAR_TERMO_DJEN:'Monitorar OAB no DJEN',REMOVER_TERMO_DJEN:'Parar de monitorar OAB',VINCULAR_PUBLICACAO:'Ligar publicação a processo',ATUALIZAR_AUTOMACAO:'Alterar automação',COMPARTILHAR_CLIENTE:'Alterar compartilhamento',
 CONVIDAR_CLIENTE:'Convidar cliente',REENVIAR_CONVITE_CLIENTE:'Reenviar convite do cliente',CANCELAR_CONVITE_CLIENTE:'Cancelar convite do cliente',ATIVAR_PORTAL:'Ativar portal',BAIXAR_PORTAL:'Baixar documento no portal',
 CONFERIR_CALCULO_PRAZO:'Conferir cálculo de prazo',VINCULAR_NORMA:'Vincular legislação',DESVINCULAR_NORMA:'Desvincular legislação',
 ALTERAR_SENHA:'Alterar senha',REDEFINIR_SENHA:'Redefinir senha',ENCERRAR_SESSOES:'Encerrar sessões',REVOGAR_SESSOES:'Revogar sessões',
 ATIVAR_MFA:'Ativar verificação em duas etapas',DESATIVAR_MFA:'Desativar verificação em duas etapas',ATIVAR_MFA_EMAIL:'Ativar código por e-mail',CONFIRMAR_EMAIL_CODIGO:'Confirmar e-mail por código',FALHA_CODIGO_CONFIRMACAO:'Código de confirmação incorreto',DESATIVAR_MFA_EMAIL:'Desativar código por e-mail',RESETAR_MFA:'Redefinir autenticador',RENOVAR_CODIGOS_MFA:'Renovar códigos de recuperação',RECUPERAR_ACESSO_MFA:'Recuperar acesso com código',
 FALHA_LOGIN_SENHA:'Tentativa com senha incorreta',FALHA_LOGIN_MFA:'Tentativa com autenticador incorreto'
};
const ENTIDADES_AUDITORIA={clientes:'Clientes',processos:'Processos',prazos:'Prazos',tarefas:'Tarefas',agenda:'Agenda',lancamentos:'Financeiro',apontamentos:'Horas',contratos:'Contratos de honorários',oportunidades:'Funil comercial',djen_termos:'OABs monitoradas (DJEN)',publicacoes:'Publicações do DJEN',automacoes:'Automações',usuarios:'Equipe e contas',escritorios:'Escritório',documentos:'Documentos',convites_clientes:'Convites do portal',solicitacoes_acesso:'Solicitações de acesso',legislacao:'Legislação',normas:'Normas',processos_normas:'Legislação do processo',dias_sem_expediente:'Dias sem expediente',assinaturas:'Assinaturas'};

function linhasAuditoria(itens){
 return itens.map(item=>`<tr><td data-label="Quando">${esc(dataBR(item.criado_em))}</td><td data-label="Ação"><strong>${esc(ACOES_AUDITORIA[item.acao]||String(item.acao).replaceAll('_',' '))}</strong><div><code>${esc(item.acao)}</code></div></td><td data-label="Área / registro">${esc(ENTIDADES_AUDITORIA[item.entidade]||String(item.entidade).replaceAll('_',' '))}${item.entidade_id!=null?`<div class="sub">Registro #${esc(item.entidade_id)}</div>`:''}</td><td data-label="Responsável">${esc(item.autor||'Sistema / conta indisponível')}</td></tr>`).join('');
}

document.addEventListener('DOMContentLoaded',async()=>{
 if(!await iniciarPagina('auditoria',['ADMIN']))return;
 const $=id=>document.getElementById(id),form=$('audit-filters');
 const preencher=(id,opcoes)=>{$(id).innerHTML+=Object.entries(opcoes).sort((a,b)=>a[1].localeCompare(b[1],'pt-BR')).map(([valor,nome])=>`<option value="${esc(valor)}">${esc(nome)}</option>`).join('');};
 preencher('audit-action',ACOES_AUDITORIA);preencher('audit-entity',ENTIDADES_AUDITORIA);
 let itens=[],cursor=null,filtros=new URLSearchParams(),versao=0,carregando=false,ultimaFoiMais=false;
 function render(){
  $('audit-count').textContent=`${itens.length} registro(s) carregado(s)${cursor?' · há registros anteriores':''}`;
  $('audit-list').innerHTML=itens.length?`<div class="table-wrap"><table class="audit-table"><thead><tr><th scope="col">Quando</th><th scope="col">Ação</th><th scope="col">Área / registro</th><th scope="col">Responsável</th></tr></thead><tbody>${linhasAuditoria(itens)}</tbody></table></div>`:placeholder('✓','Nenhum registro encontrado','Tente outro período ou remova os filtros.');
  $('audit-pagination').hidden=!cursor;
 }
 async function carregar(mais=false){
  if(mais&&(carregando||!cursor))return;
  const atual=++versao;carregando=true;ultimaFoiMais=mais;$('audit-error').hidden=true;
  $('audit-list').setAttribute('aria-busy','true');$('audit-more').disabled=true;$('audit-refresh').disabled=true;
  if(!mais){itens=[];cursor=null;$('audit-pagination').hidden=true;$('audit-count').textContent='Consultando histórico…';$('audit-list').innerHTML='<div class="loading">Carregando registros…</div>';}
  const qs=new URLSearchParams(filtros);if(mais)qs.set('antes',String(cursor));
  try{
   const pagina=await api('/administracao/auditoria'+(qs.size?'?'+qs.toString():''));if(atual!==versao)return;
   if(!Array.isArray(pagina.itens)||pagina.proximoCursor!=null&&(!Number.isSafeInteger(pagina.proximoCursor)||pagina.proximoCursor<=0))throw Error('Resposta do histórico inválida. Tente novamente.');
   const vistos=new Set(itens.map(i=>i.id));itens=mais?[...itens,...pagina.itens.filter(i=>!vistos.has(i.id))]:pagina.itens;
   cursor=pagina.proximoCursor;render();
  }catch(err){
   if(atual!==versao)return;
   $('audit-error-message').textContent='Não foi possível carregar o histórico. '+err.message;$('audit-error').hidden=false;
   if(!mais){$('audit-list').innerHTML=placeholder('!','Histórico indisponível','Use “Tentar novamente” para repetir a consulta.');$('audit-count').textContent='Consulta não concluída';}
  }finally{if(atual===versao){carregando=false;$('audit-list').setAttribute('aria-busy','false');$('audit-more').disabled=false;$('audit-refresh').disabled=false;}}
 }
 form.addEventListener('submit',evento=>{
  evento.preventDefault();const inicio=$('audit-start'),fim=$('audit-end');fim.setCustomValidity('');
  if(inicio.value&&fim.value&&inicio.value>fim.value){fim.setCustomValidity('A data final deve ser igual ou posterior à inicial.');fim.reportValidity();return;}
  filtros=new URLSearchParams();for(const [nome,id]of [['acao','audit-action'],['entidade','audit-entity'],['dataInicio','audit-start'],['dataFim','audit-end']])if($(id).value)filtros.set(nome,$(id).value);
  carregar();
 });
 $('audit-end').addEventListener('input',()=>$('audit-end').setCustomValidity(''));
 $('audit-start').addEventListener('input',()=>$('audit-end').setCustomValidity(''));
 $('audit-clear').addEventListener('click',()=>{form.reset();$('audit-end').setCustomValidity('');filtros=new URLSearchParams();carregar();});
 $('audit-refresh').addEventListener('click',()=>carregar());
 $('audit-more').addEventListener('click',()=>carregar(true));
 $('audit-retry').addEventListener('click',()=>carregar(ultimaFoiMais));
 await carregar();
});
