import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const ler=rel=>readFileSync(new URL('../../frontend/'+rel,import.meta.url),'utf8');
// Carrega ui.js + modulos.js como numa página real (data-page) e com o usuário informado.
function pagina(nome,usuario){
 const ctx=vm.createContext({console,URLSearchParams,location:{search:''},localStorage:{getItem:()=>null,setItem(){}},
  document:{body:{dataset:{page:nome}},addEventListener(){},getElementById:()=>null,querySelector:()=>null},usuarioAtual:()=>usuario});
 vm.runInContext(ler('js/ui.js'),ctx);vm.runInContext(ler('js/modulos.js'),ctx);return ctx;
}

test('cadastro de cliente: máscara de CPF, CNPJ (inclusive alfanumérico) e telefone',()=>{
 const c=pagina('clientes',{id:1,papel:'ADMIN'});
 assert.equal(c.formatarDocumento('52998224725','PF'),'529.982.247-25');
 assert.equal(c.formatarDocumento('5299','PF'),'529.9','formata enquanto digita, sem pontuação sobrando');
 assert.equal(c.formatarDocumento('529.982.247-25xx','PF'),'529.982.247-25');
 assert.equal(c.formatarDocumento('11222333000181','PJ'),'11.222.333/0001-81');
 assert.equal(c.formatarDocumento('12abc34501de35','PJ'),'12.ABC.345/01DE-35');
 assert.equal(c.formatarTelefone('41999991234'),'(41) 99999-1234');
 assert.equal(c.formatarTelefone('4133334455'),'(41) 3333-4455');
});

test('cadastro de cliente: o CPF/CNPJ é conferido antes de enviar, com mensagem que diz o que corrigir',()=>{
 const c=pagina('clientes',{id:1,papel:'ADMIN'});
 assert.equal(c.erroDocumento('PF','529.982.247-25'),'');
 assert.match(c.erroDocumento('PF','529.982.247-24'),/CPF inválido/);
 assert.equal(c.erroDocumento('PF','529.982'),'O CPF tem 11 números.');
 assert.equal(c.erroDocumento('PF',''),'Informe o CPF.');
 assert.equal(c.erroDocumento('PJ','11.222.333/0001-81'),'');
 assert.equal(c.erroDocumento('PJ','12.ABC.345/01DE-35'),'');
 assert.match(c.erroDocumento('PJ','11.222.333/0001-82'),/CNPJ inválido/);
});

test('perfis: estagiário altera só o que é dele, secretaria não grava prazo, financeiro só lançamentos',()=>{
 const tarefasEstagiario=pagina('tarefas',{id:4,papel:'ESTAGIARIO'});
 assert.equal(tarefasEstagiario.podeModificar(),true,'o estagiário cria tarefas');
 assert.equal(tarefasEstagiario.podeModificarItem({responsavel_id:4}),true);
 assert.equal(tarefasEstagiario.podeModificarItem({responsavel_id:2}),false,'tarefa de outra pessoa fica só para leitura');
 assert.equal(pagina('prazos',{id:4,papel:'ESTAGIARIO'}).podeModificarItem({responsavel_id:4}),true);
 assert.equal(pagina('prazos',{id:3,papel:'SECRETARIA'}).podeModificar(),false,'"Novo prazo" não aparece: o servidor recusaria');
 assert.equal(pagina('tarefas',{id:3,papel:'SECRETARIA'}).podeModificar(),true);
 assert.equal(pagina('processos',{id:4,papel:'ESTAGIARIO'}).podeModificar(),false);
 assert.equal(pagina('clientes',{id:5,papel:'FINANCEIRO'}).podeModificar(),false);
 assert.equal(pagina('financeiro',{id:5,papel:'FINANCEIRO'}).podeModificar(),true);
});

test('responsável: processo e prazo só oferecem área jurídica; o estagiário só a si mesmo',()=>{
 const advogado=pagina('processos',{id:2,papel:'ADVOGADO'});
 assert.equal(advogado.opcaoPermitida('responsavel_id',{id:3,papel:'SECRETARIA'},''),false);
 assert.equal(advogado.opcaoPermitida('responsavel_id',{id:2,papel:'ADVOGADO'},''),true);
 assert.equal(advogado.opcaoPermitida('responsavel_id',{id:3,papel:'SECRETARIA'},3),true,'o valor já gravado não some na edição');
 assert.equal(pagina('tarefas',{id:2,papel:'ADVOGADO'}).opcaoPermitida('responsavel_id',{id:3,papel:'SECRETARIA'},''),true,'tarefa pode ser de qualquer pessoa da equipe');
 const estagiario=pagina('prazos',{id:4,papel:'ESTAGIARIO'});
 assert.equal(estagiario.opcaoPermitida('responsavel_id',{id:4,papel:'ESTAGIARIO'},''),true);
 assert.equal(estagiario.opcaoPermitida('responsavel_id',{id:2,papel:'ADVOGADO'},''),false);
});

test('login com sessão aberta e "Criar escritório" deixam claro de quem é a conta',()=>{
 const login=ler('login.html');
 assert.ok(login.indexOf('id="login-outra-conta" class="btn btn-primary"')>0,'"Entrar com outra conta" é a ação principal');
 assert.ok(login.indexOf('id="login-outra-conta"')<login.indexOf('id="login-continuar"'));
 assert.match(ler('js/login.js'),/escritorioNome/);
 assert.match(ler('cadastro.html'),/Isto cria um escritório novo e separado/);
 const layout=ler('js/layout.js');
 assert.equal((layout.match(/\$\{esc\(descricaoConta\(u\)\)\}/g)||[]).length,2,'perfil e escritório no topo e no rodapé do menu');
 for(const html of ['financeiro.html','usuarios.html'])assert.match(ler(html),/css\/componentes\.css/,html);
});
