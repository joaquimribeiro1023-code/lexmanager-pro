const PROCESSO_PAPEIS=['ADMIN','ADVOGADO','ESTAGIARIO','SECRETARIA'];
const PROCESSO_SECOES={
 prazos:{rota:'/prazos',singular:'prazo',vazio:'Nenhum prazo registrado para este processo.'},
 agenda:{rota:'/agenda',singular:'compromisso',vazio:'Nenhum compromisso registrado para este processo.'},
 documentos:{rota:'/documentos',singular:'documento',vazio:'Nenhum documento vinculado a este processo.'}
};
const processoListas=Object.fromEntries(Object.keys(PROCESSO_SECOES).map(chave=>[chave,{itens:[],cursor:0,mais:false,carregando:false,versao:0,erro:''}]));
let processoAtualId=null,processoCarregando=false;
function processoIdDaBusca(busca){
 const valores=new URLSearchParams(busca).getAll('id');
 if(valores.length!==1||! /^[1-9]\d*$/.test(valores[0]))return null;
 const id=Number(valores[0]);return Number.isSafeInteger(id)?id:null;
}
function processoLinkValido(id){const n=Number(id);return Number.isSafeInteger(n)&&n>0?n:null;}
function processoCampo(rotulo,valor,html=false){return `<div><dt>${esc(rotulo)}</dt><dd>${html?valor:esc(valor||'Não informado')}</dd></div>`;}
function renderResumoProcesso(p,usuario){
 const id=processoLinkValido(p.id),clienteId=processoLinkValido(p.cliente_id),podeEditar=['ADMIN','ADVOGADO','SECRETARIA'].includes(usuario.papel);
 const cliente=clienteId&&podeEditar?`<a href="cliente.html?id=${clienteId}">${esc(p.cliente_nome||'Ver ficha do cliente')}</a>`:esc(p.cliente_nome||'Não informado');
 return `<div class="processo-resumo-cabecalho"><div><small>NÚMERO DO PROCESSO</small><div class="processo-numero">${esc(p.numero||'Não informado')}</div><div class="processo-selos">${tag(p.situacao)}${Number(p.sigilo)===1?selo('Processo sigiloso','perigo'):selo('Acesso interno','info')}</div></div>${podeEditar&&id?`<a class="btn btn-primary" href="processos.html?editar=${id}">Editar processo</a>`:''}</div>
 <dl class="processo-campos">${processoCampo('Cliente',cliente,true)}${processoCampo('Responsável',p.responsavel_nome)}${processoCampo('Tribunal',p.tribunal)}${processoCampo('Área jurídica',p.area)}${processoCampo('Cadastrado em',dataBR(p.criado_em))}${processoCampo('Última atualização',dataBR(p.atualizado_em))}</dl>
 <div class="processo-descricao"><h2>Descrição do caso</h2><p>${esc(p.descricao||'Nenhuma descrição informada.')}</p></div>`;
}
function renderItemProcesso(chave,item){
 if(chave==='documentos'){
  const id=processoLinkValido(item.id),bytes=Number(item.tamanho_bytes),tamanho=Number.isFinite(bytes)&&bytes>=0?`${(bytes/1024).toLocaleString('pt-BR',{maximumFractionDigits:1})} KB`:'Tamanho não informado';
  return `<li><div class="processo-item"><strong>${esc(item.nome_original||'Documento')}</strong><p><span class="processo-documento-tamanho">${esc(tamanho)}</span> · Enviado em ${esc(dataBR(item.criado_em))}</p><div class="processo-item-rotulos">${selo(Number(item.compartilhar_cliente)===1?'Compartilhado no portal':'Privado',Number(item.compartilhar_cliente)===1?'info':'')}</div></div>${id?`<button type="button" class="btn btn-light btn-sm" data-processo-baixar="${id}">Baixar ↓</button>`:''}</li>`;
 }
 const prazo=chave==='prazos';
 return `<li>${caixaData(prazo?item.data_final:item.inicio)}<div class="processo-item"><strong>${esc(item.titulo||'Sem título')}</strong><p class="processo-item-data">${esc(dataBR(prazo?item.data_final:item.inicio))}${!prazo&&item.fim?` até ${esc(dataBR(item.fim))}`:''}</p>${prazo?`<p>Responsável: ${esc(item.responsavel_nome||'Não informado')}${item.origem?`<br>Origem: ${esc(item.origem)}`:''}</p>`:item.local?`<p>Local: ${esc(item.local)}</p>`:''}<div class="processo-item-rotulos">${tag(prazo?item.situacao:item.tipo)}</div></div></li>`;
}
function renderListaProcesso(chave){
 const estado=processoListas[chave],config=PROCESSO_SECOES[chave],alvo=document.getElementById(`processo-${chave}-lista`);
 const lista=estado.itens.length?`<ul class="processo-lista">${estado.itens.map(item=>renderItemProcesso(chave,item)).join('')}</ul>`:estado.erro?'':placeholder('—','Nenhum registro',config.vazio);
 const falha=estado.erro?`<div class="processo-secao-erro" role="alert"><p>${esc(estado.erro)}</p><button type="button" class="btn btn-light btn-sm" data-processo-repetir="${chave}">Tentar novamente</button></div>`:'';
 const rodape=estado.itens.length?`<div class="pagination"><span>${estado.itens.length} registro(s) carregado(s)</span>${estado.mais&&!estado.erro?`<button type="button" class="btn btn-light btn-sm" data-processo-mais="${chave}" ${estado.carregando?'disabled':''}>${estado.carregando?'Carregando…':'Carregar mais ↓'}</button>`:''}</div>`:'';
 alvo.innerHTML=lista+falha+rodape;
 alvo.setAttribute('aria-busy',String(estado.carregando));
}
async function carregarSecaoProcesso(chave,mais=false){
 const config=PROCESSO_SECOES[chave],estado=processoListas[chave];
 if(!config||estado.carregando||!processoAtualId)return;
 const versao=++estado.versao;estado.carregando=true;estado.erro='';
 if(!mais){estado.itens=[];estado.cursor=0;estado.mais=false;document.getElementById(`processo-${chave}-lista`).innerHTML='<div class="loading">Carregando…</div>';}else renderListaProcesso(chave);
 try{
  const pagina=await api(`${config.rota}?processo=${processoAtualId}${mais&&estado.cursor?`&antes=${estado.cursor}`:''}`);
  if(versao!==estado.versao)return;
  if(!Array.isArray(pagina))throw Error('Resposta indisponível. Tente novamente.');
  const cursor=pagina.length?processoLinkValido(pagina[pagina.length-1].id):0;
  if(pagina.length&&(!cursor||(mais&&cursor>=estado.cursor)))throw Error('Não foi possível continuar a lista. Atualize o processo.');
  const vistos=new Set(mais?estado.itens.map(item=>String(item.id)):[]);
  estado.itens=[...(mais?estado.itens:[]),...pagina.filter(item=>{const id=String(item.id);if(vistos.has(id))return false;vistos.add(id);return true;})];
  estado.cursor=cursor;estado.mais=pagina.length===50;
 }catch(err){if(versao===estado.versao)estado.erro=`Não foi possível carregar ${chave==='agenda'?'os compromissos':chave==='prazos'?'os prazos':'os documentos'}. ${err.message||'Tente novamente.'}`;}
 finally{if(versao===estado.versao){estado.carregando=false;renderListaProcesso(chave);}}
}
function configurarAcoesProcesso(id,usuario){
 const prazo=document.getElementById('processo-novo-prazo'),agenda=document.getElementById('processo-novo-compromisso');
 prazo.hidden=!['ADMIN','ADVOGADO','ESTAGIARIO'].includes(usuario.papel);prazo.href=`prazos.html?novo=1&processo=${id}`;
 agenda.hidden=!['ADMIN','ADVOGADO','SECRETARIA'].includes(usuario.papel);agenda.href=`agenda.html?novo=1&processo=${id}`;
 document.getElementById('processo-gerenciar-documentos').href=`documentos.html?processo=${id}`;
 document.getElementById('processo-legislacao').href=`legislacao.html?processo=${id}#processo`;
}
async function carregarProcesso(){
 if(processoCarregando||!processoAtualId)return;
 processoCarregando=true;
 const resumo=document.getElementById('processo-resumo'),conteudo=document.getElementById('processo-conteudo'),erro=document.getElementById('processo-estado'),botao=document.getElementById('processo-atualizar');
 botao.disabled=true;erro.hidden=true;resumo.hidden=false;conteudo.hidden=true;resumo.innerHTML='<div class="loading">Carregando processo…</div>';
 for(const estado of Object.values(processoListas)){estado.versao++;estado.carregando=false;estado.itens=[];estado.cursor=0;estado.erro='';}
 try{
  const p=await api(`/processos/${processoAtualId}`);
  if(!p||Number(p.id)!==processoAtualId)throw Error('Não foi possível carregar o processo.');
  document.getElementById('processo-titulo').textContent=p.titulo||'Ficha do processo';document.title=`${p.titulo||'Ficha do processo'} — LexManager`;
  resumo.innerHTML=renderResumoProcesso(p,usuarioAtual());configurarAcoesProcesso(processoAtualId,usuarioAtual());conteudo.hidden=false;
  await Promise.allSettled(Object.keys(PROCESSO_SECOES).map(chave=>carregarSecaoProcesso(chave)));
 }catch(err){
  resumo.hidden=true;erro.hidden=false;
  const indisponivel=[403,404].includes(err.status);
  erro.innerHTML=`<p>${esc(indisponivel?'Processo não encontrado ou indisponível para seu perfil.':err.message||'Não foi possível carregar o processo.')}</p><a class="btn btn-light btn-sm" href="processos.html">Voltar aos processos</a>${indisponivel?'':' <button type="button" class="btn btn-primary btn-sm" data-processo-atualizar>Tentar novamente</button>'}`;
 }finally{processoCarregando=false;botao.disabled=false;}
}
document.addEventListener('DOMContentLoaded',async()=>{
 if(!await iniciarPagina('processos',PROCESSO_PAPEIS))return;
 processoAtualId=processoIdDaBusca(location.search);
 if(!processoAtualId){
  document.getElementById('processo-resumo').hidden=true;document.getElementById('processo-atualizar').hidden=true;
  const alvo=document.getElementById('processo-estado');alvo.hidden=false;alvo.textContent='Processo inválido. Volte à lista e selecione um processo.';return;
 }
 document.getElementById('processo-atualizar').onclick=carregarProcesso;
 document.querySelector('.processo-content').addEventListener('click',async evento=>{
  const botao=evento.target.closest('button');if(!botao||botao.disabled)return;
  if(botao.hasAttribute('data-processo-atualizar')){await carregarProcesso();return;}
  const chave=botao.dataset.processoMais||botao.dataset.processoRepetir;
  if(chave&&PROCESSO_SECOES[chave]){await carregarSecaoProcesso(chave,Boolean(botao.dataset.processoMais)||processoListas[chave].itens.length>0);return;}
  if(botao.dataset.processoBaixar){
   const documento=processoListas.documentos.itens.find(item=>String(item.id)===botao.dataset.processoBaixar);if(!documento)return;
   botao.disabled=true;try{await baixarDocumento(documento.id,documento.nome_original);}catch(err){toast(err.message,'error');}finally{botao.disabled=false;}
  }
 });
 await carregarProcesso();
});
