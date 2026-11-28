import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import bcrypt from 'bcryptjs';
import {once} from 'node:events';

process.env.JWT_SECRET='convite-test-secret-'.repeat(3);
process.env.NODE_ENV='test';
process.env.APP_PUBLIC_URL='http://localhost:3001';
for(const chave of ['SMTP_HOST','SMTP_USER','SMTP_PASSWORD','RESEND_API_KEY'])delete process.env[chave];
const {pool}=await import('../src/config/database.js');
const {sign}=await import('../src/middleware/security.js');
const {hashToken}=await import('../src/services/email.js');
const {default:auth}=await import('../src/routes/auth.js');
const {default:usuarios}=await import('../src/routes/usuarios.js');
const {default:aprovacoes}=await import('../src/routes/aprovacoes.js');
const {default:portal}=await import('../src/routes/portal.js');
const novaSenha='uma-senha-bem-longa-123';

interface Usuario{[campo:string]:any;id:number}
async function ambiente(executar:(ctx:any)=>Promise<void>,opcoes:{limite?:number;limiteAtivo?:boolean;semPlano?:boolean}={}){
 const limiteAnterior=process.env.LIMITE_FUNCIONARIOS_ATIVO;
 process.env.LIMITE_FUNCIONARIOS_ATIVO=opcoes.limiteAtivo===false?'false':'true';
 const admin:Usuario={id:1,escritorio_id:10,nome:'Admin',email:'admin@example.invalid',papel:'ADMIN',senha_hash:'x',ativo:1,email_verificado_em:'2026-10-29',sessao_versao:0};
 const contas=new Map<number,Usuario>([[1,admin]]);
 const recuperacoes:{usuario_id:number;token_hash:string;usado:boolean;sql:string}[]=[];
 const solicitacoes:number[]=[];
 const links:{token_hash:string;tipo:string;reutilizavel?:boolean}[]=[];
 const auditoria:unknown[][]=[];
 let proximoId=2;
 const pendente=(u:Usuario)=>Boolean(u.ativo&&u.papel!=='CLIENTE'&&!u.email_verificado_em&&!solicitacoes.includes(u.id));
 const executarSql=async(sql:string,params:any[]=[])=>{
  if(sql.includes('max_usuarios'))return [opcoes.semPlano?[]:[{max_usuarios:opcoes.limite??5}],[]];
  if(sql.startsWith('SELECT status,data_fim FROM assinaturas'))return [[{status:'ATIVA',data_fim:null}],[]];
  if(sql.startsWith('SELECT id,escritorio_id,nome,email,papel,sessao_versao'))return [[{...contas.get(Number(params[0]))}],[]];
  if(sql.startsWith('SELECT id FROM escritorios'))return [[{id:10}],[]];
  if(sql.startsWith('SELECT nome FROM escritorios'))return [[{nome:'Escritório de Teste'}],[]];
  if(sql.startsWith('SELECT COUNT(*) total FROM usuarios'))return [[{total:[...contas.values()].filter(u=>u.ativo&&u.papel!=='CLIENTE').length}],[]];
  if(sql.startsWith('SELECT ativo,papel,cliente_id FROM usuarios')){const u=contas.get(Number(params[0]));return [u&&u.escritorio_id===params[1]?[{ativo:u.ativo,papel:u.papel,cliente_id:u.cliente_id}]:[],[]];}
  if(sql.startsWith('SELECT id FROM solicitacoes_acesso'))return [solicitacoes.includes(Number(params[1]))?[{id:Number(params[1])}]:[],[]];
  if(sql.startsWith('SELECT s.id,s.tipo,s.status,')){const u=contas.get(Number(params[0]));return [u&&u.escritorio_id===params[1]&&solicitacoes.includes(u.id)?[{id:u.id,tipo:'FUNCIONARIO',status:'PENDENTE',usuario_id:u.id,email:u.email,nome:u.nome,ativo:u.ativo}]:[],[]];}
  if(sql.startsWith('UPDATE usuarios SET papel=?,cliente_id=?,ativo=')){const u=contas.get(Number(params[3]))!;u.papel=params[0];u.cliente_id=params[1];u.ativo=params[2];u.sessao_versao++;return [{affectedRows:1},[]];}
  if(sql.startsWith('UPDATE usuarios SET ativo=1,papel=')){const u=contas.get(Number(params[2]))!;u.ativo=1;u.papel=params[0];u.cliente_id=params[1];u.sessao_versao++;return [{affectedRows:1},[]];}
  if(sql.startsWith('INSERT INTO verificacoes_email')||sql.startsWith('UPDATE solicitacoes_acesso SET status='))return [{affectedRows:1},[]];
  if(sql.startsWith('SELECT id FROM usuarios WHERE email='))return [[...contas.values()].filter(u=>u.email===params[0]).map(u=>({id:u.id})),[]];
  if(sql.startsWith('INSERT INTO usuarios')){
   const eInvite=sql.includes('senha_hash,papel) VALUES(?,?,?,?,?)');
   const u:Usuario=eInvite
    ?{id:proximoId++,escritorio_id:params[0],nome:params[1],email:params[2],senha_hash:params[3],papel:params[4],ativo:1,email_verificado_em:null,sessao_versao:0}
    :{id:proximoId++,escritorio_id:params[0],nome:params[1],email:params[2],senha_hash:params[3],papel:'SECRETARIA',ativo:0,email_verificado_em:null,sessao_versao:0};
   contas.set(u.id,u);return [{insertId:u.id,affectedRows:1},[]];
  }
  if(sql.startsWith('UPDATE recuperacoes_senha SET usado_em=NOW() WHERE usuario_id=?')){for(const r of recuperacoes)if(r.usuario_id===Number(params[0]))r.usado=true;return [{affectedRows:1},[]];}
  if(sql.startsWith('INSERT INTO recuperacoes_senha')){recuperacoes.push({usuario_id:Number(params[0]),token_hash:params[1],usado:false,sql});return [{affectedRows:1},[]];}
  if(sql.startsWith('INSERT INTO auditoria')){auditoria.push(params);return [{affectedRows:1},[]];}
  if(sql.startsWith('SELECT id,nome,email FROM usuarios WHERE id=?')){const u=contas.get(Number(params[0]));return [u&&u.escritorio_id===params[1]&&pendente(u)?[{id:u.id,nome:u.nome,email:u.email}]:[],[]];}
  if(sql.startsWith('SELECT id,usuario_id FROM recuperacoes_senha')){const r=recuperacoes.find(x=>x.token_hash===params[0]&&!x.usado);return [r?[{id:1,usuario_id:r.usuario_id}]:[],[]];}
  if(sql.startsWith('SELECT escritorio_id,email_verificado_em FROM usuarios')){const u=contas.get(Number(params[0]));return [u&&u.ativo?[{escritorio_id:u.escritorio_id,email_verificado_em:u.email_verificado_em}]:[],[]];}
  if(sql.startsWith('UPDATE usuarios SET senha_hash=?,email_verificado_em=COALESCE')){const u=contas.get(Number(params[1]))!;u.senha_hash=params[0];u.email_verificado_em??='2026-10-29';u.sessao_versao++;return [{affectedRows:1},[]];}
  if(sql.startsWith('INSERT INTO convites_cadastro')){links.push(sql.includes('reutilizavel')?{token_hash:params[2],tipo:'CLIENTE',reutilizavel:true}:{token_hash:params[3],tipo:params[2]});return [{affectedRows:1},[]];}
  if(sql.startsWith('INSERT INTO solicitacoes_acesso')){solicitacoes.push(Number(params[1]));return [{affectedRows:1},[]];}
  if(sql.startsWith('UPDATE convites_cadastro'))return [{affectedRows:1},[]];
  if(sql.startsWith('SELECT id,escritorio_id,tipo FROM convites_cadastro')){const l=links.find(x=>x.token_hash===params[0]);return [l?[{id:1,escritorio_id:10,tipo:l.tipo}]:[],[]];}
  // Convite direto do portal do cliente (cliente 20 existe e ainda não tem conta).
  if(sql.startsWith('SELECT c.id,c.nome,e.nome escritorio_nome'))return [Number(params[0])===20?[{id:20,nome:'Cliente de Teste',escritorio_nome:'Escritório de Teste'}]:[],[]];
  if(sql.startsWith('SELECT id FROM usuarios WHERE escritorio_id=? AND cliente_id=?'))return [[],[]];
  if(sql.startsWith('UPDATE convites_clientes'))return [{affectedRows:1},[]];
  if(sql.startsWith('INSERT INTO convites_clientes'))return [{insertId:5,affectedRows:1},[]];
  throw new Error('SQL não previsto no teste: '+sql);
 };
 const poolExecute=mock.method(pool,'execute',executarSql as any);
 const poolConnection=mock.method(pool,'getConnection',(async()=>({beginTransaction:async()=>{},execute:executarSql,commit:async()=>{},rollback:async()=>{},release:()=>{}})) as any);
 const app=express();app.use(express.json());app.use('/auth',auth);app.use('/usuarios',usuarios);app.use('/aprovacoes',aprovacoes);app.use('/portal',portal);
 app.use((erro:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>res.status(erro.name==='ZodError'?400:500).json({erro:erro.message}));
 const servidor=app.listen(0,'127.0.0.1');await once(servidor,'listening');
 const endereco=servidor.address();if(!endereco||typeof endereco==='string')throw new Error('Porta de teste inválida');
 const cookie=()=>`lex_sessao=${sign({id:1,escritorioId:10,nome:admin.nome,email:admin.email,papel:'ADMIN'},admin.sessao_versao)}`;
 const post=(rota:string,body:unknown,comSessao=true,method='POST')=>fetch(`http://127.0.0.1:${endereco.port}`+rota,{method,headers:{'Content-Type':'application/json',...(comSessao?{Cookie:cookie()}:{})},body:JSON.stringify(body)});
 const patch=(rota:string,body:unknown)=>post(rota,body,true,'PATCH');
 try{await executar({contas,recuperacoes,solicitacoes,links,auditoria,post,patch});}
 finally{await new Promise<void>((resolve,reject)=>servidor.close(err=>err?reject(err):resolve()));poolExecute.mock.restore();poolConnection.mock.restore();if(limiteAnterior===undefined)delete process.env.LIMITE_FUNCIONARIOS_ATIVO;else process.env.LIMITE_FUNCIONARIOS_ATIVO=limiteAnterior;}
}
// Extrai o token do link do convite (vem no fragmento, nunca na query).
function tokenDoLink(link:string){const url=new URL(link);assert.equal(url.search,'');const p=new URLSearchParams(url.hash.slice(1));assert.equal(p.get('convite'),'1');return p.get('token')!;}

test('convite de colaborador não aceita senha definida pelo administrador',async()=>ambiente(async({post,contas}:any)=>{
 const r=await post('/usuarios',{nome:'Maria Souza',email:'maria@example.invalid',papel:'ADVOGADO',senha:'senha-do-admin-123'});
 assert.equal(r.status,400);
 assert.equal(contas.size,1,'nenhuma conta é criada');
}));

test('convite cria conta com senha que ninguém conhece e token de 48 horas guardado só como hash',async()=>ambiente(async({post,contas,recuperacoes,auditoria}:any)=>{
 const r=await post('/usuarios',{nome:'Maria Souza',email:'Maria@Example.invalid',papel:'ADVOGADO'});
 assert.equal(r.status,201);
 const corpo=await r.json();
 const maria=contas.get(corpo.id);
 assert.equal(maria.email,'maria@example.invalid');assert.equal(maria.papel,'ADVOGADO');
 assert.equal(maria.email_verificado_em,null,'o e-mail só é confirmado quando ela usa o convite');
 assert.match(maria.senha_hash,/^\$2[aby]\$12\$/);
 const token=tokenDoLink(corpo.linkDev);
 assert.match(token,/^[a-f0-9]{64}$/);
 assert.equal(recuperacoes.length,1);
 assert.equal(recuperacoes[0].token_hash,hashToken(token));
 assert.ok(!JSON.stringify(recuperacoes).includes(token),'o token em si não é gravado');
 assert.ok(recuperacoes[0].sql.includes('INTERVAL 48 HOUR'));
 assert.ok(auditoria.some((a:unknown[])=>a[2]==='CRIAR_USUARIO'&&String(a[5]).includes('"convite":true')));
 assert.ok(!JSON.stringify(auditoria).includes('senha'));
}));

test('quem aceita o convite cria a própria senha, confirma o e-mail e o link só vale uma vez',async()=>ambiente(async({post,contas,auditoria}:any)=>{
 const {linkDev,id}=await (await post('/usuarios',{nome:'Maria Souza',email:'maria@example.invalid',papel:'FINANCEIRO'})).json();
 const token=tokenDoLink(linkDev);
 const antes=contas.get(id).senha_hash;
 const ok=await post('/auth/redefinir-senha',{token,novaSenha},false);
 assert.equal(ok.status,200);assert.match((await ok.json()).mensagem,/Senha criada/);
 const maria=contas.get(id);
 assert.ok(maria.email_verificado_em);assert.notEqual(maria.senha_hash,antes);
 assert.ok(auditoria.some((a:unknown[])=>a[2]==='ACEITAR_CONVITE'&&a[3]==='usuarios'));
 assert.equal((await post('/auth/redefinir-senha',{token,novaSenha:novaSenha+'x'},false)).status,410);
}));

test('redefinição comum de conta já confirmada continua sendo apenas redefinição',async()=>ambiente(async({post,contas,recuperacoes,auditoria}:any)=>{
 contas.set(7,{id:7,escritorio_id:10,nome:'Ana',email:'ana@example.invalid',papel:'ESTAGIARIO',senha_hash:'antiga',ativo:1,email_verificado_em:'2026-01-01',sessao_versao:0});
 const token='b'.repeat(64);recuperacoes.push({usuario_id:7,token_hash:hashToken(token),usado:false,sql:''});
 const r=await post('/auth/redefinir-senha',{token,novaSenha},false);
 assert.equal(r.status,200);assert.match((await r.json()).mensagem,/Senha redefinida/);
 assert.equal(contas.get(7).email_verificado_em,'2026-01-01');
 assert.ok(auditoria.some((a:unknown[])=>a[2]==='REDEFINIR_SENHA'));
}));

test('convite recusa e-mail já cadastrado e respeita o limite do plano',async()=>{
 await ambiente(async({post,contas}:any)=>{
  const r=await post('/usuarios',{nome:'Outro',email:'admin@example.invalid',papel:'ADVOGADO'});
  assert.equal(r.status,409);assert.equal(contas.size,1);
 });
 await ambiente(async({post,contas}:any)=>{
  const r=await post('/usuarios',{nome:'Outro',email:'novo@example.invalid',papel:'ADVOGADO'});
  assert.equal(r.status,409);assert.match((await r.json()).erro,/Limite/);assert.equal(contas.size,1);
 },{limite:1});
});

for(const limiteAtivo of [true,false])test(`limite ${limiteAtivo?'ativo bloqueia':'suspenso libera'} convite, reativação, conversão e aprovação acima do plano`,async()=>ambiente(async({post,patch,contas,solicitacoes}:any)=>{
 const esperado=limiteAtivo?409:200;
 const convite=await post('/usuarios',{nome:'Nova pessoa',email:'nova@example.invalid',papel:'ADVOGADO'});
 assert.equal(convite.status,limiteAtivo?409:201);
 contas.set(7,{id:7,escritorio_id:10,nome:'Inativo',email:'inativo@example.invalid',papel:'ADVOGADO',ativo:0,sessao_versao:0});
 assert.equal((await patch('/usuarios/7',{papel:'ADVOGADO',ativo:true})).status,esperado);
 assert.equal(Boolean(contas.get(7).ativo),!limiteAtivo);
 contas.set(8,{id:8,escritorio_id:10,nome:'Cliente',email:'cliente@example.invalid',papel:'CLIENTE',cliente_id:20,ativo:1,sessao_versao:0});
 assert.equal((await patch('/usuarios/8',{papel:'SECRETARIA',ativo:true})).status,esperado);
 assert.equal(contas.get(8).papel,limiteAtivo?'CLIENTE':'SECRETARIA');
 contas.set(9,{id:9,escritorio_id:10,nome:'Solicitante',email:'solicitante@example.invalid',papel:'SECRETARIA',ativo:0,sessao_versao:0});solicitacoes.push(9);
 assert.equal((await post('/aprovacoes/9/decidir',{decisao:'APROVAR',papel:'FINANCEIRO'})).status,esperado);
 assert.equal(Boolean(contas.get(9).ativo),!limiteAtivo);
},{limite:1,limiteAtivo}));

test('suspender limite não permite convidar equipe sem plano cadastrado',async()=>ambiente(async({post,contas}:any)=>{
 const r=await post('/usuarios',{nome:'Nova pessoa',email:'nova@example.invalid',papel:'ADVOGADO'});
 assert.equal(r.status,409);assert.equal(contas.size,1);
},{limiteAtivo:false,semPlano:true}));

test('reenviar convite invalida o link anterior e só vale para convite pendente',async()=>ambiente(async({post,contas,recuperacoes,solicitacoes}:any)=>{
 const {linkDev,id}=await (await post('/usuarios',{nome:'Maria Souza',email:'maria@example.invalid',papel:'SECRETARIA'})).json();
 const primeiro=tokenDoLink(linkDev);
 const novo=await post(`/usuarios/${id}/reenviar-convite`,{});
 assert.equal(novo.status,200);
 const segundo=tokenDoLink((await novo.json()).linkDev);
 assert.notEqual(primeiro,segundo);
 assert.equal(recuperacoes.find((r:any)=>r.token_hash===hashToken(primeiro)).usado,true);
 assert.equal(recuperacoes.find((r:any)=>r.token_hash===hashToken(segundo)).usado,false);
 assert.equal((await post('/auth/redefinir-senha',{token:primeiro,novaSenha},false)).status,410);
 // já confirmado, administrador e pedido de acesso por link não são "convite pendente"
 contas.get(id).email_verificado_em='2026-10-29';
 assert.equal((await post(`/usuarios/${id}/reenviar-convite`,{})).status,404);
 assert.equal((await post('/usuarios/1/reenviar-convite',{})).status,404);
 contas.set(9,{id:9,escritorio_id:10,nome:'Pedido',email:'p@example.invalid',papel:'SECRETARIA',senha_hash:'x',ativo:1,email_verificado_em:null,sessao_versao:0});solicitacoes.push(9);
 assert.equal((await post('/usuarios/9/reenviar-convite',{})).status,404);
}));

test('cliente recebe link público separado e links legados não criam contas; funcionário mantém link individual',async()=>ambiente(async({post,links,contas}:any)=>{
 const publico=await post('/aprovacoes/links',{tipo:'CLIENTE'});
 assert.equal(publico.status,201);
 assert.match((await publico.json()).url,/^\/cadastro-cliente.html#escritorio=[a-f0-9]{64}$/);
 assert.equal(links.length,1);assert.equal(links[0].tipo,'CLIENTE');assert.equal(links[0].reutilizavel,true);
 const ok=await post('/aprovacoes/links',{tipo:'FUNCIONARIO'});
 assert.equal(ok.status,201);assert.equal(links.length,2);assert.equal(links[1].tipo,'FUNCIONARIO');
 const token=new URLSearchParams(new URL((await ok.json()).url,'http://x').hash.slice(1)).get('token')!;
 // um link de cliente emitido antes desta mudança deixa de criar contas
 const antigo='c'.repeat(64);links.push({token_hash:hashToken(antigo),tipo:'CLIENTE'});
 const pedido=await post('/auth/solicitar-acesso',{token:antigo,nome:'Cliente Antigo',email:'cliente@example.invalid',senha:novaSenha},false);
 assert.equal(pedido.status,410);assert.match((await pedido.json()).erro,/não vale para clientes/);
 assert.equal(contas.size,1,'nenhuma conta é criada');
 const valido=await post('/auth/solicitar-acesso',{token,nome:'Func Novo',email:'func@example.invalid',senha:novaSenha},false);
 assert.equal(valido.status,201);
 const criado=[...contas.values()].find((u:any)=>u.email==='func@example.invalid');
 assert.equal(criado.ativo,0);assert.equal(criado.papel,'SECRETARIA');
 assert.equal(await bcrypt.compare(novaSenha,criado.senha_hash),true);
}));

// O APP_PUBLIC_URL vai dentro dos links dos e-mails: localhost ou IP de rede local só abre neste computador/Wi-Fi.
async function comEndereco(url:string,executar:()=>Promise<void>){
 const anterior=process.env.APP_PUBLIC_URL;
 process.env.APP_PUBLIC_URL=url;
 try{await executar();}
 finally{if(anterior===undefined)delete process.env.APP_PUBLIC_URL;else process.env.APP_PUBLIC_URL=anterior;}
}

test('convite de colaborador avisa o administrador quando o link só abre neste computador ou na rede local',async()=>{
 for(const [url,trecho] of [['http://localhost:3001','só abre neste computador'],['http://192.168.0.121:3001','mesmo Wi-Fi'],['http://app.exemplo.com.br','sem HTTPS']])
  await comEndereco(url,()=>ambiente(async({post,contas}:any)=>{
   const r=await post('/usuarios',{nome:'Maria Souza',email:'maria@example.invalid',papel:'ADVOGADO'});
   assert.equal(r.status,201);
   const corpo=await r.json();
   assert.ok(corpo.avisoEndereco.includes(url)&&corpo.avisoEndereco.includes(trecho),corpo.avisoEndereco);
   // O aviso não bloqueia nada: o convite foi criado e o link usa exatamente o endereço citado.
   assert.ok(corpo.linkDev.startsWith(url+'/redefinir-senha.html#token='),corpo.linkDev);
   assert.equal(contas.get(corpo.id).papel,'ADVOGADO');
   // Reenviar usa o mesmo endereço e repete o aviso.
   const novo=await post(`/usuarios/${corpo.id}/reenviar-convite`,{});
   assert.equal(novo.status,200);
   assert.ok((await novo.json()).avisoEndereco.includes(url));
  }));
});

test('aprovação de pedido e convite de cliente também avisam sobre o endereço local',async()=>comEndereco('http://192.168.0.121:3001',()=>ambiente(async({post,contas,solicitacoes}:any)=>{
 contas.set(9,{id:9,escritorio_id:10,nome:'Solicitante',email:'solicitante@example.invalid',papel:'SECRETARIA',ativo:0,sessao_versao:0});solicitacoes.push(9);
 const aprovado=await post('/aprovacoes/9/decidir',{decisao:'APROVAR',papel:'FINANCEIRO'});
 assert.equal(aprovado.status,200);
 const corpoAprovacao=await aprovado.json();
 assert.ok(corpoAprovacao.avisoEndereco.includes('http://192.168.0.121:3001'));
 assert.ok(corpoAprovacao.linkDev.startsWith('http://192.168.0.121:3001/verificar-email.html#token='));
 const convite=await post('/portal/admin/convites',{clienteId:20,email:'cliente@example.invalid'});
 assert.equal(convite.status,201);
 const corpoConvite=await convite.json();
 assert.ok(corpoConvite.avisoEndereco.includes('mesmo Wi-Fi'));
 assert.ok(corpoConvite.url.startsWith('http://192.168.0.121:3001/ativar-cliente.html#token='));
})));

test('recusar um pedido não gera aviso de endereço (nenhum link é enviado)',async()=>comEndereco('http://localhost:3001',()=>ambiente(async({post,contas,solicitacoes}:any)=>{
 contas.set(9,{id:9,escritorio_id:10,nome:'Solicitante',email:'solicitante@example.invalid',papel:'SECRETARIA',ativo:0,sessao_versao:0});solicitacoes.push(9);
 const r=await post('/aprovacoes/9/decidir',{decisao:'RECUSAR'});
 assert.equal(r.status,200);
 assert.equal((await r.json()).avisoEndereco,undefined);
})));

test('endereço público com HTTPS não gera aviso em nenhum convite',async()=>comEndereco('https://app.exemplo.com.br',()=>ambiente(async({post,contas,solicitacoes}:any)=>{
 const criado=await (await post('/usuarios',{nome:'Maria Souza',email:'maria@example.invalid',papel:'ADVOGADO'})).json();
 assert.equal(criado.avisoEndereco,undefined);
 assert.ok(criado.linkDev.startsWith('https://app.exemplo.com.br/redefinir-senha.html#token='));
 const reenviado=await (await post(`/usuarios/${criado.id}/reenviar-convite`,{})).json();
 assert.equal(reenviado.avisoEndereco,undefined);
 contas.set(9,{id:9,escritorio_id:10,nome:'Solicitante',email:'solicitante@example.invalid',papel:'SECRETARIA',ativo:0,sessao_versao:0});solicitacoes.push(9);
 assert.equal((await (await post('/aprovacoes/9/decidir',{decisao:'APROVAR',papel:'FINANCEIRO'})).json()).avisoEndereco,undefined);
 assert.equal((await (await post('/portal/admin/convites',{clienteId:20,email:'cliente@example.invalid'})).json()).avisoEndereco,undefined);
})));
