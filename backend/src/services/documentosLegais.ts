import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {backendDir} from '../config/ambiente.js';

const campos: Record<string,string> = {
  'RAZÃO SOCIAL OU NOME DO OPERADOR': 'OPERADOR_NOME',
  'CPF/CNPJ': 'OPERADOR_DOCUMENTO',
  'CIDADE/UF': 'OPERADOR_CIDADE',
  'E-MAIL DE CONTATO': 'CONTATO_EMAIL',
  'NOME DO ENCARREGADO': 'PRIVACIDADE_RESPONSAVEL',
  'E-MAIL DO ENCARREGADO': 'PRIVACIDADE_EMAIL',
  'RETENCAO_BACKUP_DIAS': 'BACKUP_RETENCAO_DIAS'
};
export function problemasDocumentosLegais(env: NodeJS.ProcessEnv = process.env): string[] {
  const erros: string[] = [];
  for (const campo of Object.values(campos)) {
    const valor = env[campo]?.trim();
    if (!valor || /\[|\]|preencher|exemplo|example\./i.test(valor)) erros.push(`Preencha ${campo} com os dados da operação.`);
  }
  for (const campo of ['CONTATO_EMAIL','PRIVACIDADE_EMAIL']) if (env[campo] && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env[campo]!)) erros.push(`${campo} deve ser um endereço válido.`);
  const dias = Number(env.BACKUP_RETENCAO_DIAS);
  if (env.BACKUP_RETENCAO_DIAS && (!Number.isInteger(dias) || dias < 1 || dias > 3650)) erros.push('BACKUP_RETENCAO_DIAS deve refletir a retenção configurada, entre 1 e 3650 dias.');
  return erros;
}
const escapar = (valor: string) => valor.replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]!));
export function preencherDocumentoLegal(html: string, env: NodeJS.ProcessEnv = process.env): string {
  return html.replace(/\[VERSAO_TERMOS\]/g, escapar(env.TERMOS_VERSAO || '1.1')).replace(/<mark class="preencher">\[([^\]]+)\]<\/mark>/g, (original, nome: string) => {
    const valor = env[campos[nome]]?.trim();
    return valor ? escapar(valor) : original;
  });
}
export function lerDocumentoLegal(nome: 'termos'|'privacidade'): string {
  return preencherDocumentoLegal(readFileSync(join(backendDir, '..', 'frontend', `${nome}.html`), 'utf8'));
}
