import test from 'node:test';
import assert from 'node:assert/strict';
import {CATALOGO,SCHEMAS,TIPOS,dentroDoHorario,diaUtil,horarioCliente,lerConfig,proximoDiaUtil,resumoResultado,somarDias,validarConfig} from '../src/services/automacoes.js';

test('Automações: configuração vazia recebe os valores padrão de cada regra',()=>{
 assert.deepEqual(validarConfig('PUBLICACAO_AVISAR_RESPONSAVEL',{}),{avisar_admin_sem_processo:false});
 assert.deepEqual(validarConfig('PROCESSO_PARADO_TAREFA',{}),{dias:60,prazo_dias:5,responsavel_id:null});
 assert.deepEqual(validarConfig('PARCELA_ATRASADA_LEMBRETE',undefined),{dias_atraso:3});
 const c=validarConfig('CLIENTE_NOVO_TAREFAS',{});
 assert.equal(c.tarefas.length,3);assert.equal(c.prazo_dias,7);assert.equal(c.responsavel_id,null);
});

test('Automações: números fora do intervalo, campos desconhecidos e listas inválidas são recusados',()=>{
 assert.throws(()=>validarConfig('PROCESSO_PARADO_TAREFA',{dias:5}),/mínimo 15/);
 assert.throws(()=>validarConfig('PROCESSO_PARADO_TAREFA',{dias:400}),/máximo 365/);
 assert.throws(()=>validarConfig('PROCESSO_PARADO_TAREFA',{dias:30.5}),/inteiro/);
 assert.throws(()=>validarConfig('PARCELA_ATRASADA_LEMBRETE',{dias_atraso:3,enviar_para:'x@y.z'}));
 assert.throws(()=>validarConfig('CLIENTE_NOVO_TAREFAS',{tarefas:[]}),/pelo menos uma/);
 assert.throws(()=>validarConfig('CLIENTE_NOVO_TAREFAS',{tarefas:Array.from({length:11},(_,i)=>'Tarefa '+i)}),/No máximo 10/);
 assert.throws(()=>validarConfig('CLIENTE_NOVO_TAREFAS',{tarefas:['ok','x'.repeat(121)]}));
 assert.throws(()=>validarConfig('PUBLICACAO_AVISAR_RESPONSAVEL',{avisar_admin_sem_processo:'sim'}));
 // Valores da tela chegam como texto em alguns navegadores: números são convertidos; responsável vazio vira null.
 assert.deepEqual(validarConfig('PROCESSO_PARADO_TAREFA',{dias:'90',prazo_dias:'3',responsavel_id:''}),{dias:90,prazo_dias:3,responsavel_id:null});
 assert.deepEqual(validarConfig('CLIENTE_NOVO_TAREFAS',{tarefas:['  Procuração  '],prazo_dias:2,responsavel_id:7}).tarefas,['Procuração']);
});

test('Automações: configuração ilegível no banco volta ao padrão em vez de travar a regra',()=>{
 assert.deepEqual(lerConfig('PARCELA_ATRASADA_LEMBRETE','{quebrado'),{dias_atraso:3});
 assert.deepEqual(lerConfig('PARCELA_ATRASADA_LEMBRETE','{"dias_atraso":999}'),{dias_atraso:3});
 assert.deepEqual(lerConfig('PARCELA_ATRASADA_LEMBRETE',null),{dias_atraso:3});
 assert.deepEqual(lerConfig('PARCELA_ATRASADA_LEMBRETE','{"dias_atraso":10}'),{dias_atraso:10});
});

test('Automações: o catálogo da tela cobre todas as regras e só usa campos que o servidor aceita',()=>{
 assert.deepEqual(CATALOGO.map(c=>c.tipo).sort(),[...TIPOS].sort());
 for(const c of CATALOGO){
  const chaves=Object.keys(validarConfig(c.tipo,{})).sort();
  assert.deepEqual(c.campos.map(x=>x.chave).sort(),chaves,c.tipo);
  assert.ok(SCHEMAS[c.tipo]);
 }
});

test('Automações: resumo da rodada em uma frase',()=>{
 assert.equal(resumoResultado('PROCESSO_PARADO_TAREFA',{feitas:2,falhas:0}),'2 tarefa(s) criada(s)');
 assert.equal(resumoResultado('PARCELA_ATRASADA_LEMBRETE',{feitas:1,falhas:1}),'1 lembrete(s) enviado(s); 1 falha(s)');
 assert.equal(resumoResultado('CLIENTE_NOVO_TAREFAS',{feitas:0,falhas:0}),'Nada a fazer');
 assert.equal(resumoResultado('PUBLICACAO_AVISAR_RESPONSAVEL',{feitas:0,falhas:0,aviso:'E-mail não configurado no servidor'}),'E-mail não configurado no servidor');
});

test('Automações: catálogo agrupado, com as 18 regras e títulos únicos',()=>{
 assert.equal(CATALOGO.length,18);
 assert.equal(new Set(CATALOGO.map(c=>c.titulo)).size,18);
 assert.deepEqual([...new Set(CATALOGO.map(c=>c.grupo))],['Prazos e processos','Publicações do DJEN','Financeiro','Clientes, comercial e portal']);
 // Só as regras que escrevem a clientes respeitam o horário comercial.
 assert.deepEqual(CATALOGO.filter(c=>c.cliente).map(c=>c.tipo).sort(),['DOCUMENTO_CLIENTE_AVISO','PARCELA_ATRASADA_LEMBRETE','PARCELA_VENCENDO_LEMBRETE']);
});

test('Automações: horário comercial e dias úteis para e-mails a clientes',()=>{
 assert.deepEqual(horarioCliente(undefined),{ini:8,fim:18});
 assert.deepEqual(horarioCliente('9-17'),{ini:9,fim:17});
 for(const ruim of ['18-8','abc','0-25','8'])assert.deepEqual(horarioCliente(ruim),{ini:8,fim:18},ruim);
 const nada=new Set<string>();
 // 21/12/2026 é segunda; 26 e 27 são sábado e domingo.
 assert.equal(diaUtil('2026-12-21',nada),true);assert.equal(diaUtil('2026-12-26',nada),false);assert.equal(diaUtil('2026-12-27',nada),false);
 assert.equal(diaUtil('2026-12-25',new Set(['2026-12-25'])),false,'dia sem expediente do escritório');
 assert.equal(dentroDoHorario(new Date(2026,11,21,10,0),nada),true);
 assert.equal(dentroDoHorario(new Date(2026,11,21,7,59),nada),false);
 assert.equal(dentroDoHorario(new Date(2026,11,21,18,0),nada),false,'18h já é fora');
 assert.equal(dentroDoHorario(new Date(2026,11,26,10,0),nada),false,'sábado');
 assert.equal(proximoDiaUtil('2026-12-21',nada),'2026-12-22');
 assert.equal(proximoDiaUtil('2026-12-25',nada),'2026-12-28','sexta → segunda');
 assert.equal(proximoDiaUtil('2026-12-24',new Set(['2026-12-25'])),'2026-12-28','pula o feriado e o fim de semana');
 assert.equal(somarDias('2026-12-31',1),'2027-01-01');assert.equal(somarDias('2026-03-01',-1),'2026-02-28');
});
