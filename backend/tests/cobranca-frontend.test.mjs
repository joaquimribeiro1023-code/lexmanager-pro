import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source = readFileSync(new URL('../../frontend/js/assinatura.js', import.meta.url), 'utf8');
async function tela({ papel = 'ADMIN', confirmar = true, estado = 'authorized', limiteAtivo = true } = {}) {
  const elementos = new Map(), chamadas = [], eventos = [], navegacoes = [];
  const el = id => { if (!elementos.has(id)) elementos.set(id, { disabled: false, hidden: true, textContent: '', innerHTML: '' }); return elementos.get(id); };
  const ctx = vm.createContext({
    document: { addEventListener: (_, cb) => eventos.push(cb), getElementById: el }, iniciarPagina: async () => true,
    usuarioAtual: () => ({ papel }), esc: String, dataBR: v => v || '—', tag: String, placeholder: String, dinheiro: v => String(v), toast() {},
    confirm: () => confirmar, location: { reload: () => navegacoes.push('reload'), assign: v => navegacoes.push(v) },
    api: async (rota, options) => {
      chamadas.push({ rota, options });
      if (rota === '/assinatura') return { plano: 'Profissional', escritorio: 'Exemplo', status: 'ATIVA', max_usuarios: 5, preco_mensal: 99.9, armazenamento_mb: 1024, data_fim: '2026-12-01 12:00:00',limite_funcionarios_ativo:limiteAtivo };
      if (rota === '/assinatura/planos') return [{nome:'Profissional',max_usuarios:5,preco_mensal:99.9,armazenamento_mb:1024,limite_funcionarios_ativo:limiteAtivo}];
      if (rota === '/cobranca/estado') return { configurado: true, cobranca: { preapproval_id: 'mp1', status_provider: estado }, parcelas: [] };
      return { mensagem: 'Cancelada', estado: 'cancelled' };
    }
  });
  vm.runInContext(source, ctx);
  await eventos[0]();
  return { el, chamadas, navegacoes };
}
test('administrador consegue cancelar pelo painel após confirmação', async () => {
  const t = await tela();
  assert.equal(t.el('btn-cancelar').disabled, false);
  await t.el('btn-cancelar').onclick();
  assert.equal(t.chamadas.at(-1).rota, '/cobranca/cancelar');
  assert.equal(t.chamadas.at(-1).options.method, 'POST');
  assert.deepEqual(t.navegacoes, ['reload']);
});
test('desistir do cancelamento não envia requisição', async () => {
  const t = await tela({ confirmar: false });
  await t.el('btn-cancelar').onclick();
  assert.equal(t.chamadas.some(c => c.rota === '/cobranca/cancelar'), false);
});
test('recorrência já cancelada não oferece cancelar novamente', async () => {
  const t = await tela({ estado: 'cancelled' });
  assert.equal(t.el('btn-cancelar').disabled, true);
  assert.equal(t.el('btn-assinar').disabled, false);
});
test('perfis de equipe consultam plano sem carregar operações administrativas', async () => {
  const t = await tela({ papel: 'ADVOGADO' });
  assert.equal(t.chamadas.some(c => c.rota.startsWith('/cobranca/')), false);
  assert.equal(t.el('billing-action').hidden, true);
});

test('assinatura informa suspensão temporária sem perder o limite registrado',async()=>{
  const t=await tela({limiteAtivo:false});
  assert.match(t.el('plan-info').innerHTML,/Limite de funcionários suspenso durante os testes/);
  assert.match(t.el('plan-info').innerHTML,/limite registrado: 5 usuários/);
  assert.match(t.el('planos-list').innerHTML,/limite registrado: 5 usuários/);
  const normal=await tela();
  assert.doesNotMatch(normal.el('plan-info').innerHTML,/suspenso/);
  assert.match(normal.el('plan-info').innerHTML,/Até 5 usuários/);
});
