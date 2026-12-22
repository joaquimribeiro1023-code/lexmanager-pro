const STORAGE_USER='lex_usuario';
// Remover o token antigo que versões anteriores guardavam acessível ao JavaScript.
sessionStorage.removeItem('lex_token');
function usuarioAtual(){try{return JSON.parse(sessionStorage.getItem(STORAGE_USER)||'null')}catch{return null}}
// JWT reside apenas no cookie HttpOnly do servidor; JavaScript nunca recebe o token.
function tokenAtual(){return usuarioAtual()?'sessao-cookie':null}
async function sair(){
 try{
  const resposta=await fetch(window.LEX_API_BASE+'/auth/logout',{method:'POST',credentials:'same-origin',headers:{'X-Lex-Request':'1'}});
  if(!resposta.ok)throw Error('Não foi possível encerrar sua sessão. Tente novamente.');
  sessionStorage.removeItem(STORAGE_USER);location.href='login.html';return true;
 }catch{
  const mensagem='Não foi possível encerrar sua sessão. Confira a conexão e tente novamente.';
  if(typeof toast==='function')toast(mensagem,'error');else if(typeof alert==='function')alert(mensagem);
  return false;
 }
}
async function api(rota,{method='GET',body,upload=false,timeoutMs}={}){
 const h={'X-Lex-Request':'1'};
 if(!upload&&body!==undefined)h['Content-Type']='application/json';
 // O limite é optativo: consultas de sessão não prendem o formulário em uma
 // rede lenta. Gravações continuam sem cancelamento automático.
 const controle=timeoutMs?new AbortController():null;
 const temporizador=controle?setTimeout(()=>controle.abort(),timeoutMs):null;
 const erroConexao=()=>{
  const erro=Error(controle?.signal.aborted?'A conexão demorou mais que o esperado. Confira o Wi-Fi e tente novamente.':'Não foi possível conectar ao sistema. Confira a conexão e tente novamente.');
  if(controle?.signal.aborted)erro.codigo='CONEXAO_LENTA';
  return erro;
 };
 try{
  let r;
  try{r=await fetch(window.LEX_API_BASE+rota,{method,credentials:'same-origin',headers:h,body:upload?body:body===undefined?undefined:JSON.stringify(body),...(controle?{signal:controle.signal}:{})});}
  catch{throw erroConexao();}
  if(r.status===401&&!rota.startsWith('/auth/')){sessionStorage.removeItem(STORAGE_USER);location.href='login.html';throw Error('Sessão expirada');}
  const dados=await r.json().catch(()=>({}));
  if(controle?.signal.aborted)throw erroConexao();
  if(!r.ok){
   // "Dados inválidos" sozinho não diz o que corrigir: mostra o motivo de cada campo (sem o nome técnico).
   const detalhes=Array.isArray(dados.detalhes)?dados.detalhes.map(String):[];
   const motivos=detalhes.map(d=>d.replace(/^[\w.]+: /,'')).join('; ');
   const erro=Error((dados.erro==='Dados inválidos'&&motivos)?motivos:dados.erro||motivos||`Erro HTTP ${r.status}`);
   erro.status=r.status;erro.codigo=dados.codigo;if(detalhes.length)erro.detalhes=detalhes;throw erro;
  }
  return dados;
 }finally{if(temporizador!==null)clearTimeout(temporizador);}
}
async function baixarDocumento(id,nome){
 const r=await fetch(window.LEX_API_BASE+`/documentos/${id}/baixar`,{credentials:'same-origin',headers:{'X-Lex-Request':'1'}});
 if(!r.ok)throw Error('Não foi possível baixar o documento');
 const url=URL.createObjectURL(await r.blob());const a=document.createElement('a');a.href=url;a.download=nome;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
// O perfil salvo no sessionStorage e apenas cache visual; o banco e a API sao a autoridade.
const PERMISSOES_PAGINAS = {
  'dashboard.html': ['ADMIN', 'ADVOGADO'],
  'processos.html': ['ADMIN', 'ADVOGADO', 'ESTAGIARIO', 'SECRETARIA'],
  'processo.html': ['ADMIN', 'ADVOGADO', 'ESTAGIARIO', 'SECRETARIA'],
  'clientes.html': ['ADMIN', 'ADVOGADO', 'SECRETARIA'],
  'cliente.html': ['ADMIN', 'ADVOGADO', 'SECRETARIA'],
  'prazos.html': ['ADMIN', 'ADVOGADO', 'ESTAGIARIO', 'SECRETARIA'],
  'assistente-prazos.html': ['ADMIN', 'ADVOGADO', 'ESTAGIARIO'],
  'consulta-tribunais.html': ['ADMIN', 'ADVOGADO'],
  'legislacao.html': ['ADMIN', 'ADVOGADO', 'ESTAGIARIO', 'SECRETARIA'],
  'tarefas.html': ['ADMIN', 'ADVOGADO', 'ESTAGIARIO', 'SECRETARIA'],
  'agenda.html': ['ADMIN', 'ADVOGADO', 'ESTAGIARIO', 'SECRETARIA'],
  'documentos.html': ['ADMIN', 'ADVOGADO', 'ESTAGIARIO', 'SECRETARIA'],
  'financeiro.html': ['ADMIN', 'FINANCEIRO'],
  'horas.html': ['ADMIN', 'ADVOGADO', 'ESTAGIARIO', 'FINANCEIRO', 'SECRETARIA'],
  'contratos.html': ['ADMIN', 'ADVOGADO', 'FINANCEIRO'],
  'oportunidades.html': ['ADMIN', 'ADVOGADO', 'SECRETARIA'],
  'relatorios.html': ['ADMIN', 'ADVOGADO', 'FINANCEIRO'],
  'publicacoes.html': ['ADMIN', 'ADVOGADO', 'ESTAGIARIO', 'SECRETARIA'],
  'automacoes.html': ['ADMIN'],
  'usuarios.html': ['ADMIN'],
  'aprovacoes.html': ['ADMIN'],
  'administracao.html': ['ADMIN'],
  'auditoria.html': ['ADMIN'],
  'portal-admin.html': ['ADMIN'],
  'assinatura.html': ['ADMIN', 'ADVOGADO', 'FINANCEIRO', 'SECRETARIA'],
  'perfil.html': ['ADMIN', 'ADVOGADO', 'ESTAGIARIO', 'FINANCEIRO', 'SECRETARIA'],
  'portal.html': ['CLIENTE'],
  'portal-processo.html': ['CLIENTE'],
  'portal-compromissos.html': ['CLIENTE'],
  'portal-documentos.html': ['CLIENTE'],
  'portal-cobrancas.html': ['CLIENTE']
};
function paginaInicialPorPapel(papel) {
  switch (papel) {
    case 'CLIENTE': return 'portal.html';
    case 'ADMIN':
    case 'ADVOGADO': return 'dashboard.html';
    case 'FINANCEIRO': return 'financeiro.html';
    case 'ESTAGIARIO': return 'tarefas.html';
    case 'SECRETARIA': return 'clientes.html';
    default: return 'login.html';
  }
}
async function protegerPagina(papeis=null) {
  let usuario;
  try {
    // Uma consulta autenticada ao banco e realizada antes da montagem do menu.
    usuario = await api('/auth/me');
    if (!usuario || !usuario.id || !usuario.papel) throw Error('Sessao invalida');
  } catch (_) {
    sessionStorage.removeItem(STORAGE_USER);
    location.replace('login.html');
    return false;
  }
  sessionStorage.setItem(STORAGE_USER, JSON.stringify(usuario));
  const pagina = location.pathname.split('/').pop().toLowerCase();
  const permitidos = PERMISSOES_PAGINAS[pagina];
  if ((permitidos && !permitidos.includes(usuario.papel)) ||
      (papeis && !papeis.includes(usuario.papel))) {
    const destino = paginaInicialPorPapel(usuario.papel);
    if (pagina !== destino) location.replace(destino);
    return false;
  }
  if (usuario.papel === 'CLIENTE' && !['portal.html', 'portal-processo.html', 'portal-compromissos.html', 'portal-documentos.html', 'portal-cobrancas.html'].includes(pagina)) {
    location.replace('portal.html');
    return false;
  }
  return true;
}
