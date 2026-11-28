import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const ler=arquivo=>readFileSync(new URL('../../frontend/js/'+arquivo,import.meta.url),'utf8');
const token='a'.repeat(64);
function paginaCadastro(api,{href='http://localhost:3001/cadastro-cliente.html#escritorio='+token}={}){
 const elementos=new Map(),chamadas=[],historico=[];let iniciar;
 function elemento(id){
  if(!elementos.has(id))elementos.set(id,{id,hidden:false,disabled:false,value:'',checked:false,textContent:'',filhos:[],
   append(...filhos){this.filhos.push(...filhos);},querySelector:()=>elemento(id+'-botao'),reset(){this.limpo=true;}});
  return elementos.get(id);
 }
 const form=elemento('form-cadastro-cliente');
 form.elements=Object.fromEntries(['nome','email','senha','tipo','documento','telefone','aceiteTermos','confirmarSenha'].map(id=>[id,elemento(id)]));
 Object.assign(form.elements.nome,{value:'Cliente <script>'});form.elements.email.value='cliente+teste@example.invalid';
 form.elements.senha.value='senha-segura-sintetica';form.elements.confirmarSenha.value=form.elements.senha.value;
 form.elements.tipo.value='PF';form.elements.documento.value='529.982.247-25';form.elements.aceiteTermos.checked=true;
 elemento('form-link-escritorio').elements={link:elemento('link-escritorio')};
 elemento('cadastro-cliente-concluido').hidden=true;elemento('cadastro-cliente-link-local').hidden=true;
 const contexto=vm.createContext({URL,URLSearchParams,console,location:{href},history:{replaceState:(_,__,url)=>historico.push(url)},
  document:{getElementById:elemento,createElement:tipo=>({tipo}),addEventListener:(_,cb)=>{iniciar=cb;}},
  api:async(rota,opcoes)=>{chamadas.push({rota,opcoes});return api(rota,opcoes);}});
 vm.runInContext(ler('cadastro-cliente.js'),contexto);
 return {contexto,elemento,form,chamadas,historico,iniciar:()=>iniciar()};
}
const enviar=()=>({preventDefault(){}});

test('cadastro aguarda validação do escritório antes de permitir enviar senha e dados',async()=>{
 let resolver;
 const validacao=new Promise(resolve=>{resolver=resolve;});
 const p=paginaCadastro(()=>validacao);const inicializacao=p.iniciar();
 assert.equal(p.form.hidden,true);assert.equal(p.elemento('form-cadastro-cliente-botao').disabled,true);
 await p.form.onsubmit(enviar());assert.equal(p.chamadas.length,1);
 resolver({escritorio:{nome:'Escritório <script>'}});await inicializacao;
 assert.equal(p.form.hidden,false);assert.equal(p.elemento('form-cadastro-cliente-botao').disabled,false);
 assert.match(p.elemento('cadastro-escritorio').textContent,/Escritório <script>/,'nome é apresentado como texto');
});

test('sem link do escritório, cliente cola o link e valida o destino sem escolher um tenant',async()=>{
 const p=paginaCadastro(async()=>({escritorio:{nome:'Escritório exemplo'}}),{href:'http://localhost:3001/cadastro-cliente.html'});
 await p.iniciar();assert.equal(p.chamadas.length,0);assert.equal(p.form.hidden,true);
 assert.equal(p.elemento('form-link-escritorio').hidden,false);
 p.elemento('link-escritorio').value='https://exemplo.invalid/cadastro-cliente.html#escritorio='+token;
 await p.elemento('form-link-escritorio').onsubmit(enviar());
 assert.equal(p.chamadas[0].opcoes.body.token,token);assert.equal(p.form.hidden,false);
 assert.deepEqual(p.historico,['cadastro-cliente.html#escritorio='+token]);
});

test('link inválido ou expirado mantém formulário fechado e orienta pedir outro ao escritório',async()=>{
 const erro=Object.assign(Error('Link expirado'),{status:410});
 const p=paginaCadastro(async()=>{throw erro;});await p.iniciar();
 assert.equal(p.form.hidden,true);assert.equal(p.elemento('form-link-escritorio').hidden,false);
 assert.match(p.elemento('cadastro-escritorio').textContent,/link atualizado/);
 await p.form.onsubmit(enviar());assert.equal(p.chamadas.length,1);
});

test('falha temporária na verificação permite tentar novamente sem redigitar os dados',async()=>{
 let tentativa=0;
 const p=paginaCadastro(async()=>{if(!tentativa++)throw Error('Servidor indisponível');return {escritorio:{nome:'Escritório'}};});
 await p.iniciar();assert.equal(p.elemento('cadastro-verificar-novamente').hidden,false);
 await p.elemento('cadastro-verificar-novamente').onclick();assert.equal(p.form.hidden,false);
 assert.equal(p.form.elements.nome.value,'Cliente <script>');
});

test('cadastro valida CPF/CNPJ, repetição da senha e termos antes de enviar',async()=>{
 const p=paginaCadastro(async()=>({escritorio:{nome:'Escritório'}}));await p.iniciar();
 p.form.elements.documento.value='111.111.111-11';await p.form.onsubmit(enviar());
 assert.match(p.elemento('cadastro-cliente-mensagem').textContent,/Confira o CPF/);
 p.form.elements.documento.value='529.982.247-25';p.form.elements.confirmarSenha.value='diferente';await p.form.onsubmit(enviar());
 assert.match(p.elemento('cadastro-cliente-mensagem').textContent,/senhas não coincidem/);
 p.form.elements.confirmarSenha.value=p.form.elements.senha.value;p.form.elements.aceiteTermos.checked=false;await p.form.onsubmit(enviar());
 assert.match(p.elemento('cadastro-cliente-mensagem').textContent,/Termos/);assert.equal(p.chamadas.length,1);
 assert.equal(p.elemento('form-cadastro-cliente-botao').disabled,false);
 for(const [tipo,documento,valido] of [['PF','529.982.247-25',true],['PF','529.982.247-24',false],['PJ','11.222.333/0001-81',true],['PJ','12.ABC.345/01DE-35',true],['PJ','11.222.333/0001-82',false]])
  assert.equal(p.contexto.documentoCadastroValido(tipo,documento),valido,documento);
});

test('cadastro concluído mostra confirmação e aprovação pendente sem abrir sessão ou portal',async()=>{
 const p=paginaCadastro(async rota=>rota.endsWith('/verificar')?{escritorio:{nome:'Escritório'}}:{mensagem:'Confirme o e-mail e aguarde a aprovação.'});
 await p.iniciar();await p.form.onsubmit(enviar());
 const {opcoes}=p.chamadas[1];assert.equal(p.chamadas[1].rota,'/auth/cadastro-cliente');
 assert.equal(opcoes.body.token,token);assert.equal(opcoes.body.aceiteTermos,true);assert.equal(opcoes.body.tipo,'PF');
 for(const campo of ['papel','clienteId','escritorioId','ativo'])assert.equal(opcoes.body[campo],undefined);
 assert.equal(p.form.hidden,true);assert.equal(p.form.limpo,true);
 assert.equal(p.elemento('cadastro-cliente-mensagem').className,'notice','confirmação de recebimento não deve aparecer como erro');
 assert.equal(p.elemento('cadastro-cliente-concluido').hidden,false);
 assert.equal(p.elemento('cadastro-cliente-link-local').hidden,true);
 assert.equal(p.elemento('cadastro-cliente-link-local').filhos.length,0);
 assert.equal(p.elemento('cadastro-confirmar-email').href,'verificar-email.html#email=cliente%2Bteste%40example.invalid');
 await p.form.onsubmit(enviar());assert.equal(p.chamadas.length,2,'envio duplicado é bloqueado');
});

test('modo local mostra somente o link de confirmação autorizado pela API',async()=>{
 const link='http://localhost:3001/verificar-email.html#token='+'b'.repeat(64);
 const p=paginaCadastro(async rota=>rota.endsWith('/verificar')?{escritorio:{nome:'Escritório'}}:{mensagem:'Confira o e-mail.',linkDev:link});
 await p.iniciar();await p.form.onsubmit(enviar());
 assert.match(p.elemento('cadastro-cliente-link-local').textContent,/nenhum e-mail foi enviado/);
 assert.equal(p.elemento('cadastro-cliente-link-local').filhos[0].href,link);
});

function ambienteAprovacoes(){
 const elementos=new Map(),chamadas=[];let modal=null;
 const elemento=id=>{if(!elementos.has(id))elementos.set(id,{value:'',textContent:'',innerHTML:'',hidden:false,disabled:false});return elementos.get(id);};
 const contexto=vm.createContext({document:{getElementById:elemento,addEventListener(){}},console,URL,Date,
  location:{origin:'http://localhost:3001'},setInterval(){},
  api:async(rota,opcoes)=>{chamadas.push({rota,opcoes});return opcoes?{mensagem:'Aprovado.'}:[];},
  listarOpcoes:async rota=>{chamadas.push({rota});return [{id:81,nome:'Cliente <script>',documento:'52998224725'}];},
  toast(){},avisarEnderecoConvite(){},
  dialog:(titulo,conteudo,submit)=>{modal={titulo,conteudo,submit};return {isConnected:true};},
  dialogLeitura:(titulo,conteudo)=>{modal={titulo,conteudo,leitura:true};},
 });
 vm.runInContext(ler('ui.js'),contexto);
 contexto.dialog=(titulo,conteudo,submit)=>{modal={titulo,conteudo,submit};return {isConnected:true};};
 contexto.dialogLeitura=(titulo,conteudo)=>{modal={titulo,conteudo,leitura:true};};
 contexto.toast=()=>{};contexto.avisarEnderecoConvite=()=>{};
 contexto.listarOpcoes=async rota=>{chamadas.push({rota});return [{id:81,nome:'Cliente <script>',documento:'52998224725'}];};
 vm.runInContext(ler('aprovacoes.js'),contexto);
 vm.runInContext('carregarPedidos=async()=>{}',contexto);
 return {contexto,elemento,chamadas,get modal(){return modal;}};
}
const pedido={id:7,nome:'Cliente <script>',email:'cliente@example.invalid',tipo:'CLIENTE',status:'PENDENTE',email_verificado_em:'2026-11-04 12:00:00',dados_cliente:{tipo:'PF',documento:'52998224725',telefone:'41999991234'}};

test('admin não pode aprovar pedido novo antes da confirmação; dados do solicitante são escapados',()=>{
 const a=ambienteAprovacoes();a.contexto.detalhesPedido({...pedido,email_verificado_em:null});
 assert.equal(a.modal.leitura,true);assert.equal(a.modal.submit,undefined);
 assert.ok(a.modal.conteudo.includes('Cliente &lt;script&gt;'));assert.ok(!a.modal.conteudo.includes('Cliente <script>'));
 assert.match(a.contexto.estadoPedido({...pedido,email_verificado_em:null}),/confirmar o e-mail/);
});

test('admin pode criar ficha com dados enviados ou buscar e vincular ficha existente',async()=>{
 const a=ambienteAprovacoes();a.contexto.detalhesPedido(pedido);
 assert.ok(a.modal.conteudo.includes('Criar ficha com os dados informados'));
 a.elemento('modo-cliente').value='NOVO';await a.modal.submit();
 assert.equal(a.chamadas[0].opcoes.body.criarCliente,true);assert.equal(a.chamadas[0].opcoes.body.clienteId,undefined);
 a.elemento('buscar-cliente').value='529.982.247-25';await a.elemento('buscar-cliente-botao').onclick();
 assert.ok(a.chamadas.some(c=>c.rota==='/clientes?q=52998224725'));
 assert.ok(a.elemento('cliente-pedido').innerHTML.includes('value="81"'));
 assert.ok(a.elemento('cliente-pedido').innerHTML.includes('Cliente &lt;script&gt;'));
 a.elemento('modo-cliente').value='EXISTENTE';a.elemento('cliente-pedido').value='81';await a.modal.submit();
 assert.equal(a.chamadas.at(-1).opcoes.body.clienteId,81);assert.equal(a.chamadas.at(-1).opcoes.body.criarCliente,undefined);
});

test('confirmação do cliente informa aprovação pendente e encerra a etapa de reenvio',async()=>{
 let iniciar;const botao={disabled:false},mensagem='E-mail confirmado. Seu cadastro está aguardando aprovação do escritório.';
 const elementos={
  'reenviar-form':{querySelector:()=>botao,elements:{email:{value:''}}},'reenviar-mensagem':{textContent:''},
  confirmacao:{textContent:''},'confirmacao-reenvio':{hidden:false},'confirmacao-login':{textContent:'Voltar ao login'},
 };
 const contexto=vm.createContext({URLSearchParams,document:{getElementById:id=>elementos[id],addEventListener:(_,cb)=>{iniciar=cb;}},
  location:{hash:'#token='+token,search:''},history:{replaceState(){}},
  api:async()=>({mensagem,aguardandoAprovacao:true}),
 });
 vm.runInContext(ler('verificar-email.js'),contexto);await iniciar();
 assert.equal(elementos.confirmacao.textContent,mensagem);
 assert.equal(elementos['confirmacao-reenvio'].hidden,true);
 assert.match(elementos['confirmacao-login'].textContent,/acesso após aprovação/);
});
