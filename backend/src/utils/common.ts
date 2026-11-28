import type {Request,Response,NextFunction} from 'express';
import { z } from '../config/validacao.js';
import { rows,run } from '../config/database.js';
import {sessao} from '../middleware/security.js';
export const id = z.coerce.number().int().positive();
// Filtros opcionais da URL não aceitam arrays, frações ou coerções de texto.
export const idConsulta = z.string().regex(/^[1-9]\d*$/, 'Identificador inválido')
 .transform(Number).pipe(z.number().int().positive().max(Number.MAX_SAFE_INTEGER)).optional();
export const optId = z.union([id,z.literal(''),z.null()]).optional().transform(v=> v===''||v==null ? null:v);
export const txt=(max=190)=>z.string().trim().min(1).max(max);
export const optTxt=(max=190)=>z.union([z.string().trim().max(max),z.null()]).optional().transform(v=>v||null);
function dataHoraValida(valor:string){
 const m=/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(valor);
 if(!m)return false;
 const [ano,mes,dia,hora,minuto,segundo]=m.slice(1).map((x,i)=>x===undefined&&i===5?0:Number(x));
 if(ano<1000||mes<1||mes>12||dia<1||hora>23||minuto>59||segundo>59)return false;
 const d=new Date(0);d.setUTCFullYear(ano,mes-1,dia);d.setUTCHours(hora,minuto,segundo,0);
 return d.getUTCFullYear()===ano&&d.getUTCMonth()===mes-1&&d.getUTCDate()===dia;
}
function dataDiaValida(valor:string){
 const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);if(!m)return false;
 const ano=Number(m[1]),mes=Number(m[2]),dia=Number(m[3]);if(ano<1000||mes<1||mes>12||dia<1)return false;
 const d=new Date(0);d.setUTCFullYear(ano,mes-1,dia);d.setUTCHours(0,0,0,0);
 return d.getUTCFullYear()===ano&&d.getUTCMonth()===mes-1&&d.getUTCDate()===dia;
}
export const data = z.string().regex(/^\d{4}-\d{2}-\d{2}(T| )\d{2}:\d{2}(:\d{2})?$/,'Informe data e hora').refine(dataHoraValida,'Data ou hora inexistente').transform(v=>{const normalizada=v.replace('T',' ');return normalizada.length===16?`${normalizada}:00`:normalizada;});
export const dataOpt = z.union([data,z.literal(''),z.null()]).optional().transform(v=>v||null);
export const dataDia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/,'Informe uma data válida').refine(dataDiaValida,'Data inexistente');

// bcrypt usa no máximo 72 bytes. Rejeitamos senhas novas maiores para evitar
// que caracteres finais sejam ignorados silenciosamente durante a autenticação.
export const senhaSegura=z.string().min(12,'A senha precisa ter pelo menos 12 caracteres').max(256)
 .refine(v=>Buffer.byteLength(v,'utf8')<=72,'A senha não pode ultrapassar 72 bytes em UTF-8');

export function normalizarDocumento(_tipo:'PF'|'PJ',valor:string){
 return valor.trim().toUpperCase().replace(/[.\-/\s]/g,'');
}
function cpfValido(cpf:string){
 if(!/^\d{11}$/.test(cpf)||/^([0-9])\1{10}$/.test(cpf))return false;
 const digito=(base:string,pesoInicial:number)=>{
  let soma=0;for(let i=0;i<base.length;i++)soma+=Number(base[i])*(pesoInicial-i);
  const resto=(soma*10)%11;return resto===10?0:resto;
 };
 return digito(cpf.slice(0,9),10)===Number(cpf[9])&&digito(cpf.slice(0,10),11)===Number(cpf[10]);
}
function cnpjValido(cnpj:string){
 if(!/^[A-Z0-9]{12}\d{2}$/.test(cnpj)||/^([A-Z0-9])\1{11}\d{2}$/.test(cnpj))return false;
 const pesos1=[5,4,3,2,9,8,7,6,5,4,3,2],pesos2=[6,5,4,3,2,9,8,7,6,5,4,3,2];
 const digito=(base:string,pesos:number[])=>{
  const soma=[...base].reduce((total,ch,i)=>(total+(ch.charCodeAt(0)-48)*pesos[i]),0);
  const resto=soma%11;return String(resto<2?0:11-resto);
 };
 const primeiro=digito(cnpj.slice(0,12),pesos1);
 const segundo=digito(cnpj.slice(0,12)+primeiro,pesos2);
 return cnpj.slice(-2)===primeiro+segundo;
}
export function documentoValido(tipo:'PF'|'PJ',valor:string){
 const normalizado=normalizarDocumento(tipo,valor);
 return tipo==='PF'?cpfValido(normalizado):cnpjValido(normalizado);
}
export function asyncRoute(f:(req:Request,res:Response,next:NextFunction)=>Promise<unknown>) {return (req:Request,res:Response,next:NextFunction)=>{Promise.resolve(f(req,res,next)).catch(next)};}
export function office(req:Request){return sessao(req).escritorioId;}
export function numeroId(req:Request){return id.parse(req.params.id);}
export async function existe(table:'clientes'|'usuarios'|'processos', officeId:number, itemId:number|null):Promise<boolean>{
 if(itemId==null) return true;
 const condicao=table==='clientes'?' AND ativo=1':table==='usuarios'?" AND ativo=1 AND papel<>'CLIENTE'":'';
 const r=await rows(`SELECT id FROM ${table} WHERE escritorio_id=? AND id=?${condicao} LIMIT 1`,[officeId,itemId]);return !!r.length;
}
export function respostaInvalida(res:Response){return res.status(400).json({erro:'Referência inválida ou de outro escritório'});}
export async function auditar(req:Request,acao:string,entidade:string,entidadeId:number|null,detalhes:object={}){
 const s=sessao(req);await run('INSERT INTO auditoria(escritorio_id,usuario_id,acao,entidade,entidade_id,detalhes) VALUES (?,?,?,?,?,?)',[s.escritorioId,s.id,acao,entidade,entidadeId,JSON.stringify(detalhes)]);
}
export function termo(req:Request){return String(req.query.q||'').trim().slice(0,100);}
// Escapa curingas do LIKE (%, _) e a própria barra, para que a busca digitada pelo usuário seja literal.
// Erro de regra de negócio com status HTTP próprio (tratado no handler global).
export class RegraNegocioError extends Error{constructor(message:string,public status=409){super(message);}}
export function escapeLike(valor:string){return valor.replace(/[\\%_]/g,m=>'\\'+m);}
