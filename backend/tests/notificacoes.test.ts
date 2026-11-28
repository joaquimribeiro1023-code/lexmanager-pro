import test from 'node:test';
import assert from 'node:assert/strict';
import {montarResumo,diasEntre,dataLocal,executarResumoDiario} from '../src/services/notificacoes.js';
import {pool} from '../src/config/database.js';
import {DatabaseSync} from 'node:sqlite';

const BASE='https://app.exemplo.com.br';
const vazio={prazos:[],agenda:[],tarefas:[]};

test('resumo respeita a autorização de agenda por papel, sigilo e escritório',async()=>{
  const db=new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE processos(id INTEGER,escritorio_id INTEGER,sigilo INTEGER,responsavel_id INTEGER,numero TEXT);
    CREATE TABLE agenda(id INTEGER,escritorio_id INTEGER,processo_id INTEGER,titulo TEXT,tipo TEXT,inicio TEXT,local TEXT);
    INSERT INTO processos VALUES(11,1,0,2,'PROPRIO'),(12,1,0,3,'ALHEIO'),(13,1,1,3,'SIGILOSO'),(14,1,1,2,'PROPRIO-SIGILOSO'),(21,2,0,2,'OUTRO-ESCRITORIO');
    INSERT INTO agenda VALUES
      (1,1,11,'Compromisso próprio','REUNIAO','2026-11-09 09:00:00',NULL),
      (2,1,12,'Compromisso alheio','REUNIAO','2026-11-09 10:00:00',NULL),
      (3,1,13,'Compromisso sigiloso alheio','REUNIAO','2026-11-09 11:00:00',NULL),
      (4,1,14,'Compromisso sigiloso próprio','REUNIAO','2026-11-09 12:00:00',NULL),
      (5,1,NULL,'Compromisso sem processo','REUNIAO','2026-11-09 13:00:00',NULL),
      (6,2,21,'Compromisso de outro escritório','REUNIAO','2026-11-09 14:00:00',NULL);`);
  const original=pool.execute;
  let papel='ESTAGIARIO';
  pool.execute=(async(sql:string,params:unknown[]=[])=>{
    if(sql.startsWith('SELECT u.id'))return [[{id:2,escritorio_id:1,nome:'Destinatário de teste',email:'destinatario@example.invalid',papel}],[]];
    if(sql.startsWith('INSERT IGNORE'))return [{affectedRows:1,insertId:5},[]];
    // A consulta real é executada, em vez de o mock reproduzir a autorização.
    if(sql.startsWith('SELECT a.titulo'))return [db.prepare(sql).all(...params as any[]),[]];
    return [[],[]];
  }) as unknown as typeof pool.execute;
  try{
    for(papel of ['ESTAGIARIO','ADVOGADO','ADMIN']){
      const mensagens:string[]=[];
      const resultado=await executarResumoDiario({agora:new Date(2026,10,9,8),baseUrl:BASE,enviar:async(_email,_assunto,texto)=>{mensagens.push(texto);}});
      assert.equal(resultado.enviados,1);assert.equal(mensagens.length,1);
      const texto=mensagens[0];
      assert.match(texto,/Compromisso próprio/);assert.match(texto,/Compromisso sigiloso próprio/);
      assert.doesNotMatch(texto,/Compromisso de outro escritório|OUTRO-ESCRITORIO/);
      if(papel==='ESTAGIARIO')assert.doesNotMatch(texto,/Compromisso alheio|Compromisso sigiloso alheio|Compromisso sem processo/);
      else{assert.match(texto,/Compromisso alheio/);assert.match(texto,/Compromisso sem processo/);}
      if(papel==='ADMIN')assert.match(texto,/Compromisso sigiloso alheio/);
      else assert.doesNotMatch(texto,/Compromisso sigiloso alheio/);
    }
  }finally{pool.execute=original;db.close();}
});

test('falha de registro após entrega não libera reserva para duplicar o e-mail',async()=>{
  const original=pool.execute;
  const consultas:string[]=[];
  let enviados=0;
  pool.execute=(async(sql:string)=>{
    consultas.push(sql);
    if(sql.startsWith('SELECT u.id'))return [[{id:1,escritorio_id:1,nome:'Teste',email:'teste@teste.invalid',papel:'ADMIN'}],[]];
    if(sql.startsWith('INSERT IGNORE'))return [{affectedRows:1,insertId:5},[]];
    if(sql.startsWith('SELECT r.titulo'))return [[{titulo:'Prazo de teste',data_final:'2026-10-29 17:00:00',numero:'teste'}],[]];
    if(sql.startsWith('UPDATE notificacoes'))throw Error('Falha simulada ao registrar resultado');
    return [[],[]];
  }) as unknown as typeof pool.execute;
  try{
    const resultado=await executarResumoDiario({agora:new Date(2026,9,29,9),enviar:async()=>{enviados++;}});
    assert.equal(enviados,1);assert.equal(resultado.falhas,1);
    assert.ok(!consultas.some(sql=>sql.startsWith('DELETE FROM notificacoes_enviadas')));
  }finally{pool.execute=original;}
});

test('diasEntre conta dias de calendário sem depender de fuso',()=>{
  assert.equal(diasEntre('2026-10-29','2026-10-29 18:00:00'),0);
  assert.equal(diasEntre('2026-10-29','2026-11-01'),3);
  assert.equal(diasEntre('2026-10-29','2026-10-27 09:00:00'),-2);
  assert.equal(diasEntre('2026-02-27','2026-03-01'),2);
});

test('dataLocal formata AAAA-MM-DD no fuso do servidor',()=>{
  assert.equal(dataLocal(new Date(2026,0,5,23,59)),'2026-01-05');
});

test('sem itens não há e-mail',()=>{
  assert.equal(montarResumo('Paulo',vazio,'2026-10-29',BASE),null);
});

test('resumo lista prazos vencidos, de hoje e futuros com urgência no assunto',()=>{
  const r=montarResumo('Paulo Ribeiro',{
    prazos:[
      {titulo:'Embargos de declaração',data_final:'2026-10-27 18:00:00',numero:'0004321-98.2023.8.16.0014'},
      {titulo:'Contestação',data_final:'2026-10-29 18:00:00',numero:'0001234-56.2024.8.16.0001'},
      {titulo:'Recurso',data_final:'2026-11-01 17:00:00',numero:'0001234-56.2024.8.16.0001'}
    ],
    agenda:[{titulo:'Audiência de conciliação',tipo:'AUDIENCIA',inicio:'2026-10-30 09:30:00',local:'Fórum, sala 3',numero:'0001234-56.2024.8.16.0001'}],
    tarefas:[{titulo:'Ligar para o perito',data_entrega:'2026-10-29 17:00:00'}]
  },'2026-10-29',BASE)!;
  assert.match(r.assunto,/ATENÇÃO/);
  assert.match(r.assunto,/3 prazos · 1 compromisso · 1 tarefa \(29\/10\)/);
  assert.equal(r.total,5);
  assert.match(r.texto,/Olá, Paulo\./);
  assert.match(r.texto,/quinta-feira, 29\/10\/2026/);
  assert.match(r.texto,/VENCIDO há 2 dias — Embargos de declaração/);
  assert.match(r.texto,/VENCE HOJE — Contestação/);
  assert.match(r.texto,/vence em 3 dias — Recurso/);
  assert.match(r.texto,/Amanhã 09:30 — Audiência: Audiência de conciliação .*Local: Fórum, sala 3/);
  assert.match(r.texto,/entrega hoje — Ligar para o perito/);
  assert.match(r.texto,/https:\/\/app\.exemplo\.com\.br\/prazos\.html/);
  assert.match(r.texto,/Meu perfil: https:\/\/app\.exemplo\.com\.br\/perfil\.html/);
});

test('sem prazo urgente o assunto não leva ATENÇÃO e o link aponta para a agenda',()=>{
  const r=montarResumo('Ana',{prazos:[],agenda:[{titulo:'Reunião',tipo:'REUNIAO',inicio:'2026-10-30 14:00:00',local:null,numero:null}],tarefas:[]},'2026-10-29',BASE)!;
  assert.doesNotMatch(r.assunto,/ATENÇÃO/);
  assert.match(r.assunto,/1 compromisso/);
  assert.match(r.texto,/agenda\.html/);
});

test('o e-mail não traz cliente nem descrição e neutraliza quebras de linha em títulos',()=>{
  const r=montarResumo('Ana',{prazos:[{titulo:'Título\nFalsa linha\r\n • VENCE HOJE — outro',data_final:'2026-10-29 10:00:00',numero:'123'}],agenda:[],tarefas:[]},'2026-10-29',BASE)!;
  const linhasDePrazo=r.texto.split('\n').filter(l=>l.startsWith(' • '));
  assert.equal(linhasDePrazo.length,1);
  assert.doesNotMatch(r.texto,/cliente_nome|descri/i);
});
