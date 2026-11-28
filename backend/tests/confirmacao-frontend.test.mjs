import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const loginSource=readFileSync(new URL('../../frontend/js/login.js',import.meta.url),'utf8');
const verificarSource=readFileSync(new URL('../../frontend/js/verificar-email.js',import.meta.url),'utf8');

async function cadastrarEscritorio(resposta){
  let iniciar;const chamadas=[],botao={disabled:false};
  const campos={nome:{value:'Pessoa de teste'},nomeEscritorio:{value:'Escritório de teste'},
    email:{value:'pessoa+cadastro@example.invalid'},senha:{value:'senha-ficticia-bem-longa'},
    confirmarSenha:{value:'senha-ficticia-bem-longa'},aceiteTermos:{checked:true}};
  campos.namedItem=nome=>campos[nome]||null;
  const form={elements:campos,querySelector:()=>botao};
  const mensagem={textContent:'',style:{},filhos:[],append(...items){this.filhos.push(...items);}};
  const ids={'form-cadastro':form,'cadastro-erro':mensagem};
  const contexto=vm.createContext({
    document:{addEventListener:(_,cb)=>{iniciar=cb;},getElementById:id=>ids[id]||null,createElement:tipo=>({tipo})},
    sessionStorage:{removeItem(){},setItem(){}},location:{replace(){}},STORAGE_USER:'fixture',
    paginaInicialPorPapel:()=>'',api:async(rota,options)=>{
      if(rota==='/auth/me')throw Error('Sem sessão');
      chamadas.push({rota,options});return resposta;
    }});
  vm.runInContext(loginSource,contexto);await iniciar();
  await form.onsubmit({preventDefault(){}});
  return {campos,mensagem,chamadas,botao};
}

test('cadastro mantém o e-mail no caminho de reenvio sem incluir senha ou token',async()=>{
  const tela=await cadastrarEscritorio({mensagem:'Confira a caixa de entrada.'});
  assert.equal(tela.chamadas.length,1);assert.equal(tela.chamadas[0].rota,'/auth/cadastro');
  assert.equal(tela.chamadas[0].options.body.aceiteTermos,true);
  const link=tela.mensagem.filhos.find(item=>item.tipo==='a');
  const destino=new URL(link.href,'http://localhost:3001');
  assert.equal(destino.pathname,'/verificar-email.html');assert.equal(destino.search,'');
  assert.equal(new URLSearchParams(destino.hash.slice(1)).get('email'),tela.campos.email.value);
  assert.ok(!link.href.includes(tela.campos.senha.value));assert.ok(!link.href.includes('token='));
  assert.equal(tela.botao.disabled,false);
});

test('cadastro de teste com link local informa que não houve envio de e-mail',async()=>{
  const linkDev='http://localhost:3001/verificar-email.html#token=fixture';
  const tela=await cadastrarEscritorio({mensagem:'Resposta genérica',linkDev});
  assert.match(tela.mensagem.textContent,/nenhum e-mail foi enviado/);
  assert.equal(tela.mensagem.filhos.find(item=>item.tipo==='a').href,linkDev);
});

test('login bloqueado mantém caminho de confirmação e transfere só e-mail no fragmento',async()=>{
  let iniciar;const eventos={},botao={disabled:false};
  const campos={email:{value:'pessoa+teste@example.invalid'},senha:{value:'senha-sintetica-privada'},codigoMfa:{value:''},codigoRecuperacao:null};
  campos.namedItem=nome=>campos[nome];
  const form={elements:campos,querySelector:()=>botao};
  const msg={textContent:'',style:{}},link={href:'verificar-email.html',addEventListener:(nome,fn)=>{eventos[nome]=fn;}};
  const ids={'form-login':form,'login-erro':msg,'login-confirmar-email':link};
  const contexto=vm.createContext({document:{addEventListener:(_,cb)=>{iniciar=cb;},getElementById:id=>ids[id]||null},
    sessionStorage:{removeItem(){},setItem(){}},location:{replace(){}},STORAGE_USER:'usuario-teste',
    paginaInicialPorPapel:()=>'',api:async rota=>{throw Error(rota==='/auth/me'?'Sem sessão':'Seu acesso foi aprovado. Confirme o e-mail para entrar');}});
  vm.runInContext(loginSource,contexto);await iniciar();
  await form.onsubmit({preventDefault(){}});
  assert.match(msg.textContent,/Confirme o e-mail/);assert.equal(botao.disabled,false);
  eventos.click();const destino=new URL(link.href,'http://localhost:3001');
  assert.equal(destino.pathname,'/verificar-email.html');assert.equal(destino.search,'');
  assert.equal(new URLSearchParams(destino.hash.slice(1)).get('email'),campos.email.value);
  assert.ok(!link.href.includes(campos.senha.value));
});

async function paginaVerificacao(resposta){
  let iniciar;const chamadas=[],historico=[];const botao={disabled:false};
  const form={elements:{email:{value:''}},querySelector:()=>botao};
  const mensagem={textContent:'',filhos:[],append(...items){this.filhos.push(...items);}};
  const ids={confirmacao:{textContent:''},'reenviar-form':form,'reenviar-mensagem':mensagem};
  const email='pessoa+teste@example.invalid';
  const contexto=vm.createContext({URLSearchParams,
    document:{addEventListener:(_,cb)=>{iniciar=cb;},getElementById:id=>ids[id],createElement:tipo=>({tipo})},
    location:{hash:'#email='+encodeURIComponent(email),pathname:'/verificar-email.html',search:''},
    history:{replaceState:(_a,_b,url)=>historico.push(url)},
    api:async(rota,options)=>{chamadas.push({rota,options});return resposta;}});
  vm.runInContext(verificarSource,contexto);await iniciar();
  return {form,mensagem,chamadas,historico,botao,email};
}
test('tela de confirmação preenche e-mail sem reenviar automaticamente',async()=>{
  const tela=await paginaVerificacao({mensagem:'Confira sua caixa de entrada.'});
  assert.equal(tela.form.elements.email.value,tela.email);assert.equal(tela.chamadas.length,0);
  assert.deepEqual(tela.historico,['/verificar-email.html']);
  await tela.form.onsubmit({preventDefault(){}});
  assert.equal(tela.chamadas[0].rota,'/auth/reenviar-confirmacao');assert.equal(tela.chamadas[0].options.body.email,tela.email);
  assert.equal(tela.mensagem.filhos.length,0);assert.equal(tela.mensagem.textContent,'Confira sua caixa de entrada.');
});
test('fallback local é identificado e só aparece quando autorizado pela API',async()=>{
  const tela=await paginaVerificacao({mensagem:'Resposta genérica',linkDev:'http://localhost:3001/verificar-email.html?token=fixture'});
  await tela.form.onsubmit({preventDefault(){}});
  assert.match(tela.mensagem.textContent,/nenhum e-mail foi enviado/);
  const link=tela.mensagem.filhos.find(f=>f.tipo==='a');assert.ok(link);assert.match(link.textContent,/ambiente local/);
  assert.equal(tela.botao.disabled,false);
});
