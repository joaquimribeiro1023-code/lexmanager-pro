/** The wildcard is only for disposable MySQL service containers in GitHub Actions. */
export function hostContaTeste(env = process.env) {
  const host = env.E2E_DB_ACCOUNT_HOST || 'localhost';
  if (host === 'localhost') return host;
  if (host === '%' && env.CI === 'true' && env.GITHUB_ACTIONS === 'true') return host;
  throw Error('E2E_DB_ACCOUNT_HOST aceita localhost; o host % exige CI=true e GITHUB_ACTIONS=true.');
}
