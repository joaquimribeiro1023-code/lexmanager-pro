// Diagnóstico de rotas sem senha e sem criar registros.
import 'dotenv/config';
const url = `http://127.0.0.1:${Number(process.env.PORT || 3001)}`;
console.log('\n=== DIAGNÓSTICO DA API ===');
try {
  const r = await fetch(url + '/api/v1/health', {headers: {'Cache-Control': 'no-cache'}});
  const d = await r.json().catch(() => ({}));
  console.log('Health:', r.status, d.status || d.erro || '(sem status)', 'Versão:', d.diagnostico || '(ausente)');
  if (d.erro === 'Autenticação necessária') console.log('ATENÇÃO: servidor antigo/outra instância está exigindo autenticação em /health.');
  if (d.diagnostico !== 'health-v4-validado') console.log('ATENÇÃO: a resposta não corresponde ao server.ts health-v4-validado do ZIP.');
  const l = await fetch(url + '/api/v1/auth/login', {
    method: 'POST', headers: {'Content-Type': 'application/json', 'X-Lex-Request': '1'},
    body: JSON.stringify({ email: 'diagnostico-nao-existe@example.invalid', senha: 'credencial-ficticia-nao-valida' })
  });
  console.log('Rota login (teste fictício):', l.status, l.status === 401 ? '(401 esperado)' : '(verifique o backend)');
} catch (e) {
  console.log('Não foi possível acessar o servidor:', e.cause?.code || e.message);
  process.exitCode = 1;
}
