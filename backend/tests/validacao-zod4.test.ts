import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {z,ZodError} from '../src/config/validacao.js';
import {modules} from '../src/routes/crud/modelos.js';
import {entradaCalculo} from '../src/services/calculoPrazos.js';
import {data,dataOpt,optId,optTxt} from '../src/utils/common.js';

test('coleção de calendário acima do limite é recusada antes de acumular erros por elemento',()=>{
 const resultado=entradaCalculo.safeParse({inicio:'2026-11-02',quantidade:2,unidade:'UTEIS',diasSemExpediente:Array(15000).fill('data-inválida')});
 assert.equal(resultado.success,false);
 if(resultado.success)throw Error('O limite deve ser respeitado');
 assert.equal(resultado.error.issues.length,1);
 assert.equal(resultado.error.issues[0].code,'too_big');
 assert.deepEqual(resultado.error.issues[0].path,['diasSemExpediente']);
 const valido=entradaCalculo.parse({inicio:'2026-11-02',quantidade:'2',unidade:'UTEIS'});
 assert.equal(valido.quantidade,2);assert.deepEqual(valido.diasSemExpediente,[]);
 assert.equal(valido.excluirRecessoCpc,false);assert.equal(valido.prorrogarNaoExpediente,true);
});

test('campos opcionais, nulidade, coerção e valores padrão preservam contratos dos formulários',()=>{
 for(const valor of [undefined,null,'']){assert.equal(optId.parse(valor),null);assert.equal(optTxt().parse(valor),null);assert.equal(dataOpt.parse(valor),null);}
 assert.equal(optId.parse('123'),123);assert.equal(optTxt().parse('  anotação  '),'anotação');
 assert.equal(data.parse('2026-11-02T09:45'),'2026-11-02 09:45:00');
 const processo=modules.processos.schema.parse({numero:'Processo de teste',titulo:'Teste',cliente_id:'3',responsavel_id:'7',situacao:'ATIVO'}) as Record<string,unknown>;
 assert.equal(processo.sigilo,0);assert.equal(processo.cliente_id,3);assert.equal(processo.responsavel_id,7);
 const agenda=modules.agenda.schema.parse({titulo:'Reunião',tipo:'REUNIAO',inicio:'2026-11-02T09:45',fim:null}) as Record<string,unknown>;
 assert.equal(agenda.compartilhar_cliente,0);assert.equal(agenda.processo_id,null);assert.equal(agenda.fim,null);
 assert.equal(modules.agenda.schema.safeParse({...agenda,fim:'2026-11-02T09:00'}).success,false);
});

test('lançamentos preservam centavos e recusam frações menores, valores vazios e não finitos',()=>{
 const base={descricao:'Honorários',tipo:'RECEITA',vencimento:'2026-11-02',status:'PENDENTE'};
 for(const valor of ['0.01','0.29','4.10','19.99','9999999999.99']){
  const dado=modules.financeiro.schema.parse({...base,valor}) as Record<string,unknown>;
  assert.equal(dado.valor,Number(valor));assert.equal(dado.compartilhar_cliente,0);assert.equal(dado.cliente_id,null);
 }
 for(const valor of ['12.345','0','-1','','valor',null,Infinity,NaN,'10000000000'])assert.equal(modules.financeiro.schema.safeParse({...base,valor}).success,false,String(valor));
 const invalido=modules.financeiro.schema.safeParse({...base,valor:'12.345'});
 assert.equal(invalido.error!.issues[0].message,'Informe o valor com no máximo duas casas decimais');
});

test('validação continua estrita e explica erros padrão em português',()=>{
 const email=z.string().email().safeParse('email-inválido');assert.equal(email.success,false);
 assert.match(email.error!.issues[0].message,/e-mail inválido/);
 const extra=entradaCalculo.safeParse({inicio:'2026-11-02',quantidade:2,unidade:'UTEIS',campoNaoPrevisto:true});
 assert.equal(extra.success,false);assert.match(extra.error!.issues[0].message,/Chave inválida/);
 assert.equal(extra.error!.issues[0].code,'unrecognized_keys');
 const cpf=modules.clientes.schema.safeParse({tipo:'PF',nome:'Pessoa',documento:'11111111111'});
 assert.equal(cpf.success,false);assert.ok(cpf.error!.issues.some((i:any)=>i.message==='CPF inválido'));
});

test('e-mails aceitos no cadastro anterior preservam apóstrofo, subdomínios e identificadores de caixa',()=>{
 const email=z.string().trim().toLowerCase().email().max(191);
 for(const valor of ["d'angelo@exemplo.adv.br",'nome.sobrenome+juridico@sub.exemplo.com.br','a_b-c@exemplo.com','cliente@xn--exmplo-0ta.com','  MARIA@EXEMPLO.COM.BR  '])assert.equal(email.parse(valor),valor.trim().toLowerCase());
 for(const valor of ['a..b@exemplo.com','.nome@exemplo.com','nome.@exemplo.com',"nome'@exemplo.com",'nome@localhost','nome@-exemplo.com'])assert.equal(email.safeParse(valor).success,false,valor);
});

test('HTTP recusa calendário excessivo com resposta limitada e preserva aceite de termos em português',async()=>{
 process.env.JWT_SECRET='zod4-http-test-secret-'.repeat(3);
 const {pool}=await import('../src/config/database.js');
 const {sign}=await import('../src/middleware/security.js');
 const {default:auth}=await import('../src/routes/auth.js');
 const {default:calculo}=await import('../src/routes/calculoPrazos.js');
 const mockBanco=mock.method(pool,'execute',(async(sql:string)=>{
  if(sql.startsWith('SELECT id,escritorio_id,nome,email,papel,sessao_versao'))return [[{id:1,escritorio_id:10,nome:'Advogada',email:'teste@example.invalid',papel:'ADVOGADO',sessao_versao:0,email_verificado_em:'2026-11-01'}],[]];
  if(sql.startsWith('SELECT status,data_fim FROM assinaturas'))return [[{status:'ATIVA',data_fim:null}],[]];
  throw Error('A validação não deve consultar outras entidades: '+sql);
 }) as any);
 const app=express();app.use(express.json({limit:'200kb'}));app.use('/api/v1/auth',auth);app.use('/api/v1/calculo',calculo);
 app.use((erro:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{
  if(erro instanceof ZodError)return void res.status(400).json({erro:'Dados inválidos',detalhes:erro.issues.map(i=>`${i.path.join('.')}: ${i.message}`)});
  res.status(500).json({erro:erro.message});
 });
 const servidor=app.listen(0,'127.0.0.1');await once(servidor,'listening');
 const endereco=servidor.address();if(!endereco||typeof endereco==='string')throw Error('Porta de teste inválida');
 const cookie=`lex_sessao=${sign({id:1,escritorioId:10,nome:'Advogada',email:'teste@example.invalid',papel:'ADVOGADO'},0)}`;
 const chamar=(rota:string,body:unknown)=>fetch(`http://127.0.0.1:${endereco.port}/api/v1`+rota,{method:'POST',headers:{'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body)});
 try{
  const excessivo=await chamar('/calculo/simular',{inicio:'2026-11-02',quantidade:2,unidade:'UTEIS',diasSemExpediente:Array(15000).fill('')});
  assert.equal(excessivo.status,400);const erro=await excessivo.json();assert.equal(erro.detalhes.length,1);assert.match(erro.detalhes[0],/^diasSemExpediente:/);
  const normal=await chamar('/calculo/simular',{inicio:'2026-11-02',quantidade:'2',unidade:'UTEIS'});
  assert.equal(normal.status,200);assert.equal((await normal.json()).previsao,'2026-11-04');
  const cadastro=await chamar('/auth/cadastro',{nome:'Pessoa de teste',nomeEscritorio:'Escritório de teste',email:'teste@example.invalid',senha:'senha-sintetica-forte',aceiteTermos:false});
  assert.equal(cadastro.status,400);assert.ok((await cadastro.json()).detalhes.some((d:string)=>d==='aceiteTermos: É necessário aceitar os Termos de Uso e a Política de Privacidade'));
 }finally{await new Promise<void>((resolve,reject)=>servidor.close(erro=>erro?reject(erro):resolve()));mockBanco.mock.restore();}
});
