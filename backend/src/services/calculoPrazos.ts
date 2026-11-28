import { z } from '../config/validacao.js';

// Contagem ilustrativa em UTC para não variar com fuso/horário de verão.
// Não determina o termo inicial jurídico nem substitui o calendário do tribunal.
const diaValido = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00.000Z`);
  return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === s;
};
export const entradaCalculo = z.object({
  inicio: z.string().refine(diaValido, 'Informe uma data válida'),
  quantidade: z.coerce.number().int().min(1).max(365),
  unidade: z.enum(['UTEIS','CORRIDOS']),
  excluirRecessoCpc: z.boolean().default(false),
  diasSemExpediente: z.array(z.string().refine(diaValido, 'Data inválida')).max(150).default([]),
  // CPC art. 224 §1º: vencimento em dia sem expediente forense é prorrogado ao primeiro dia útil seguinte.
  prorrogarNaoExpediente: z.boolean().default(true)
}).strict();
export type EntradaCalculo = z.infer<typeof entradaCalculo>;
const ymd=(d:Date)=>d.toISOString().slice(0,10);

export function calcularPrevisao(x:EntradaCalculo) {
  const inicio = new Date(`${x.inicio}T00:00:00.000Z`);
  const feriados = new Set(x.diasSemExpediente);
  const fimDeSemana=(d:Date)=>d.getUTCDay()===0||d.getUTCDay()===6;
  const recessoDe=(d:Date)=>x.excluirRecessoCpc && ((d.getUTCMonth()+1===12 && d.getUTCDate()>=20)||(d.getUTCMonth()+1===1 && d.getUTCDate()<=20));
  // Dia sem expediente forense: fim de semana, feriado/suspensão informada ou recesso (se habilitado).
  const naoExpediente=(d:Date)=>fimDeSemana(d)||feriados.has(ymd(d))||recessoDe(d);
  let data = new Date(inicio.valueOf());
  let contados = 0, ignorados = 0;
  const usados:string[]=[];
  while(contados < x.quantidade) {
    data = new Date(data.valueOf()+86400000); // não contabiliza a data informada
    if (data.getUTCFullYear()>inicio.getUTCFullYear()+10) throw new Error('Calendário inválido');
    const dia=ymd(data);
    if (feriados.has(dia) || recessoDe(data) || (x.unidade==='UTEIS' && fimDeSemana(data))) {ignorados++;continue;}
    contados++;if(usados.length<370)usados.push(dia);
  }
  let prorrogadoDe:string|null=null;
  if (x.prorrogarNaoExpediente) {
    let guarda=0;
    while (naoExpediente(data)) {
      prorrogadoDe ??= ymd(data);
      data = new Date(data.valueOf()+86400000);
      if (++guarda>30) throw new Error('Calendário inválido');
    }
  }
  return {inicio:x.inicio, previsao:ymd(data), quantidade:x.quantidade, unidade:x.unidade,
    diasIgnorados:ignorados, diasSemExpediente:[...feriados].sort(), excluirRecessoCpc:x.excluirRecessoCpc,
    prorrogarNaoExpediente:x.prorrogarNaoExpediente,
    prorrogado: prorrogadoDe ? {de: prorrogadoDe, para: ymd(data)} : null,
    descricao:'Estimativa matemática: data inicial excluída. Feriados, início jurídico, suspensões e regras especiais exigem conferência humana. Prorrogação ao dia útil seguinte aplicada conforme CPC art. 224 §1º quando habilitada.',
    datasContadas:usados};
}
