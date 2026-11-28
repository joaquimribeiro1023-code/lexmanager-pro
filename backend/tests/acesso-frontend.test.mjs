import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../frontend');
const source=readFileSync(resolve(root,'js/api.js'),'utf8');
function avaliar(expr){
 const ctx={sessionStorage:{removeItem(){}},window:{},location:{},console};
 vm.createContext(ctx);return vm.runInContext(source+'; '+expr,ctx);
}
test('somente ADMIN tem acesso visual à página de aprovações',()=>{
 assert.deepEqual(Array.from(avaliar('PERMISSOES_PAGINAS["aprovacoes.html"]')),['ADMIN']);
});
test('CLIENTE e equipe entram nas páginas diferentes pelo login comum',()=>{
 assert.equal(avaliar('paginaInicialPorPapel("CLIENTE")'),'portal.html');
 assert.equal(avaliar('paginaInicialPorPapel("ADVOGADO")'),'dashboard.html');
 assert.equal(avaliar('paginaInicialPorPapel("SECRETARIA")'),'clientes.html');
});
test('convite de colaborador: o administrador não digita senha e pode reenviar o convite',()=>{
 const modulos=readFileSync(resolve(root,'js/modulos.js'),'utf8');
 const bloco=modulos.slice(modulos.indexOf(' usuarios:{'),modulos.indexOf('};',modulos.indexOf(' usuarios:{')));
 assert.ok(bloco.includes("'Convidar colaborador'"));
 assert.ok(!bloco.includes("'senha'"),'o formulário de equipe não pede senha');
 assert.ok(modulos.includes('/reenviar-convite'));
 assert.ok(modulos.includes('data-reenviar-convite'));
 const criarSenha=readFileSync(resolve(root,'js/redefinir-senha.js'),'utf8');
 assert.ok(criarSenha.includes("params.get('convite')==='1'"));
 assert.ok(criarSenha.includes("location.hash"),'o token fica no fragmento da URL');
});
test('cliente pode solicitar cadastro com aprovação e mantém convite direto pelo portal',()=>{
 const html=readFileSync(resolve(root,'aprovacoes.html'),'utf8');
 const js=readFileSync(resolve(root,'js/aprovacoes.js'),'utf8');
 assert.ok(html.includes('link-cliente')&&js.includes('link-cliente'));
 assert.ok(html.includes('link-funcionario')&&js.includes('link-funcionario'));
 assert.ok(js.includes("criarLink('CLIENTE')"));
 const login=readFileSync(resolve(root,'login.html'),'utf8');
 assert.ok(!login.includes('Cliente ou funcionário'));
 assert.ok(login.includes('Cliente? Use o convite'));
 assert.ok(login.includes('href="cadastro-cliente.html"'));
 const portal=readFileSync(resolve(root,'js/portal-admin.js'),'utf8');
 assert.ok(portal.includes('/portal/admin/convites'));
});
test('cadastro público só solicita perfil, sem oferecer seletor de papéis privilegiados',()=>{
 const html=readFileSync(resolve(root,'solicitar-acesso.html'),'utf8');
 assert.ok(html.includes('form-solicitacao'));
 assert.ok(!html.includes('name="papel"'));
 const js=readFileSync(resolve(root,'js/solicitar-acesso.js'),'utf8');
 assert.ok(js.includes('/auth/solicitar-acesso'));
 assert.ok(!js.includes('registrarSessao'));
});
test('Financeiro: formulário não depende da carteira de clientes e a tela oferece pagar, abas e resumo',()=>{
 const modulos=readFileSync(resolve(root,'js/modulos.js'),'utf8');
 const bloco=modulos.slice(modulos.indexOf(' financeiro:{rota'),modulos.indexOf(' usuarios:{rota'));
 assert.ok(bloco.includes("'lookup:financeiro/clientes:optional'"),'o campo Cliente usa a lista enxuta');
 assert.ok(!bloco.includes("'lookup:clientes"),'o Financeiro não pode ler /clientes: o formulário quebrava com "Sem permissão"');
 assert.match(modulos,/financeiro:\[\['PENDENTE','Pendentes'\],\['VENCIDO','Vencidos'\],\['PAGO','Pagos'\],\['','Todos'\]\]/);
 assert.ok(modulos.includes('data-situacao-lancamento')&&modulos.includes("'/financeiro/'+Number(b.dataset.id)+'/status'"));
 assert.ok(modulos.includes("api('/financeiro/resumo')"));
 const layout=readFileSync(resolve(root,'js/layout.js'),'utf8');
 assert.ok(layout.includes('.filter(g=>g[1].length)'),'seções do menu sem itens não aparecem');
 assert.ok(layout.includes("'financeiro.html?situacao=VENCIDO'"),'sino do Financeiro leva aos vencidos');
 assert.ok(layout.includes("destino:'financeiro.html'"),'busca do topo do Financeiro procura lançamentos');
 assert.ok(layout.includes('paginaInicialPorPapel(u.papel)'),'logo leva à página inicial do perfil');
});
test('aviso de endereço do convite: só abre quando o servidor manda, escapa o texto e está ligado nas telas de convite',()=>{
 const chamadas=[];
 const ctx=vm.createContext({console});
 vm.runInContext(readFileSync(resolve(root,'js/ui.js'),'utf8'),ctx);
 ctx.dialogLeitura=(titulo,conteudo)=>chamadas.push({titulo,conteudo});
 for(const resposta of ['{mensagem:"ok"}','null','undefined','{avisoEndereco:""}'])vm.runInContext(`avisarEnderecoConvite(${resposta})`,ctx);
 assert.equal(chamadas.length,0,'sem avisoEndereco nada é aberto');
 ctx.resposta={avisoEndereco:'O link usa <b>http://192.168.0.121:3001</b>, só abre no mesmo Wi-Fi.'};
 vm.runInContext('avisarEnderecoConvite(resposta)',ctx);
 assert.equal(chamadas.length,1);
 assert.match(chamadas[0].titulo,/Atenção/);
 assert.ok(chamadas[0].conteudo.includes('&lt;b&gt;http://192.168.0.121:3001&lt;/b&gt;'));
 assert.ok(!chamadas[0].conteudo.includes('<b>'),'o texto do servidor não vira HTML');
 assert.match(chamadas[0].conteudo,/reenvie o convite/);
 const chamadasEm=arquivo=>(readFileSync(resolve(root,arquivo),'utf8').match(/avisarEnderecoConvite\(/g)||[]).length;
 assert.equal(chamadasEm('js/modulos.js'),2,'convidar e reenviar colaborador');
 assert.equal(chamadasEm('js/portal-admin.js'),1,'convite de cliente');
 assert.equal(chamadasEm('js/aprovacoes.js'),2,'link de cadastro, aprovação e reenvio de confirmação');
});
