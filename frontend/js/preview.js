// Adaptador exclusivo de preview.html. Todos os registros abaixo são fictícios.
// A prévia não carrega api.js/config.js, cookies, sessionStorage ou serviços externos.
const PERMISSOES_PAGINAS=Object.fromEntries([
 'dashboard','processos','clientes','agenda','prazos','assistente-prazos','consulta-tribunais',
 'legislacao','tarefas','documentos','administracao','financeiro','usuarios','aprovacoes',
 'portal-admin','assinatura','perfil','horas','contratos','oportunidades','relatorios','publicacoes','automacoes'
].map(pagina=>[pagina+'.html',['ADMIN']]));
function usuarioAtual(){return {id:1,escritorioId:1,escritorioNome:'Escritório Demonstração',nome:'Marina Almeida',papel:'ADMIN',email:'marina@example.test'};}
function paginaInicialPorPapel(){return 'preview.html';}
function tokenAtual(){return 'preview';}
function protegerPagina(){return true;}
function sair(){toast('Demonstração visual: nenhuma sessão real foi iniciada.');}
function dataExemplo(dias,hora='17:00:00'){
 const d=new Date();d.setDate(d.getDate()+dias);
 return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')} ${hora}`;
}
async function api(rota){
 if(rota==='/auth/mfa/status')return {ativo:true,codigosRestantes:10};
 if(rota==='/aprovacoes/contador')return {pendentes:0};
 // Demonstração: favoritos ficam só neste navegador (nada é salvo em conta).
 if(rota==='/preferencias/favoritos')return {favoritos:[],salvos:false};
 if(rota==='/publicacoes/contador')return {naoLidas:3};
 if(rota==='/avisos/contador')return {naoLidos:2};
 if(rota==='/avisos')return {naoLidos:2,itens:[{id:2,titulo:'Prazo vencido: Contestação',texto:'O prazo do processo DEMO-001 venceu ontem e continua em aberto.',link:'prazos.html',lido_em:null,criado_em:dataExemplo(0,'08:00:00')},{id:1,titulo:'Nova publicação — processo DEMO-002',texto:'Chegou uma publicação do DJEN em um processo sob sua responsabilidade.',link:'publicacoes.html',lido_em:null,criado_em:dataExemplo(-1,'14:30:00')}]};
 if(rota!=='/dashboard')throw Error('Esta demonstração não acessa serviços reais.');
 return {clientes:73,processos:128,prazos:6,prazosVencidos:1,tarefas:14,tarefasVencidas:2,audienciasMes:18,receitaMes:48250,
  recentes:[
   {id:1,numero:'DEMO-001',titulo:'Ação de cobrança',area:'Cível',cliente_nome:'Empresa Alfa',situacao:'ATIVO',proximo_prazo:dataExemplo(1),responsavel_nome:'Marina Almeida'},
   {id:2,numero:'DEMO-002',titulo:'Rescisão indireta',area:'Trabalhista',cliente_nome:'Cliente Demonstração',situacao:'ATIVO',proximo_prazo:dataExemplo(2,'18:00:00'),responsavel_nome:'Carlos Mendes'},
   {id:3,numero:'DEMO-003',titulo:'Revisão contratual',area:'Contratos',cliente_nome:'Empresa Beta',situacao:'SUSPENSO',proximo_prazo:null,responsavel_nome:'Juliana Costa'}
  ],
  agenda:[{id:1,titulo:'Audiência de conciliação',tipo:'AUDIENCIA',inicio:dataExemplo(1,'09:00:00')},{id:2,titulo:'Reunião com cliente',tipo:'REUNIAO',inicio:dataExemplo(2,'11:30:00')}],
  proximosPrazos:[{id:1,titulo:'Contestação',data_final:dataExemplo(1),processo_numero:'DEMO-001'},{id:2,titulo:'Manifestação',data_final:dataExemplo(3,'18:00:00'),processo_numero:'DEMO-002'}],
  status:[{situacao:'ATIVO',total:128},{situacao:'SUSPENSO',total:12},{situacao:'ENCERRADO',total:36}],
  workflow:[{id:1,titulo:'Análise inicial de documentação',situacao:'A_FAZER',responsavel_nome:'Marina Almeida',prioridade:'ALTA',data_entrega:dataExemplo(1,'12:00:00')},
   {id:2,titulo:'Elaboração de tese',situacao:'EM_ANDAMENTO',responsavel_nome:'Carlos Mendes',prioridade:'MEDIA',data_entrega:dataExemplo(2,'10:00:00')},
   {id:3,titulo:'Redação de contestação',situacao:'EM_ANDAMENTO',responsavel_nome:'Juliana Costa',prioridade:'ALTA',data_entrega:dataExemplo(3,'10:00:00')}],
  processosMensais:Array.from({length:12},(_,i)=>{const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-11+i);return {mes:d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'),total:[2,5,4,6,7,9,7,11,8,13,12,14][i]};})
 };
}
// Links conservam o desenho do produto, mas não abrem páginas com dados reais.
document.addEventListener('click',evento=>{
 const link=evento.target.closest('a');if(!link)return;
 evento.preventDefault();toast('Demonstração visual com dados fictícios.');
},true);
document.addEventListener('submit',evento=>{evento.preventDefault();evento.stopImmediatePropagation();toast('A busca não consulta dados reais nesta demonstração.');},true);
window.addEventListener('load',()=>{
 document.getElementById('chart-footnote').textContent='Processos cadastrados por mês nos últimos 12 meses · Dados fictícios';
});

