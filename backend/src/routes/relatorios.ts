import {Router} from 'express';
import {z} from '../config/validacao.js';
import {rows} from '../config/database.js';
import {autenticar,permitir,sessao} from '../middleware/security.js';
import {asyncRoute,office,dataDia} from '../utils/common.js';


// Relatórios gerenciais. As somas são feitas aqui (não no SQL) para o cálculo ser o mesmo em qualquer banco
// e fácil de conferir: as consultas só trazem as linhas do período, limitadas ao escritório.
const router=Router();
router.use(autenticar);
const centavos=(v:unknown)=>Math.round(Number(v||0)*100);
const reais=(c:number)=>c/100;

// Fluxo de caixa do ano: previsto (pelo vencimento, tudo) e realizado (pagos, pela data do pagamento),
// mês a mês, com saldo acumulado; e o realizado por categoria e por centro de custo.
router.get('/fluxo',permitir('ADMIN','FINANCEIRO'),asyncRoute(async(req,res)=>{
 const ano=z.coerce.number().int().min(2000).max(2100).optional().parse(req.query.ano)??new Date().getFullYear();
 const de=`${ano}-01-01`,ate=`${ano}-12-31`;
 const linhas=await rows('SELECT tipo,status,valor,vencimento,pago_em,categoria,centro_custo FROM lancamentos WHERE escritorio_id=? AND ((vencimento>=? AND vencimento<=?) OR (pago_em>=? AND pago_em<=?)) LIMIT 50000',[office(req),de,ate,de,ate]);
 const meses=Array.from({length:12},(_,i)=>({mes:i+1,previstoReceita:0,previstoDespesa:0,receita:0,despesa:0}));
 const porCategoria=new Map<string,{receita:number,despesa:number}>(),porCentro=new Map<string,{receita:number,despesa:number}>();
 const somar=(mapa:Map<string,{receita:number,despesa:number}>,chave:string,tipo:string,v:number)=>{const x=mapa.get(chave)||{receita:0,despesa:0};if(tipo==='RECEITA')x.receita+=v;else x.despesa+=v;mapa.set(chave,x);};
 for(const l of linhas){
  const v=centavos(l.valor),venc=String(l.vencimento).slice(0,10);
  if(venc>=de&&venc<=ate){const m=meses[Number(venc.slice(5,7))-1];if(l.tipo==='RECEITA')m.previstoReceita+=v;else m.previstoDespesa+=v;}
  if(l.status==='PAGO'){
   const dia=String(l.pago_em||l.vencimento).slice(0,10);
   if(dia>=de&&dia<=ate){
    const m=meses[Number(dia.slice(5,7))-1];if(l.tipo==='RECEITA')m.receita+=v;else m.despesa+=v;
    somar(porCategoria,l.categoria||'Sem categoria',l.tipo,v);somar(porCentro,l.centro_custo||'Sem centro de custo',l.tipo,v);
   }
  }
 }
 let acumulado=0;
 const resultado=meses.map(m=>{acumulado+=m.receita-m.despesa;return {mes:m.mes,previstoReceita:reais(m.previstoReceita),previstoDespesa:reais(m.previstoDespesa),receita:reais(m.receita),despesa:reais(m.despesa),saldo:reais(m.receita-m.despesa),acumulado:reais(acumulado)};});
 const lista=(mapa:Map<string,{receita:number,despesa:number}>)=>[...mapa].map(([nome,x])=>({nome,receita:reais(x.receita),despesa:reais(x.despesa),resultado:reais(x.receita-x.despesa)})).sort((a,b)=>(b.receita+b.despesa)-(a.receita+a.despesa));
 const total=resultado.reduce((t,m)=>({receita:t.receita+m.receita,despesa:t.despesa+m.despesa}),{receita:0,despesa:0});
 res.json({ano,meses:resultado,categorias:lista(porCategoria),centros:lista(porCentro),total:{receita:Math.round(total.receita*100)/100,despesa:Math.round(total.despesa*100)/100,resultado:Math.round((total.receita-total.despesa)*100)/100},
  nota:'Realizado usa a data do pagamento (lançamentos antigos sem ela usam o vencimento). Previsto inclui tudo que vence no mês, pago ou não.'});
}));

// Horas e rentabilidade por cliente no período: horas lançadas, horas faturáveis, valor das horas
// (minutos × valor/hora) e quanto o cliente efetivamente pagou — o "valor recebido por hora trabalhada".
router.get('/horas',permitir('ADMIN','ADVOGADO','FINANCEIRO'),asyncRoute(async(req,res)=>{
 const hoje=new Date().toLocaleDateString('sv-SE');
 const de=dataDia.optional().parse(req.query.de||undefined)??`${hoje.slice(0,7)}-01`;
 const ate=dataDia.optional().parse(req.query.ate||undefined)??hoje;
 if(ate<de)return res.status(400).json({erro:'A data final é anterior à inicial'});
 const me=sessao(req);
 // Mesmo cuidado da lista de horas: processo sigiloso de outra pessoa não entra para quem não é administrador.
 const sigilo=me.papel==='ADMIN'?'':' AND (a.processo_id IS NULL OR EXISTS (SELECT 1 FROM processos s WHERE s.escritorio_id=a.escritorio_id AND s.id=a.processo_id AND (s.sigilo=0 OR s.responsavel_id=?)))';
 const [horas,receitas]=await Promise.all([
  rows(`SELECT a.cliente_id,a.usuario_id,a.minutos,a.faturavel,a.valor_hora,c.nome cliente_nome,u.nome usuario_nome FROM apontamentos a LEFT JOIN clientes c ON c.id=a.cliente_id AND c.escritorio_id=a.escritorio_id LEFT JOIN usuarios u ON u.id=a.usuario_id AND u.escritorio_id=a.escritorio_id WHERE a.escritorio_id=? AND a.data>=? AND a.data<=?${sigilo} LIMIT 50000`,[office(req),de,ate,...(me.papel==='ADMIN'?[]:[me.id])]),
  rows("SELECT cliente_id,valor,pago_em,vencimento FROM lancamentos WHERE escritorio_id=? AND tipo='RECEITA' AND status='PAGO' AND cliente_id IS NOT NULL AND COALESCE(pago_em,vencimento)>=? AND COALESCE(pago_em,vencimento)<=? LIMIT 50000",[office(req),de,ate])
 ]);
 type Linha={nome:string,minutos:number,faturaveis:number,valorHoras:number,recebido:number};
 const clientes=new Map<string,Linha>(),pessoas=new Map<string,Linha>();
 const pegar=(mapa:Map<string,Linha>,chave:string,nome:string)=>{let x=mapa.get(chave);if(!x){x={nome,minutos:0,faturaveis:0,valorHoras:0,recebido:0};mapa.set(chave,x);}return x;};
 for(const h of horas){
  const min=Number(h.minutos),valor=h.faturavel&&h.valor_hora?Math.round(min*centavos(h.valor_hora)/60):0;
  for(const x of [pegar(clientes,String(h.cliente_id??'0'),h.cliente_nome||'Sem cliente (interno)'),pegar(pessoas,String(h.usuario_id),h.usuario_nome||'—')]){
   x.minutos+=min;if(h.faturavel)x.faturaveis+=min;x.valorHoras+=valor;
  }
 }
 for(const r of receitas){const x=clientes.get(String(r.cliente_id));if(x)x.recebido+=centavos(r.valor);}
 const saida=(mapa:Map<string,Linha>)=>[...mapa.values()].map(x=>({nome:x.nome,horas:Math.round(x.minutos/6)/10,horasFaturaveis:Math.round(x.faturaveis/6)/10,valorHoras:reais(x.valorHoras),recebido:reais(x.recebido),
  recebidoPorHora:x.minutos?Math.round(x.recebido/(x.minutos/60))/100:null})).sort((a,b)=>b.horas-a.horas);
 res.json({de,ate,clientes:saida(clientes),pessoas:saida(pessoas),nota:'Recebido = receitas pagas do cliente no período. Recebido por hora = recebido ÷ horas lançadas para o cliente.'});
}));
export default router;
