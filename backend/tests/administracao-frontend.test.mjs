import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const root=new URL('../../',import.meta.url);
const read=(rel)=>readFileSync(new URL(rel,root),'utf8');

test('somente ADMIN tem permissão visual para a Administração',()=>{
 const api=read('frontend/js/api.js');
 assert.match(api,/'administracao\.html': \['ADMIN'\]/);
 const layout=read('frontend/js/layout.js');
 assert.match(layout,/\['administracao','administracao\.html','Administração'/);
 const route=read('backend/src/routes/administracao.ts');
 assert.match(route,/router\.use\(autenticar, permitir\('ADMIN'\)\)/);
});

test('Administração inclui navegação e edição de escritório no painel',()=>{
 const html=read('frontend/administracao.html');
 const required=['admin-stats','admin-requests','admin-team','office-form','admin-activity','admin-refresh'];
 for(const id of required)assert.match(html,new RegExp(`id="${id}"`));
 assert.match(html,/css\/lexflow\.css/);
});

test('dados do escritório e nomes da equipe são escapados no HTML',()=>{
 const src=read('frontend/js/administracao.js');
 const els=new Map();
 const document={getElementById(id){if(!els.has(id))els.set(id,{innerHTML:'',textContent:'',value:''});return els.get(id);},addEventListener(){}};
 const context=vm.createContext({document,console,
   dataBR:(v)=>String(v||''),
   esc:(v)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
 });
 vm.runInContext(src,context);
 const payload={escritorio:{nome:'Testes <script>',plano_nome:'Individual',assinatura_status:'TRIAL'},
 contadores:{pendentes:1,colaboradores:1,clientes:1,processosAtivos:2},
 solicitacoes:[{nome:'<img src=x onerror=alert(1)>',tipo:'CLIENTE',solicitado_em:'2026-10-26'}],
 equipe:[{nome:'<svg onload=alert(1)>',papel:'ADMIN',ativo:1}],
 atividade:[{acao:'CRIAR_USUARIO',autor:'Admin',criado_em:'2026-10-26'}]};
 context.payload=payload;
 vm.runInContext('renderAdministracao(payload)',context);
 assert.equal(els.get('escritorio-titulo').textContent,'Testes <script>');
 assert.ok(!els.get('admin-requests').innerHTML.includes('<img'));
 assert.ok(els.get('admin-requests').innerHTML.includes('&lt;img'));
 assert.ok(!els.get('admin-team').innerHTML.includes('<svg'));
 assert.equal((els.get('admin-stats').innerHTML.match(/admin-stat /g)||[]).length,4);
});
