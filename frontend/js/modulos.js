// CRUD em JS puro, com o mesmo padrão de arquivos do app de logística.
const opc=(value,text)=>({value,label:text});
const modulos={
 clientes:{rota:'/clientes',titulo:'Clientes',botao:'Novo cliente',descricao:'Cadastre pessoas físicas e jurídicas e mantenha sua carteira organizada.',
  // Rótulos de nome e documento mudam com o tipo (veja prepararFormularioCliente).
  fields:[['tipo','Tipo de cliente','select',[opc('PF','Pessoa física'),opc('PJ','Pessoa jurídica (empresa)')]],['nome','Nome completo'],['documento','CPF'],['email','E-mail (opcional)','email'],['telefone','Telefone (opcional)'],['observacoes','Observações (opcional)','textarea']],
  colunas:[['nome','Cliente'],['documento','CPF / CNPJ'],['tipo','Tipo','tipocliente'],['telefone','Telefone'],['email','E-mail'],['ativo','Situação','boolean']]},
 processos:{rota:'/processos',titulo:'Processos',botao:'Novo processo',descricao:'Controle o histórico da carteira jurídica do escritório.',
  fields:[['numero','Número do processo'],['titulo','Título do processo'],['cliente_id','Cliente','lookup:clientes'],['responsavel_id','Advogado responsável','lookup:usuarios'],['tribunal','Tribunal'],['area','Área jurídica'],['situacao','Situação','select',[opc('ATIVO','Ativo'),opc('SUSPENSO','Suspenso'),opc('ENCERRADO','Encerrado'),opc('ARQUIVADO','Arquivado')]],['sigilo','Processo sigiloso','select',[opc('0','Não'),opc('1','Sim')]],['descricao','Descrição','textarea']],
  colunas:[['titulo','Processo'],['numero','Número'],['cliente_nome','Cliente'],['responsavel_nome','Responsável'],['situacao','Situação','badge']]},
 prazos:{rota:'/prazos',titulo:'Prazos jurídicos',botao:'Novo prazo',descricao:'Registre prazos manualmente ou use o assistente de estimativa com conferência jurídica.',
  fields:[['titulo','Descrição do prazo'],['processo_id','Processo','lookup:processos'],['responsavel_id','Responsável','lookup:usuarios'],['origem','Origem (intimação, despacho etc.)'],['data_final','Data e hora limite','datetime-local'],['criterio','Critério de contagem / conferência','textarea'],['situacao','Situação','select',[opc('ABERTO','Aberto'),opc('CONCLUIDO','Concluído'),opc('CANCELADO','Cancelado')]]],
  colunas:[['titulo','Prazo'],['processo_numero','Processo'],['responsavel_nome','Responsável'],['data_final','Vencimento','date'],['situacao','Situação','badge']]},
 tarefas:{rota:'/tarefas',titulo:'Tarefas',botao:'Nova tarefa',descricao:'Distribua e acompanhe as atividades internas da equipe.',
  fields:[['titulo','Título'],['responsavel_id','Responsável','lookup:usuarios'],['prioridade','Prioridade','select',[opc('BAIXA','Baixa'),opc('MEDIA','Média'),opc('ALTA','Alta')]],['situacao','Situação','select',[opc('A_FAZER','A fazer'),opc('EM_ANDAMENTO','Em andamento'),opc('CONCLUIDA','Concluída')]],['data_entrega','Data de entrega','datetime-local'],['descricao','Descrição','textarea']],
  colunas:[['titulo','Tarefa'],['responsavel_nome','Responsável'],['data_entrega','Entrega','date'],['prioridade','Prioridade','badge'],['situacao','Situação','badge']]},
 agenda:{rota:'/agenda',titulo:'Agenda',botao:'Novo compromisso',descricao:'Organize audiências, reuniões, diligências e demais compromissos.',
  fields:[['titulo','Compromisso'],['tipo','Tipo','select',[opc('AUDIENCIA','Audiência'),opc('REUNIAO','Reunião'),opc('DILIGENCIA','Diligência'),opc('OUTRO','Outro')]],['inicio','Início','datetime-local'],['fim','Fim','datetime-local'],['local','Local / link da reunião'],['processo_id','Processo relacionado','lookup:processos:optional'],['observacoes','Observações','textarea'],['compartilhar_cliente','Mostrar compromisso ao cliente no portal?','select',[opc('0','Não, manter privado'),opc('1','Sim, liberar')]]],
  colunas:[['titulo','Compromisso'],['tipo','Tipo'],['inicio','Data/hora','date'],['local','Local'],['processo_numero','Processo'],['compartilhar_cliente','Portal do cliente','shared']]},
 financeiro:{rota:'/financeiro',titulo:'Financeiro',botao:'Novo lançamento',descricao:'Contas a receber e a pagar: honorários, custas, mensalidades e despesas do escritório.',
  opcionais:['categoria','centro_custo','pago_em','cliente_id'],
  fields:[['descricao','Descrição'],['tipo','Tipo','select',[opc('RECEITA','Receita'),opc('DESPESA','Despesa')]],['categoria','Categoria (ex.: Honorários, Custas, Aluguel, Salários)'],['centro_custo','Centro de custo (opcional, ex.: Trabalhista, Cível)'],['valor','Valor (R$)','number'],['vencimento','Vencimento','date-only'],['status','Situação','select',[opc('PENDENTE','Pendente'),opc('PAGO','Pago')]],['pago_em','Data do pagamento (se pago; vazio = hoje)','date-only'],['cliente_id','Cliente vinculado','lookup:financeiro/clientes:optional'],['compartilhar_cliente','Mostrar cobrança no portal do cliente?','select',[opc('0','Não, manter privado'),opc('1','Sim, liberar')]],['repetir_meses','Repetir todo mês (só ao criar)','select',[opc('1','Não repetir'),...[2,3,4,6,12,18,24,36].map(n=>opc(String(n),`Por ${n} meses`))]]],
  colunas:[['descricao','Descrição'],['categoria','Categoria'],['tipo','Tipo'],['valor','Valor','money'],['vencimento','Vencimento','date'],['status','Situação','statusfin'],['pago_em','Pago em','date'],['cliente_nome','Cliente'],['compartilhar_cliente','Portal do cliente','shared']]},
 // ---- Mecânicas trazidas do OfficeManager ----
 horas:{rota:'/horas',titulo:'Horas',botao:'Lançar horas',descricao:'Registre o tempo dedicado a cada cliente e processo. É a base do relatório de quanto cada cliente rende por hora.',
  opcionais:['cliente_id','processo_id','valor_hora'],
  fields:[['data','Data','date-only'],['minutos','Tempo (ex.: 1:30 ou 1,5)','duracao'],['descricao','O que foi feito'],['usuario_id','Quem trabalhou','lookup:opcoes/usuarios'],['cliente_id','Cliente','lookup:opcoes/clientes:optional'],['processo_id','Processo','lookup:processos:optional'],['faturavel','Faturável ao cliente?','select',[opc('1','Sim'),opc('0','Não, trabalho interno')]],['valor_hora','Valor da hora (R$, opcional)','number']],
  colunas:[['data','Data','date'],['descricao','Atividade'],['usuario_nome','Pessoa'],['cliente_nome','Cliente'],['processo_numero','Processo'],['minutos','Tempo','duracao'],['faturavel','Faturável','simnao']]},
 contratos:{rota:'/contratos',titulo:'Contratos de honorários',botao:'Novo contrato',descricao:'Honorários fixos, mensais (partido) e de êxito, com aviso de vencimento. As parcelas vão direto para o Financeiro.',
  opcionais:['numero','processo_id','valor','percentual_exito','fim','observacoes'],
  fields:[['titulo','Objeto do contrato (ex.: Ação trabalhista — fulano)'],['numero','Número (opcional)'],['tipo','Tipo de honorários','select',[opc('FIXO','Honorários fixos'),opc('MENSAL','Mensal (partido)'),opc('EXITO','Êxito'),opc('MISTO','Fixo + êxito'),opc('OUTRO','Outro')]],['cliente_id','Cliente','lookup:opcoes/clientes'],['processo_id','Processo (opcional)','lookup:processos:optional'],['valor','Valor total ou mensal (R$, opcional)','number'],['percentual_exito','Percentual de êxito (%, opcional)','number'],['inicio','Início da vigência','date-only'],['fim','Fim da vigência (opcional)','date-only'],['situacao','Situação','select',[opc('VIGENTE','Vigente'),opc('ENCERRADO','Encerrado'),opc('CANCELADO','Cancelado')]],['observacoes','Observações (opcional)','textarea']],
  colunas:[['titulo','Contrato'],['tipo','Tipo','badge'],['cliente_nome','Cliente'],['processo_numero','Processo'],['valor','Valor','money'],['fim','Vence em','vencimento'],['parcelas','Parcelas','num'],['situacao','Situação','badge']]},
 oportunidades:{rota:'/oportunidades',titulo:'Funil comercial',botao:'Nova oportunidade',descricao:'Acompanhe consultas e propostas até o fechamento. Oportunidade ganha vira contrato de honorários em um clique.',
  opcionais:['cliente_id','contato','area','valor','previsao','responsavel_id','observacoes'],
  fields:[['titulo','Oportunidade (ex.: Revisão de contrato — Empresa X)'],['cliente_id','Cliente','lookup:opcoes/clientes:optional'],['contato','Contato (se ainda não é cliente)'],['area','Área jurídica (opcional)'],['valor','Honorários estimados (R$, opcional)','number'],['previsao','Previsão de fechamento (opcional)','date-only'],['responsavel_id','Responsável','lookup:opcoes/usuarios:optional'],['situacao','Etapa','select',[opc('PROSPECCAO','Prospecção'),opc('PROPOSTA','Proposta enviada'),opc('NEGOCIACAO','Negociação'),opc('GANHA','Ganha'),opc('PERDIDA','Perdida')]],['observacoes','Observações (opcional)','textarea']],
  colunas:[['titulo','Oportunidade'],['cliente_nome','Cliente'],['contato','Contato'],['area','Área'],['valor','Valor','money'],['previsao','Previsão','date'],['responsavel_nome','Responsável'],['situacao','Etapa','badge']]},
 usuarios:{rota:'/usuarios',titulo:'Equipe e permissões',botao:'Convidar colaborador',descricao:'Escolha o perfil e envie o convite. O colaborador cria a própria senha e confirma o e-mail pelo link, sem outra aprovação.',
  fields:[['nome','Nome'],['email','E-mail','email'],['papel','Perfil','select',[opc('SECRETARIA','Secretaria'),opc('ADVOGADO','Advogado'),opc('ESTAGIARIO','Estagiário'),opc('FINANCEIRO','Financeiro'),opc('ADMIN','Administrador')]]],
  colunas:[['nome','Usuário'],['email','E-mail'],['papel','Permissão','papel'],['ativo','Status','acesso']]}
};
// Abas por situação (filtradas no servidor). A primeira é a padrão; com busca vinda do topo, abre "Todos".
const ABAS={
 clientes:[['ATIVO','Ativos'],['INATIVO','Desativados'],['TODOS','Todos']],
 processos:[['ATIVO','Ativos'],['SUSPENSO','Suspensos'],['ENCERRADO','Encerrados'],['ARQUIVADO','Arquivados'],['','Todos']],
 prazos:[['ABERTO','Abertos'],['VENCIDO','Atrasados'],['CONCLUIDO','Concluídos'],['CANCELADO','Cancelados'],['','Todos']],
 tarefas:[['A_FAZER','A fazer'],['EM_ANDAMENTO','Em andamento'],['VENCIDO','Atrasadas'],['CONCLUIDA','Concluídas'],['','Todas']],
 financeiro:[['PENDENTE','Pendentes'],['VENCIDO','Vencidos'],['PAGO','Pagos'],['','Todos']],
 horas:[['SEMANA','Esta semana'],['HOJE','Hoje'],['MES','Este mês'],['FATURAVEL','Faturáveis'],['','Todas']],
 contratos:[['VIGENTE','Vigentes'],['A_VENCER','Vencem em 30 dias'],['ENCERRADO','Encerrados'],['CANCELADO','Cancelados'],['','Todos']],
 oportunidades:[['ABERTAS','Em aberto'],['PROSPECCAO','Prospecção'],['PROPOSTA','Proposta'],['NEGOCIACAO','Negociação'],['GANHA','Ganhas'],['PERDIDA','Perdidas'],['','Todas']]
};
// Próxima etapa do funil em um clique, sem abrir o formulário.
const AVANCAR={oportunidades:{PROSPECCAO:['PROPOSTA','Proposta enviada'],PROPOSTA:['NEGOCIACAO','Em negociação'],NEGOCIACAO:['GANHA','Ganha']}};
const spans=lista=>lista.filter(Boolean).map(x=>`<span>${esc(x)}</span>`).join('');
function urgencia(data,aberto){
 if(!data||!aberto)return '';const d=diasAte(data);
 if(d===0&&String(data).length>10&&new Date(String(data).replace(' ','T')).getTime()<Date.now())return selo('Horário vencido','perigo');
 if(d<0)return selo(`Vencido há ${-d} dia(s)`,'perigo');if(d===0)return selo('Vence hoje','perigo');
 if(d<=3)return selo(`Vence em ${d} dia(s)`,'alerta');if(d<=7)return selo(`Em ${d} dias`,'info');return selo(`Em ${d} dias`);
}
// Conteúdo do cartão de cada módulo; módulos sem entrada continuam só em tabela.
const CARTOES={
 processos:p=>({topo:`<span class="leg-mono">${esc(p.numero)}</span>${tag(p.situacao)}${p.sigilo?selo('Sigiloso','perigo'):''}`,titulo:p.titulo,
  texto:p.cliente_nome,meta:[p.responsavel_nome&&'Resp.: '+p.responsavel_nome,p.tribunal,p.area],
  extra:`<a href="legislacao.html?processo=${Number(p.id)}#processo">Legislação</a>`}),
 clientes:c=>({topo:`${selo(c.tipo==='PJ'?'Pessoa jurídica':'Pessoa física','info')}${c.ativo===0?selo('Desativado','alerta'):''}<span class="leg-mono">${esc(fmtDoc(c.documento))}</span>`,titulo:c.nome,meta:[c.email,c.telefone]}),
 prazos:z=>({data:z.data_final,topo:`${urgencia(z.data_final,z.situacao==='ABERTO')}${tag(z.situacao)}`,titulo:z.titulo,
  meta:[z.processo_numero&&'Processo '+z.processo_numero,z.responsavel_nome&&'Resp.: '+z.responsavel_nome,z.origem]}),
 tarefas:t=>({data:t.data_entrega,topo:`${tag(t.prioridade)}${tag(t.situacao)}${urgencia(t.data_entrega,t.situacao!=='CONCLUIDA')}`,titulo:t.titulo,
  texto:t.descricao&&String(t.descricao).slice(0,160),meta:[t.responsavel_nome&&'Resp.: '+t.responsavel_nome]})
};
const atual=document.body.dataset.page;
let registros=[],ultimoId=0,temMais=false,filtrosBusca=new URLSearchParams(location.search).get('q')?.trim()||'',lookups={};
let versaoLista=0,carregandoMais=false,versaoResumoFinanceiro=0;
// ?situacao= abre direto uma aba (o sino do Financeiro leva aos vencidos).
const situacaoPedida=new URLSearchParams(location.search).get('situacao');
let situacaoAtual=ABAS[atual]?.some(a=>a[0]===situacaoPedida)?situacaoPedida:ABAS[atual]&&!filtrosBusca?ABAS[atual][0][0]:'';
let visao=CARTOES[atual]?'cartoes':'tabela';
try{visao=localStorage.getItem('lex_visao_'+atual)||visao;}catch{}
// Mesmas regras de gravação do servidor (canWrite em routes/crud.ts): a tela só oferece o que será aceito ao salvar.
const ESCRITA={clientes:['ADMIN','ADVOGADO','SECRETARIA'],processos:['ADMIN','ADVOGADO','SECRETARIA'],agenda:['ADMIN','ADVOGADO','SECRETARIA'],
 prazos:['ADMIN','ADVOGADO','ESTAGIARIO'],tarefas:['ADMIN','ADVOGADO','ESTAGIARIO','SECRETARIA'],financeiro:['ADMIN','FINANCEIRO'],usuarios:['ADMIN'],
 horas:['ADMIN','ADVOGADO','ESTAGIARIO','FINANCEIRO','SECRETARIA'],contratos:['ADMIN','ADVOGADO','FINANCEIRO'],oportunidades:['ADMIN','ADVOGADO','SECRETARIA']};
// Exclusão definitiva (DELETE no servidor), por tela.
const EXCLUSAO={financeiro:['ADMIN','FINANCEIRO'],horas:['ADMIN','ADVOGADO','ESTAGIARIO','FINANCEIRO','SECRETARIA'],contratos:['ADMIN'],oportunidades:['ADMIN','ADVOGADO']};
function podeExcluir(){return (EXCLUSAO[atual]||[]).includes(usuarioAtual()?.papel);}
// Horas: cada pessoa lança e altera só as próprias; o administrador, as de todos.
function lerDuracao(texto){const t=String(texto||'').trim().replace(',','.');let m=/^(\d{1,2}):([0-5]\d)$/.exec(t);if(m)return Number(m[1])*60+Number(m[2]);if(/^\d{1,2}(\.\d{1,2})?$/.test(t))return Math.round(Number(t)*60);return 0;}
function formatarDuracao(min){const n=Number(min)||0;return `${Math.floor(n/60)}h${String(n%60).padStart(2,'0')}`;}
function podeModificar(){return (ESCRITA[atual]||[]).includes(usuarioAtual()?.papel);}
// O estagiário só cria e altera prazos e tarefas atribuídos a ele mesmo.
function podeModificarItem(item){const u=usuarioAtual();if(atual==='horas')return podeModificar()&&(u?.papel==='ADMIN'||Number(item.usuario_id)===Number(u?.id));if(atual==='contratos'||atual==='oportunidades'||atual==='financeiro')return podeModificar();return podeModificar()&&(u?.papel!=='ESTAGIARIO'||Number(item.responsavel_id)===Number(u.id));}
function linkFicha(item){
 if(atual==='processos')return `<a class="btn btn-light btn-sm" href="processo.html?id=${Number(item.id)}">Ver processo →</a>`;
 if(atual==='clientes'&&item.ativo!==0)return `<a class="btn btn-light btn-sm" href="cliente.html?id=${Number(item.id)}">Ver ficha →</a>`;
 return '';
}
function estadoConviteEquipe(item){return item.convite_status||(item.convite_pendente?'PENDENTE':item.ativo?'ACEITO':'INATIVO');}
function acessoEquipe(item){
 const estado=estadoConviteEquipe(item),rotulos={PENDENTE:'Convite pendente',EXPIRADO:'Convite expirado',ACEITO:'Ativo',INATIVO:'Desativado',APROVACAO_PENDENTE:'Aguardando aprovação',CONFIRMACAO_PENDENTE:'Confirmar e-mail'};
 const tom=estado==='ACEITO'?'info':['EXPIRADO','CONFIRMACAO_PENDENTE'].includes(estado)?'alerta':'';
 const validade=['PENDENTE','EXPIRADO'].includes(estado)&&item.convite_expira_em?`<br><small class="muted">${estado==='EXPIRADO'?'Expirou':'Válido até'} ${esc(dataBR(item.convite_expira_em))}</small>`:'';
 return selo(rotulos[estado]||'Acesso pendente',tom)+validade;
}
function renderValor(item,col){const [k,,tipo]=col,valor=item[k];if(k==='documento')return esc(fmtDoc(valor));if(tipo==='badge')return tag(valor);if(tipo==='shared')return tag(valor?'LIBERADO':'PRIVADO');if(tipo==='papel')return esc(rotulo(valor));if(tipo==='date')return esc(dataBR(valor));if(tipo==='money')return esc(dinheiro(valor));if(tipo==='boolean')return tag(valor?'ATIVO':'INATIVO');if(tipo==='acesso')return acessoEquipe(item);if(tipo==='statusfin')return valor==='PENDENTE'&&item.vencimento&&diasAte(item.vencimento)<0?selo('Vencido','perigo'):tag(valor);if(tipo==='tipocliente')return esc(valor==='PJ'?'Pessoa jurídica':'Pessoa física');if(tipo==='duracao')return esc(formatarDuracao(valor));if(tipo==='simnao')return valor?'Sim':selo('Interno');if(tipo==='num')return esc(Number(valor||0).toLocaleString('pt-BR'));if(tipo==='vencimento'){if(!valor)return '—';const d=diasAte(valor),ativo=item.situacao==='VIGENTE';return esc(dataBR(valor))+(ativo&&d<0?' '+selo('Vencido','perigo'):ativo&&d<=30?' '+selo(`Em ${d} dia(s)`,'alerta'):'');}return esc(valor===null||valor===''?'—':valor);}
function botoesAcao(item){
 if(atual==='clientes'&&item.ativo===0)return podeModificar()?`<button class="btn btn-primary btn-sm" data-reativar="${Number(item.id)}">Reativar cliente</button>`:'';
 if(!podeModificarItem(item))return '';
 if(atual==='usuarios'){
  const estado=estadoConviteEquipe(item),pendente=['PENDENTE','EXPIRADO'].includes(estado);
  if(estado==='APROVACAO_PENDENTE')return '<a class="btn btn-light btn-sm" href="aprovacoes.html">Analisar solicitação</a>';
  return `${pendente?`<button class="btn btn-primary btn-sm" data-reenviar-convite="${Number(item.id)}">Reenviar convite</button><button class="btn btn-light btn-sm" data-cancelar-convite="${Number(item.id)}">Cancelar convite</button>`:''}${estado==='CONFIRMACAO_PENDENTE'?'<a class="btn btn-light btn-sm" href="aprovacoes.html">Ver confirmação</a>':''}<button class="btn btn-light btn-sm" data-permissao="${Number(item.id)}">Permissões</button>${Number(item.id)!==Number(usuarioAtual()?.id)?`<button class="btn btn-light btn-sm" data-resetar-mfa="${Number(item.id)}">Redefinir MFA</button>`:''}`;
 }
 const excluir=podeExcluir()?`<button class="btn btn-danger btn-sm" data-excluir="${Number(item.id)}">Excluir</button>`:'';
 if(atual==='horas')return `<button class="btn btn-light btn-sm" data-editar="${Number(item.id)}">Editar</button>${excluir}`;
 if(atual==='contratos'){
  const papel=usuarioAtual()?.papel,financeiro=['ADMIN','FINANCEIRO'].includes(papel);
  const parcelas=financeiro&&item.situacao==='VIGENTE'?`<button class="btn btn-primary btn-sm" data-parcelas="${Number(item.id)}">Gerar parcelas</button>`:'';
  const ver=financeiro&&Number(item.parcelas)?`<a class="btn btn-light btn-sm" href="financeiro.html?contrato=${Number(item.id)}">Ver parcelas (${Number(item.parcelas)})</a>`:'';
  return `${parcelas}${ver}<button class="btn btn-light btn-sm" data-editar="${Number(item.id)}">Editar</button>${excluir}`;
 }
 if(atual==='oportunidades'){
  const prox=AVANCAR.oportunidades[item.situacao];
  const avancar=prox?`<button class="btn btn-light btn-sm" data-avancar="${esc(prox[0])}" data-id="${Number(item.id)}">${esc(prox[1])} →</button>`:'';
  const podeGerar=['ADMIN','ADVOGADO'].includes(usuarioAtual()?.papel);
  const contrato=item.situacao==='GANHA'?(item.contrato_id?`<a class="btn btn-light btn-sm" href="contratos.html?editar=${Number(item.contrato_id)}">Ver contrato</a>`:podeGerar?`<button class="btn btn-primary btn-sm" data-gerar-contrato="${Number(item.id)}">Gerar contrato</button>`:''):'';
  return `${avancar}${contrato}<button class="btn btn-light btn-sm" data-editar="${Number(item.id)}">Editar</button>${excluir}`;
 }
 if(atual==='financeiro')return `${item.status==='PENDENTE'?`<button class="btn btn-primary btn-sm" data-situacao-lancamento="PAGO" data-id="${Number(item.id)}">Marcar como pago</button>`:`<button class="btn btn-light btn-sm" data-situacao-lancamento="PENDENTE" data-id="${Number(item.id)}">Voltar a pendente</button>`}<button class="btn btn-light btn-sm" data-editar="${Number(item.id)}">Editar</button>${excluir}`;
 // Atalho para fechar tarefa ou prazo sem abrir o formulário.
 const concluir=atual==='tarefas'&&item.situacao!=='CONCLUIDA'?'CONCLUIDA':atual==='prazos'&&item.situacao==='ABERTO'?'CONCLUIDO':'';
 return `${concluir?`<button class="btn btn-primary btn-sm" data-concluir="${concluir}" data-id="${Number(item.id)}">Concluir</button>`:''}<button class="btn btn-light btn-sm" data-editar="${item.id}">Editar</button>${atual==='clientes'?`<button class="btn btn-danger btn-sm" data-apagar="${item.id}">Desativar</button>`:''}`;
}
function linhaTabela(item,m){const cells=m.colunas.map(c=>`<td>${c[0]==='titulo'||c[0]==='nome'?`<strong>${renderValor(item,c)}</strong>`:renderValor(item,c)}</td>`).join('');
 return `<tr>${cells}<td><div class="table-actions">${linkFicha(item)}${botoesAcao(item)||(!linkFicha(item)?'<span class="muted">—</span>':'')}</div></td></tr>`;
}
function cartao(item){
 const c=CARTOES[atual](item);
 const cabeca=`<div><div class="leg-ref">${c.topo}</div><h4>${esc(c.titulo||'—')}</h4></div>`;
 const meta=spans(c.meta||[]);
 return `<article class="leg-card">${c.data!==undefined?`<div class="leg-card-head">${caixaData(c.data)}${cabeca}</div>`:cabeca}${c.texto?`<p>${esc(c.texto)}</p>`:''}${meta?`<div class="leg-meta">${meta}</div>`:''}<div class="leg-actions">${linkFicha(item)}${botoesAcao(item)}${c.extra||''}</div></article>`;
}
// Totais do Financeiro, atualizados junto com a lista (inclusive depois de marcar como pago).
async function carregarResumoFinanceiro(){
 const alvo=document.getElementById('module-notice');if(!alvo)return;
 const versao=++versaoResumoFinanceiro;
 try{
  const r=await api('/financeiro/resumo');
  if(versao!==versaoResumoFinanceiro)return;
  const cartao=(cor,titulo,valor,nota)=>`<div class="admin-stat admin-stat-${cor}"><small>${esc(titulo)}</small><strong>${esc(dinheiro(valor))}</strong><span>${esc(nota)}</span></div>`;
  alvo.innerHTML=`<section class="admin-stat-grid fin-resumo" aria-label="Resumo financeiro">${cartao('indigo','A receber',r.aReceber,'receitas pendentes')}${cartao('amber','Receitas vencidas',r.vencido,r.qtdReceitasVencidas?`${r.qtdReceitasVencidas} lançamento(s) em atraso`:'nada em atraso')}${cartao('mint','Recebido no mês',r.recebidoMes,'pagos com vencimento neste mês')}${cartao('slate','A pagar',r.aPagar,'despesas pendentes')}</section>`;
 }catch{if(versao===versaoResumoFinanceiro)alvo.innerHTML='';}
}
async function carregar(adicionar=false){
 if(adicionar&&carregandoMais)return;
 const versao=adicionar?versaoLista:++versaoLista;
 carregandoMais=adicionar;
 const m=modulos[atual];if(atual==='financeiro'&&!adicionar)carregarResumoFinanceiro();if(!adicionar)document.getElementById('table-box').innerHTML='<div class="loading">Carregando registros...</div>';
 try{
  const qs=new URLSearchParams();if(atual==='usuarios'&&document.getElementById('mostrar-clientes')?.checked)qs.set('incluirClientes','1');// CPF/CNPJ fica gravado sem pontuação: "123.456" também precisa encontrar o cliente.
  const termoBusca=atual==='clientes'&&/^[\d.\-\/\s]+$/.test(filtrosBusca)?filtrosBusca.replace(/[.\-\/\s]/g,''):filtrosBusca;
  if(termoBusca)qs.set('q',termoBusca);const contratoPedido=new URLSearchParams(location.search).get('contrato');if(atual==='financeiro'&&/^[1-9]\d*$/.test(contratoPedido||''))qs.set('contrato',contratoPedido);if(situacaoAtual)qs.set('situacao',situacaoAtual);if(adicionar&&ultimoId)qs.set('antes',String(ultimoId));
  const pagina=await api(m.rota+'?'+qs.toString());
  if(versao!==versaoLista)return;
  registros=adicionar?[...registros,...pagina]:pagina;
  ultimoId=pagina.length?pagina[pagina.length-1].id:0;temMais=pagina.length===50;
  document.getElementById('result-count').textContent=`${registros.length} registro(s) carregado(s)`;
  const lista=visao==='cartoes'&&CARTOES[atual]
   ?`<div class="leg-grid">${registros.map(cartao).join('')}</div>`
   :`<div class="table-wrap"><table><thead><tr>${m.colunas.map(c=>`<th>${esc(c[1])}</th>`).join('')}<th style="text-align:right">Ações</th></tr></thead><tbody>${registros.map(i=>linhaTabela(i,m)).join('')}</tbody></table></div>`;
  const aba=ABAS[atual]?.find(a=>a[0]===situacaoAtual);
  document.getElementById('table-box').innerHTML=registros.length?`${lista}${temMais?'<div class="pagination"><button class="btn btn-light" id="carregar-mais" type="button">Carregar registros mais antigos ↓</button></div>':''}`
   :vazio(filtrosBusca?'Nenhum resultado para a busca':situacaoAtual&&aba?`Nenhum registro em “${aba[1]}”`:'Nenhum registro ainda',podeModificar()?'Use “'+m.botao+'” para incluir.':'');
 }catch(err){if(versao===versaoLista)document.getElementById('table-box').innerHTML=placeholder('!','Erro ao carregar',err.message);}
 finally{if(versao===versaoLista)carregandoMais=false;}
}
async function obterLookup(nome){if(!lookups[nome])lookups[nome]=await (nome==='financeiro/clientes'||nome.startsWith('opcoes/')?api('/'+nome):listarOpcoes('/'+nome));return lookups[nome]}
// Responsável de processo e de prazo precisa ser da área jurídica (o servidor recusa secretaria e
// financeiro); o estagiário só atribui a si mesmo. O valor já gravado sempre continua disponível.
function opcaoPermitida(chave,x,valorAtual){
 if(chave==='usuario_id'&&atual==='horas'){const u=usuarioAtual();return u?.papel==='ADMIN'||String(x.id)===String(valorAtual)||Number(x.id)===Number(u?.id);}
 if(chave!=='responsavel_id'||String(x.id)===String(valorAtual))return true;
 if(atual==='oportunidades')return true;
 const u=usuarioAtual();if(u?.papel==='ESTAGIARIO')return Number(x.id)===Number(u.id);
 return atual==='tarefas'||!x.papel||['ADMIN','ADVOGADO','ESTAGIARIO'].includes(x.papel);
}
// ---- Cadastro de cliente: rótulos, exemplo e máscara acompanham o tipo; o CPF/CNPJ é conferido antes de enviar.
const TIPOS_CLIENTE={PF:{doc:'CPF',nome:'Nome completo',exemplo:'000.000.000-00',modelo:'###.###.###-##',max:11},
 PJ:{doc:'CNPJ',nome:'Razão social',exemplo:'00.000.000/0000-00',modelo:'##.###.###/####-##',max:14}};
function aplicarModelo(bruto,modelo){let s='',i=0;for(const ch of modelo){if(i>=bruto.length)break;s+=ch==='#'?bruto[i++]:ch;}return s;}
function formatarDocumento(valor,tipo){const t=TIPOS_CLIENTE[tipo]?tipo:'PF';const bruto=t==='PF'?valor.replace(/\D/g,''):valor.toUpperCase().replace(/[^A-Z0-9]/g,'');return aplicarModelo(bruto.slice(0,TIPOS_CLIENTE[t].max),TIPOS_CLIENTE[t].modelo);}
function formatarTelefone(valor){const d=valor.replace(/\D/g,'').slice(0,11);return aplicarModelo(d,d.length>10?'(##) #####-####':'(##) ####-####');}
// Mesmo cálculo do servidor (utils/common.ts), inclusive o CNPJ alfanumérico.
function cpfConfere(c){if(!/^\d{11}$/.test(c)||/^(\d)\1{10}$/.test(c))return false;const dv=(b,p)=>{let s=0;for(let i=0;i<b.length;i++)s+=Number(b[i])*(p-i);const r=(s*10)%11;return r===10?0:r;};return dv(c.slice(0,9),10)===Number(c[9])&&dv(c.slice(0,10),11)===Number(c[10]);}
function cnpjConfere(c){if(!/^[A-Z0-9]{12}\d{2}$/.test(c)||/^([A-Z0-9])\1{11}\d{2}$/.test(c))return false;const p1=[5,4,3,2,9,8,7,6,5,4,3,2],p2=[6,...p1];const dv=(b,p)=>{const r=[...b].reduce((t,ch,i)=>t+(ch.charCodeAt(0)-48)*p[i],0)%11;return String(r<2?0:11-r);};const a=dv(c.slice(0,12),p1);return c.slice(-2)===a+dv(c.slice(0,12)+a,p2);}
function erroDocumento(tipo,valor){
 const t=TIPOS_CLIENTE[tipo]?tipo:'PF',n=valor.toUpperCase().replace(/[.\-/\s]/g,'');
 if(!n)return `Informe o ${TIPOS_CLIENTE[t].doc}.`;
 if(t==='PF')return cpfConfere(n)?'':n.length!==11?'O CPF tem 11 números.':'CPF inválido: confira os números digitados.';
 return cnpjConfere(n)?'':n.length!==14?'O CNPJ tem 14 caracteres.':'CNPJ inválido: confira os caracteres digitados.';
}
function prepararFormularioCliente(box){
 const f=box.querySelector('form'),tipo=f.elements.tipo,doc=f.elements.documento,nome=f.elements.nome,email=f.elements.email,tel=f.elements.telefone;
 const rotuloDe=campo=>campo.closest('.field').querySelector('label');
 const aviso=document.createElement('p');aviso.className='help erro-campo';aviso.setAttribute('role','alert');doc.closest('.field').append(aviso);
 const dica=document.createElement('p');dica.className='help';dica.textContent='Usado para convidar o cliente ao Portal do cliente.';email.closest('.field').append(dica);
 tel.placeholder='(00) 00000-0000';email.placeholder='cliente@exemplo.com.br';
 const conferir=(mostrar=true)=>{const erro=erroDocumento(tipo.value,doc.value);if(mostrar||!erro){aviso.textContent=erro;if(erro)doc.setAttribute('aria-invalid','true');else doc.removeAttribute('aria-invalid');}return erro;};
 const aplicarTipo=()=>{const cfg=TIPOS_CLIENTE[tipo.value]||TIPOS_CLIENTE.PF;rotuloDe(doc).textContent=cfg.doc;rotuloDe(nome).textContent=cfg.nome;nome.placeholder=tipo.value==='PJ'?'Ex.: Empresa Alfa Ltda':'Ex.: João Pereira';
  doc.placeholder=cfg.exemplo;doc.inputMode=tipo.value==='PJ'?'text':'numeric';doc.maxLength=cfg.modelo.length;doc.value=formatarDocumento(doc.value,tipo.value);if(doc.value)conferir(Boolean(aviso.textContent));};
 // Formata enquanto digita só com o cursor no fim, para não pular o cursor ao corrigir no meio.
 const noFim=campo=>campo.selectionStart===campo.value.length;
 doc.addEventListener('input',()=>{if(noFim(doc))doc.value=formatarDocumento(doc.value,tipo.value);if(aviso.textContent)conferir();});
 doc.addEventListener('blur',()=>{doc.value=formatarDocumento(doc.value,tipo.value);if(doc.value)conferir();});
 tel.addEventListener('input',()=>{if(noFim(tel)&&!tel.value.trim().startsWith('+'))tel.value=formatarTelefone(tel.value);});
 tipo.addEventListener('change',aplicarTipo);aplicarTipo();
 box.conferirDocumento=()=>conferir(true);
}
// Depois de cadastrar, os próximos passos naturais ficam a um clique (antes era preciso procurar no menu).
function proximosPassosCliente(id,nome){
 const n=Number(id),papel=usuarioAtual()?.papel;if(!Number.isSafeInteger(n)||n<=0)return;
 const acoes=[];
 if(ESCRITA.processos.includes(papel))acoes.push(`<a class="btn btn-primary" href="processos.html?novo=1&cliente=${n}">Abrir processo para este cliente</a>`);
 if(papel==='ADMIN')acoes.push(`<a class="btn btn-light" href="portal-admin.html?cliente=${n}">Convidar para o Portal do cliente</a>`);
 if(acoes.length)dialogLeitura('Cliente cadastrado',`<p><strong>${esc(nome)}</strong> já está na carteira do escritório. Quer continuar?</p><div class="table-actions proximos-passos">${acoes.join('')}</div>`);
}
// Erros de validação do servidor ("documento: CPF inválido") viram texto com o nome do campo como aparece na tela.
const TRADUCOES_ERRO=[[/^Invalid email$/i,'e-mail inválido'],[/^Required$/i,'campo obrigatório'],[/^String must contain at least 1 character\(s\)$/i,'campo obrigatório'],
 [/^String must contain at most (\d+) character\(s\)$/i,'no máximo $1 caracteres'],[/^Expected number.*$/i,'número inválido'],[/^Invalid enum value.*$/i,'opção inválida']];
function erroComCampos(err,box){
 if(!Array.isArray(err.detalhes))return err;
 const partes=err.detalhes.map(d=>{
  const i=d.indexOf(': '),chave=i>0?d.slice(0,i):'';let texto=i>0?d.slice(i+2):d;
  for(const [re,pt] of TRADUCOES_ERRO)if(re.test(texto)){texto=texto.replace(re,pt);break;}
  const campo=chave?box.querySelector(`[name="${chave.replace(/[^\w]/g,'')}"]`):null;
  if(campo){campo.setAttribute('aria-invalid','true');campo.addEventListener('input',()=>campo.removeAttribute('aria-invalid'),{once:true});}
  const rotulo=campo?.closest('.field')?.querySelector('label')?.textContent.replace(/ \(opcional\)$/,'');
  return rotulo?`${rotulo}: ${texto}`:texto;
 });
 const erro=Error(partes.join(' · '));erro.status=err.status;return erro;
}
const ROTULO_SALVAR={clientes:'Cadastrar cliente →',usuarios:'Enviar convite →'};
async function formulario(item=null){const m=modulos[atual],campos=[];const u=usuarioAtual();
 const fields=atual==='prazos'&&item?[...m.fields,['justificativa','Justificativa da alteração de data','textarea']]:atual==='financeiro'&&item?m.fields.filter(f=>f[0]!=='repetir_meses'):m.fields;
 const hoje=new Date().toLocaleDateString('sv-SE');
 for(const [chave,rotulo,tipo,opcoes] of fields){let control='',v=item?.[chave]??'';
  // Prazo criado a partir de uma publicação do DJEN chega com título e origem preenchidos.
  if(!item&&atual==='prazos'&&(chave==='titulo'||chave==='origem')){const pre=new URLSearchParams(location.search).get(chave);if(pre)v=pre.slice(0,chave==='origem'?255:180);}
  if(tipo?.startsWith('lookup:')){
   // Lista opcional sem permissão para o perfil (ex.: Financeiro não lê processos) fica vazia em vez de travar o formulário.
   const [,source,optional]=tipo.split(':');let lista=[];try{lista=await obterLookup(source);}catch(err){if(!optional)throw err;}
   if(!item&&chave==='cliente_id'){const pre=new URLSearchParams(location.search).get('cliente');if(pre)v=pre;}
   if(!item&&chave==='processo_id'){const pre=new URLSearchParams(location.search).get('processo');if(pre)v=pre;}
   if(!item&&chave==='responsavel_id'&&u?.papel==='ESTAGIARIO')v=u.id;
   if(!item&&chave==='usuario_id')v=u?.id;
   const itens=lista.filter(x=>x.ativo!==0&&opcaoPermitida(chave,x,v));
   let options=itens.map(x=>`<option value="${x.id}" ${String(x.id)===String(v)?'selected':''}>${esc(source==='processos'?x.numero+' · '+x.titulo:x.nome)}</option>`).join('');
   // Vínculo que não está mais na lista (cliente desativado, processo fora do alcance do perfil) não some ao editar.
   if(item&&v!==''&&v!=null&&!itens.some(x=>String(x.id)===String(v)))options=`<option value="${esc(v)}" selected>${esc(item[chave.replace(/_id$/,'_nome')]||item[chave.replace(/_id$/,'_numero')]||'Registro atual')}</option>`+options;
   control=`<select name="${chave}" ${optional?'':'required'}><option value="">${optional?'Nenhum':'Selecione...'}</option>${options}</select>`;
   // Lista obrigatória vazia: explica o motivo em vez de deixar um campo sem opções.
   if(!optional&&!options)control+=`<p class="help">${source==='processos'&&u?.papel==='ESTAGIARIO'?'Você ainda não é responsável por nenhum processo. Peça a um advogado ou ao administrador para atribuir um a você.':'Nada disponível para escolher. Cadastre primeiro e depois volte a este formulário.'}</p>`;
  }else if(tipo==='select'){
   // A secretaria não grava processo sigiloso (o servidor recusa): a opção nem aparece.
   const lista=atual==='processos'&&chave==='sigilo'&&u?.papel==='SECRETARIA'?opcoes.filter(o=>o.value==='0'):opcoes;
   control=`<select name="${chave}">${lista.map(o=>`<option value="${esc(o.value)}" ${String(o.value)===String(v)?'selected':''}>${esc(o.label)}</option>`).join('')}</select>`;
  }else if(tipo==='textarea')control=`<textarea name="${chave}">${esc(v)}</textarea>`;
  else if(tipo==='duracao')control=`<input name="${chave}" type="text" inputmode="decimal" placeholder="1:30" value="${esc(v===''?'':formatarDuracao(v).replace('h',':'))}" pattern="\\d{1,2}(:[0-5]\\d|[.,]\\d{1,2})?" required>`;
  else{if(tipo==='datetime-local')v=String(v).replace(' ','T').slice(0,19);if(tipo==='date-only')v=String(v).slice(0,10);if(!item&&tipo==='date-only'&&(chave==='data'||chave==='inicio'))v=hoje;
   const opcionalCfg=m.opcionais?.includes(chave);
   control=`<input name="${chave}" type="${['datetime-local','email','password','number'].includes(tipo)?tipo:tipo==='date-only'?'date':'text'}" value="${esc(v)}" ${tipo==='datetime-local'?'step="1"':''} ${tipo==='number'?(opcionalCfg?'step="0.01" min="0"':'step="0.01" min="0.01"'):''}${chave==='percentual_exito'?' max="100"':''} ${tipo==='password'?'minlength="12"':''} ${(([...(atual==='usuarios'?[]:['email']),'telefone','tribunal','area','local','data_entrega','fim','observacoes','descricao','criterio']).includes(chave)||(chave==='processo_id'&&atual==='agenda')||(chave==='cliente_id'&&atual==='financeiro')||opcionalCfg)?'':'required'}>`;
  }
  // id/for: clicar no rótulo foca o campo e leitores de tela anunciam o nome certo.
  campos.push(`<div class="field ${tipo==='textarea'?'full':''}"><label for="campo-${chave}">${esc(rotulo)}</label>${control.replace(`name="${chave}"`,`name="${chave}" id="campo-${chave}"`)}</div>`);
 }
 const orientacao=atual==='usuarios'?'<p class="muted">O convite vale por 48 horas. Escolha apenas as permissões necessárias para o trabalho desta pessoa. Ela receberá um link para criar a própria senha.</p>':'';
 const SINGULAR={clientes:'cliente',processos:'processo',prazos:'prazo',tarefas:'tarefa',agenda:'compromisso',financeiro:'lançamento',usuarios:'colaborador',horas:'lançamento de horas',contratos:'contrato',oportunidades:'oportunidade'};
 const box=dialog(item?`Editar ${SINGULAR[atual]||'registro'}`:m.botao,orientacao+`<div class="field-grid">${campos.join('')}</div>`,async(form)=>{
  if(atual==='clientes'){const erro=box.conferirDocumento?.();if(erro){box.querySelector('[name="documento"]')?.focus();throw Error(erro);}}
  const body={};for(const [chave,,tipo] of fields){let v=form.get(chave);
   if(m.opcionais?.includes(chave)&&(v===''||v==null)){body[chave]=null;continue;}
   if(tipo==='duracao'){const min=lerDuracao(v);if(!min){box.querySelector(`[name="${chave}"]`)?.focus();throw Error('Informe o tempo como 1:30 (horas:minutos) ou 1,5 (horas).');}body[chave]=min;continue;}
   if(chave==='repetir_meses'){if(Number(v)>1)body[chave]=Number(v);continue;}
   if(tipo==='number')v=Number(v);if(tipo?.startsWith('lookup:'))v=v?Number(v):null;body[chave]=v||(['email','telefone','tribunal','area','local','observacoes','descricao','criterio','data_entrega','fim'].includes(chave)?null:v);}
  if(atual==='prazos'&&item){
   const normalizar=v=>{const s=String(v).replace('T',' ');return s.length===16?s+':00':s;};
   if(normalizar(body.data_final)!==normalizar(item.data_final)&&!String(body.justificativa||'').trim()){
    box.querySelector('[name="justificativa"]')?.focus();throw Error('Informe a justificativa para alterar a data do prazo.');
   }
  }
  let resposta;
  try{resposta=await api(m.rota+(item?'/'+item.id:''),{method:item?'PUT':'POST',body});}catch(err){throw erroComCampos(err,box);}
  toast(resposta.mensagem|| (item?'Registro atualizado':'Registro criado'));if(resposta.linkDev)prompt('Convite do colaborador (ambiente local, sem e-mail configurado). Copie o link e envie só à pessoa convidada:',resposta.linkDev);lookups={};await carregar();avisarEnderecoConvite(resposta);
  if(atual==='clientes'&&!item)proximosPassosCliente(resposta.id,body.nome);
 },item?'Salvar alterações →':ROTULO_SALVAR[atual]||'Salvar →');
 if(atual==='clientes')prepararFormularioCliente(box);
}
// Contrato de honorários → parcelas a receber no Financeiro (categoria Honorários).
function gerarParcelas(contrato,confirmar=false){
 const hoje=new Date().toLocaleDateString('sv-SE');
 const sugerido=contrato.valor?(contrato.tipo==='MENSAL'?Number(contrato.valor):Number(contrato.valor)):'';
 dialog('Gerar parcelas · '+contrato.titulo,`<p class="muted">As parcelas entram no Financeiro como honorários a receber de <strong>${esc(contrato.cliente_nome||'')}</strong>, uma por mês.</p><div class="field-grid"><div class="field"><label for="parc-n">Número de parcelas</label><input id="parc-n" name="parcelas" type="number" min="1" max="120" value="${contrato.tipo==='MENSAL'?12:1}" required></div><div class="field"><label for="parc-valor">Valor de cada parcela (R$)</label><input id="parc-valor" name="valor_parcela" type="number" step="0.01" min="0.01" value="${esc(sugerido)}" required></div><div class="field"><label for="parc-venc">Primeiro vencimento</label><input id="parc-venc" name="primeiro_vencimento" type="date" value="${hoje}" required></div><div class="field"><label for="parc-portal">Mostrar no portal do cliente?</label><select id="parc-portal" name="compartilhar_cliente"><option value="0">Não, manter privado</option><option value="1">Sim, liberar</option></select></div></div>`,async fd=>{
  const body={parcelas:Number(fd.get('parcelas')),valor_parcela:Number(fd.get('valor_parcela')),primeiro_vencimento:String(fd.get('primeiro_vencimento')),compartilhar_cliente:Number(fd.get('compartilhar_cliente')),...(confirmar?{confirmar_novas:true}:{})};
  try{const r=await api('/contratos/'+Number(contrato.id)+'/parcelas',{method:'POST',body});toast(r.mensagem);await carregar();}
  catch(err){if(err.codigo==='PARCELAS_EXISTENTES'&&!confirmar&&confirm(err.message+' Gerar mesmo assim?')){const r=await api('/contratos/'+Number(contrato.id)+'/parcelas',{method:'POST',body:{...body,confirmar_novas:true}});toast(r.mensagem);await carregar();return;}throw err;}
 },'Gerar parcelas →');
}
// Oportunidade ganha → contrato de honorários vigente com o mesmo cliente e valor.
function gerarContrato(op){
 const hoje=new Date().toLocaleDateString('sv-SE');
 dialog('Gerar contrato · '+op.titulo,`<p class="muted">Cria o contrato de honorários vigente com ${esc(op.cliente_nome||'o cliente')}${op.valor?' no valor de '+esc(dinheiro(op.valor)):''}. Depois, gere as parcelas em Contratos de honorários.</p><div class="field-grid"><div class="field"><label for="ct-tipo">Tipo de honorários</label><select id="ct-tipo" name="tipo"><option value="FIXO">Honorários fixos</option><option value="MENSAL">Mensal (partido)</option><option value="EXITO">Êxito</option><option value="MISTO">Fixo + êxito</option><option value="OUTRO">Outro</option></select></div><div class="field"><label for="ct-numero">Número (opcional)</label><input id="ct-numero" name="numero" maxlength="60"></div><div class="field"><label for="ct-inicio">Início da vigência</label><input id="ct-inicio" name="inicio" type="date" value="${hoje}" required></div><div class="field"><label for="ct-fim">Fim (opcional)</label><input id="ct-fim" name="fim" type="date"></div></div>`,async fd=>{
  const r=await api('/oportunidades/'+Number(op.id)+'/contrato',{method:'POST',body:{tipo:String(fd.get('tipo')),inicio:String(fd.get('inicio')),fim:String(fd.get('fim')||''),numero:String(fd.get('numero')||'').trim()||null}});
  toast(r.mensagem);await carregar();
 },'Gerar contrato →');
}
// "Cadastrar pessoa": cliente e colaborador continuam com cadastros, regras e permissões próprios.
// O botão só pergunta quem será cadastrado e abre o formulário certo (na outra aba, via ?novo=1).
function tiposPessoaPermitidos(){const p=usuarioAtual()?.papel;return [(ESCRITA.clientes||[]).includes(p)&&'clientes',p==='ADMIN'&&'usuarios'].filter(Boolean);}
function cadastrarPessoa(){
 const tipos=tiposPessoaPermitidos();
 if(tipos.length<2)return formulario();
 const opcao=(valor,titulo,texto)=>`<label class="pessoa-opcao"><input type="radio" name="tipo" value="${valor}" ${valor===atual?'checked':''} required><span><strong>${titulo}</strong><small>${texto}</small></span></label>`;
 dialog('Cadastrar pessoa',`<fieldset class="pessoa-escolha"><legend>Quem você vai cadastrar?</legend>${opcao('clientes','Cliente','Pessoa física ou empresa atendida pelo escritório. Cadastro com CPF ou CNPJ; o acesso ao portal é opcional.')}${opcao('usuarios','Colaborador da equipe','Advogado, estagiário, secretaria ou financeiro. Recebe convite por e-mail e entra com o perfil de permissão escolhido.')}</fieldset>`,async fd=>{
  const tipo=String(fd.get('tipo'));
  if(tipo===atual){setTimeout(()=>formulario().catch(err=>toast(err.message,'error')),0);return;}
  location.href=(tipo==='usuarios'?'usuarios.html':'clientes.html')+'?novo=1';
 },'Continuar →');
 return Promise.resolve();
}
async function alterarPermissao(item){
 const perfis=['ADMIN','ADVOGADO','ESTAGIARIO','FINANCEIRO','SECRETARIA','CLIENTE'];
 let cl=[];
 try{cl=await listarOpcoes('/clientes');}catch(err){toast('Não foi possível carregar os clientes: '+err.message,'error');return;}
 const opcoesClientes=cl.map(c=>`<option value="${c.id}" ${Number(item.cliente_id)===Number(c.id)?'selected':''}>${esc(c.nome)} (ID ${c.id})</option>`).join('');
 dialog('Permissão · '+item.nome,`<div class="field-grid"><div class="field"><label>Perfil</label><select name="papel" id="perfil-papel">${perfis.map(p=>`<option value="${p}" ${p===item.papel?'selected':''}>${p}</option>`).join('')}</select></div><div class="field"><label>Situação</label><select name="ativo"><option value="1" ${item.ativo?'selected':''}>Ativo</option><option value="0" ${!item.ativo?'selected':''}>Desativado</option></select></div><div class="field"><label>Cadastro de cliente (obrigatório quando o perfil é CLIENTE)</label><select name="clienteId"><option value="">Selecione se for cliente</option>${opcoesClientes}</select></div></div>`,async form=>{
  const papel=form.get('papel');const clienteId=form.get('clienteId');
  if(papel==='CLIENTE'&&!clienteId)throw Error('Selecione o cliente vinculado ao portal.');
  await api('/usuarios/'+item.id,{method:'PATCH',body:{papel,ativo:form.get('ativo')==='1',clienteId:papel==='CLIENTE'?Number(clienteId):null}});
  toast('Permissão atualizada e sessões anteriores encerradas');carregar();
 });
}
document.addEventListener('DOMContentLoaded',async()=>{
 const m=modulos[atual];if(!m||!(await iniciarPagina(atual,atual==='financeiro'?['ADMIN','FINANCEIRO']:atual==='usuarios'?['ADMIN']:null)))return;
 document.getElementById('module-title').textContent=m.titulo;document.getElementById('module-desc').textContent=m.descricao;document.getElementById('new-label').textContent='+ '+((atual==='clientes'||atual==='usuarios')&&tiposPessoaPermitidos().length>1?'Cadastrar pessoa':m.botao);
 if(!podeModificar())document.getElementById('new-btn').hidden=true;
 const contratoFiltro=new URLSearchParams(location.search).get('contrato');
 if(atual==='financeiro'&&/^[1-9]\d*$/.test(contratoFiltro||''))document.getElementById('module-notice').insertAdjacentHTML('afterend','<div class="notice">Mostrando só as parcelas de um contrato de honorários. <a href="financeiro.html">Ver todos os lançamentos</a> · <a href="contratos.html">Voltar aos contratos</a></div>');
 if(atual==='horas')document.getElementById('module-notice').innerHTML='<div class="notice">Cada pessoa lança as próprias horas. Veja o total por cliente e quanto ele pagou por hora em <a href="relatorios.html">Relatórios</a>.</div>';
 if(atual==='prazos')document.getElementById('module-notice').innerHTML='<div class="notice">Para estimar datas em dias úteis ou corridos, utilize <a href="assistente-prazos.html">Calcular prazos</a>. A conferência de regras, intimações e calendário do tribunal continua obrigatória.</div>';
 if(atual==='usuarios'){
  document.getElementById('module-notice').innerHTML='<div class="notice">Aqui ficam as contas da equipe. Clientes recebem o convite do portal na aba <a href="portal-admin.html">Acesso ao portal</a>; pedidos pelo caminho opcional de aprovação ficam em <a href="aprovacoes.html">Solicitações</a>.</div>';
  const mostrarClientes=document.getElementById('mostrar-clientes');if(mostrarClientes)mostrarClientes.checked=new URLSearchParams(location.search).get('clientes')==='1';
  document.getElementById('mostrar-clientes')?.addEventListener('change',()=>carregar());
 }
 document.getElementById('search').value=filtrosBusca;
 if(atual==='clientes')document.getElementById('search').placeholder='Buscar por nome ou CPF/CNPJ...';
 const painel=document.getElementById('table-box').closest('.panel');
 if(ABAS[atual]){
  const nav=document.createElement('nav');nav.className='leg-tabs';nav.setAttribute('role','tablist');nav.setAttribute('aria-label','Filtrar por situação');
  nav.innerHTML=ABAS[atual].map(([v,t])=>`<button class="leg-tab" type="button" role="tab" data-situacao="${esc(v)}" aria-selected="${v===situacaoAtual}">${esc(t)}</button>`).join('');
  nav.onclick=e=>{const b=e.target.closest('[data-situacao]');if(!b)return;situacaoAtual=b.dataset.situacao;nav.querySelectorAll('.leg-tab').forEach(x=>x.setAttribute('aria-selected',String(x===b)));carregar();};
  painel.prepend(nav);
 }
 if(CARTOES[atual]){
  const v=document.createElement('div');v.className='leg-view';v.setAttribute('role','group');v.setAttribute('aria-label','Modo de exibição');
  const marcar=()=>v.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.visao===visao)));
  v.innerHTML='<button type="button" data-visao="cartoes">▦ Cartões</button><button type="button" data-visao="tabela">☰ Tabela</button>';
  v.onclick=e=>{const b=e.target.closest('[data-visao]');if(!b)return;visao=b.dataset.visao;try{localStorage.setItem('lex_visao_'+atual,visao);}catch{}marcar();carregar();};
  marcar();document.getElementById('result-count').after(v);
 }
 document.getElementById('new-btn').onclick=()=>((atual==='clientes'||atual==='usuarios')?cadastrarPessoa():formulario()).catch(err=>toast(err.message,'error'));
 let debounce;document.getElementById('search').addEventListener('input',e=>{clearTimeout(debounce);debounce=setTimeout(()=>{filtrosBusca=e.target.value.trim();carregar()},300)});
 document.getElementById('table-box').onclick=async e=>{const b=e.target.closest('button');if(!b)return;if(b.id==='carregar-mais'){carregar(true);return;}
  if(b.dataset.concluir){
   const alvo=registros.find(x=>String(x.id)===String(b.dataset.id));
   if(atual==='prazos'&&!confirm(`Marcar o prazo "${alvo?.titulo||''}" como concluído?`))return;
   b.disabled=true;try{await api(`${modulos[atual].rota}/${Number(b.dataset.id)}/status`,{method:'PATCH',body:{status:b.dataset.concluir}});toast(atual==='prazos'?'Prazo concluído':'Tarefa concluída');await carregar();}catch(err){toast(err.message,'error');}finally{b.disabled=false;}return;
  }
  if(b.dataset.avancar){b.disabled=true;try{await api(`${modulos[atual].rota}/${Number(b.dataset.id)}/status`,{method:'PATCH',body:{status:b.dataset.avancar}});toast('Etapa atualizada');await carregar();}catch(err){toast(err.message,'error');}finally{b.disabled=false;}return;}
  if(b.dataset.excluir){const alvo=registros.find(x=>String(x.id)===String(b.dataset.excluir));const nome=alvo?.titulo||alvo?.descricao||'este registro';if(!confirm(`Excluir definitivamente "${nome}"? Esta ação não pode ser desfeita.`))return;b.disabled=true;try{const r=await api(`${modulos[atual].rota}/${Number(b.dataset.excluir)}`,{method:'DELETE'});toast(r.mensagem||'Registro excluído');await carregar();}catch(err){toast(err.message,'error');b.disabled=false;}return;}
  if(b.dataset.parcelas){const alvo=registros.find(x=>String(x.id)===String(b.dataset.parcelas));if(alvo)gerarParcelas(alvo);return;}
  if(b.dataset.gerarContrato){const alvo=registros.find(x=>String(x.id)===String(b.dataset.gerarContrato));if(alvo)gerarContrato(alvo);return;}
  if(b.dataset.situacaoLancamento){const novo=b.dataset.situacaoLancamento;b.disabled=true;try{await api('/financeiro/'+Number(b.dataset.id)+'/status',{method:'PATCH',body:{status:novo}});toast(novo==='PAGO'?'Lançamento marcado como pago':'Lançamento voltou a pendente');await carregar();}catch(err){toast(err.message,'error');}finally{b.disabled=false;}return;}
  const id=b.dataset.editar||b.dataset.permissao||b.dataset.apagar||b.dataset.reativar||b.dataset.resetarMfa||b.dataset.reenviarConvite||b.dataset.cancelarConvite;
  const item=registros.find(x=>String(x.id)===String(id));if(!item)return;
  if(b.dataset.reativar){
   if(!confirm(`Reativar o cadastro de ${item.nome}? O acesso ao portal precisa ser autorizado novamente pelo administrador.`))return;
   b.disabled=true;try{const r=await api('/clientes/'+Number(item.id)+'/reativar',{method:'PATCH'});toast(r.mensagem||'Cliente reativado');lookups={};await carregar();}catch(err){toast(err.message,'error');}finally{b.disabled=false;}return;
  }
  if(b.dataset.reenviarConvite){b.disabled=true;try{const r=await api('/usuarios/'+Number(item.id)+'/reenviar-convite',{method:'POST',body:{}});toast(r.mensagem);if(r.linkDev)prompt('Novo convite. Nenhum e-mail foi enviado; copie o link e entregue somente à pessoa convidada:',r.linkDev);await carregar();avisarEnderecoConvite(r);}catch(err){toast(err.message,'error');}finally{b.disabled=false;}return;}
  if(b.dataset.cancelarConvite){if(!confirm(`Cancelar o convite de ${item.nome}? O link deixará de funcionar e a conta será desativada.`))return;b.disabled=true;try{const r=await api('/usuarios/'+Number(item.id)+'/convite',{method:'DELETE'});toast(r.mensagem);await carregar();}catch(err){toast(err.message,'error');}finally{b.disabled=false;}return;}
  if(b.dataset.editar)formulario(item).catch(err=>toast(err.message,'error'));
  if(b.dataset.permissao)alterarPermissao(item);
  if(b.dataset.resetarMfa)dialog('Redefinir MFA',`<p>Redefinir o MFA de <strong>${esc(item.nome)}</strong>? Confirme a identidade desta pessoa antes de continuar. O autenticador, os códigos de recuperação e as sessões atuais serão invalidados.</p><div class="field"><label for="reset-mfa-senha">Sua senha atual</label><input id="reset-mfa-senha" name="senha" type="password" autocomplete="current-password" required maxlength="200"></div>`,async fd=>{const r=await api('/usuarios/'+Number(item.id)+'/resetar-mfa',{method:'POST',body:{senha:String(fd.get('senha')||'')}});toast(r.mensagem);},'Redefinir MFA');
  if(b.dataset.apagar&&confirm('Desativar este cliente? O histórico existente será mantido.')){try{await api(m.rota+'/'+id,{method:'DELETE'});toast('Cliente desativado');carregar()}catch(err){toast(err.message,'error')}}
 };
 carregar();
 const parametros=new URLSearchParams(location.search),editar=parametros.get('editar');
 if(editar&&podeModificar()){
  try{
   if(!/^[1-9]\d*$/.test(editar)||!Number.isSafeInteger(Number(editar)))throw Error('Registro inválido para edição.');
   const item=await api(m.rota+'/'+editar);
   if(!podeModificarItem(item))throw Error('Você não tem permissão para editar este registro.');
   await formulario(item);
  }catch(err){toast(err.message,'error');}
 }else if(parametros.get('novo')==='1' && podeModificar()){formulario().catch(err=>toast(err.message,'error'));}
});
