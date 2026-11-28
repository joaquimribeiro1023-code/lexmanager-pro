import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { rows } from '../config/database.js';
import { autenticar, permitir, sessao } from '../middleware/security.js';
import { asyncRoute, office } from '../utils/common.js';
import { mpConfigurado, verificarAssinaturaWebhook } from '../services/mercadoPago.js';
import { servicoCobranca } from '../services/conciliacaoCobranca.js';

const router = Router();
const limiteOperacoes = rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { erro: 'Muitas operações de cobrança. Aguarde um minuto.' } });
router.get('/estado', autenticar, permitir('ADMIN'), asyncRoute(async (req, res) => {
  const registros = await rows(`SELECT status_provider,preapproval_id,valor_contratado,moeda,conciliado_em,conciliacao_erro,
    atualizado_em,criado_em FROM cobrancas_assinaturas WHERE escritorio_id=? LIMIT 1`, [office(req)]);
  const parcelas = await rows(`SELECT referencia_provider,status_provider,valor,moeda,competencia_inicio,competencia_fim,criado_em
    FROM pagamentos_assinaturas WHERE escritorio_id=? ORDER BY competencia_inicio DESC,id DESC LIMIT 12`, [office(req)]);
  res.json({ configurado: mpConfigurado(), cobranca: registros[0] || null, parcelas });
}));
router.post('/assinar', autenticar, permitir('ADMIN'), limiteOperacoes, asyncRoute(async (req, res) => {
  if (!mpConfigurado()) return void res.status(503).json({ erro: 'A cobrança ainda não foi configurada pelo operador.' });
  const resultado = await servicoCobranca.criar(office(req), sessao(req).id, process.env.APP_PUBLIC_URL!);
  res.json({ ...resultado, mensagem: 'Conclua a autorização no site seguro do Mercado Pago.' });
}));
router.post('/sincronizar', autenticar, permitir('ADMIN'), limiteOperacoes, asyncRoute(async (req, res) => {
  if (!mpConfigurado()) return void res.status(503).json({ erro: 'A cobrança ainda não foi configurada pelo operador.' });
  res.json(await servicoCobranca.sincronizar(office(req)));
}));
router.post('/cancelar', autenticar, permitir('ADMIN'), limiteOperacoes, asyncRoute(async (req, res) => {
  if (!mpConfigurado()) return void res.status(503).json({ erro: 'A cobrança ainda não foi configurada pelo operador.' });
  const resultado = await servicoCobranca.cancelar(office(req));
  res.json({ ...resultado, mensagem: 'Recorrência cancelada. Você pode consultar e exportar seus dados; alterações ficam bloqueadas.' });
}));

// O corpo do webhook não altera permissões: o serviço busca novamente os dados no provedor.
export const conciliarPreapproval = (id: string) => servicoCobranca.porPreapproval(id);
export const conciliarFatura = (id: string) => servicoCobranca.porFatura(id);
// Fábrica para os testes montarem a rota real com um serviço ligado a banco e provedor simulados.
type ServicoWebhook = Pick<typeof servicoCobranca, 'porPreapproval' | 'porFatura'>;
export function criarWebhookCobranca(servico: ServicoWebhook, segredo: () => string) {
  return asyncRoute(async (req, res) => {
    const tipo = String(req.body?.type || req.query.type || '');
    if (!['subscription_preapproval', 'subscription_authorized_payment'].includes(tipo)) return void res.sendStatus(200);
    const dataId = String(req.query['data.id'] || req.body?.data?.id || '');
    if (!verificarAssinaturaWebhook(String(req.headers['x-signature'] || ''), String(req.headers['x-request-id'] || ''), dataId,
      segredo())) return void res.status(401).json({ erro: 'Webhook não autenticado' });
    if (tipo === 'subscription_preapproval') await servico.porPreapproval(dataId);
    else await servico.porFatura(dataId);
    res.sendStatus(200);
  });
}
router.post('/webhook', criarWebhookCobranca(servicoCobranca, () => process.env.MP_WEBHOOK_SECRET || ''));
export default router;
