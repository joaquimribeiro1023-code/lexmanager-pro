import type { Request, Response, NextFunction, RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import {rows} from '../config/database.js';

export type Papel = 'ADMIN'|'ADVOGADO'|'ESTAGIARIO'|'FINANCEIRO'|'SECRETARIA'|'CLIENTE';
export interface Sessao { id:number; escritorioId:number; nome:string; email:string; papel:Papel }
export interface AuthedRequest extends Request { sessao?: Sessao }
const secret = process.env.JWT_SECRET || '';
export const COOKIE_NAME = 'lex_sessao';
const production = process.env.NODE_ENV==='production';
export function sign(user:Sessao,versao:number): string {
  if(secret.length < 32) throw new Error('JWT_SECRET deve ter no mínimo 32 caracteres');
  return jwt.sign({sub:String(user.id),v:versao},secret,{expiresIn:'4h',issuer:'lexmanager',audience:'lexmanager-web'});
}
export function registrarSessao(res:Response,token:string){
 res.cookie(COOKIE_NAME,token,{httpOnly:true,secure:production,sameSite:'strict',path:'/',maxAge:4*60*60*1000});
}
export function limparSessao(res:Response){res.clearCookie(COOKIE_NAME,{httpOnly:true,secure:production,sameSite:'strict',path:'/'});}
// A leitura não acessa o banco: logout pode limpar cookies ausentes/expirados
// sem confundir indisponibilidade do MySQL com uma sessão inválida.
export function credenciaisSessao(req:Request):{usuarioId:number;versao:number}|null {
  const raw=req.headers.cookie?.split(';').map(s=>s.trim()).find(x=>x.startsWith(COOKIE_NAME+'='));
  const token=raw?.slice(COOKIE_NAME.length+1);
  if(!token)return null;
  try {
    const payload=jwt.verify(token,secret,{issuer:'lexmanager',audience:'lexmanager-web',algorithms:['HS256']}) as jwt.JwtPayload;
    const usuarioId=Number(payload.sub);
    if(!payload.sub||!Number.isSafeInteger(usuarioId)||usuarioId<1||!Number.isSafeInteger(payload.v)||payload.v<0)return null;
    return {usuarioId,versao:payload.v};
  }catch{return null;}
}
export const autenticar:RequestHandler = async (req:AuthedRequest,res:Response,next:NextFunction) => {
  const raw=req.headers.cookie?.split(';').map(s=>s.trim()).find(x=>x.startsWith(COOKIE_NAME+'='));
  const token=raw?.slice(COOKIE_NAME.length+1);
  if(!token) return void res.status(401).json({erro:'Autenticação necessária'});
  const credenciais=credenciaisSessao(req);
  if(!credenciais){
    return void res.status(401).json({erro:'Sessão expirada ou inválida'});
  }
  try {
    const u=await rows('SELECT id,escritorio_id,nome,email,papel,sessao_versao,email_verificado_em FROM usuarios WHERE id=? AND ativo=1 LIMIT 1',[credenciais.usuarioId]);
    if(!u.length||!u[0].email_verificado_em||credenciais.versao!==u[0].sessao_versao)
      return void res.status(401).json({erro:'Sessão revogada ou conta não confirmada'});
    req.sessao={id:u[0].id,escritorioId:u[0].escritorio_id,nome:u[0].nome,email:u[0].email,papel:u[0].papel};
    if(!['GET','HEAD','OPTIONS'].includes(req.method) &&
       !req.originalUrl.startsWith('/api/v1/auth/') &&
       // Favoritos do menu são preferência pessoal, não dado do escritório: não dependem da assinatura.
       !(req.method==='PUT' && req.originalUrl.split('?')[0]==='/api/v1/preferencias/favoritos') &&
       // Marcar avisos como lidos também é pessoal (e as automações já param sem assinatura).
       !(req.method==='POST' && req.originalUrl.split('?')[0]==='/api/v1/avisos/lidos') &&
       // Temporário, para testes: AUTOMACOES_IGNORAR_ASSINATURA=true libera a tela de automações sem assinatura em dia.
       !(process.env.AUTOMACOES_IGNORAR_ASSINATURA==='true' && req.originalUrl.startsWith('/api/v1/automacoes')) &&
       !(req.sessao.papel==='ADMIN' && ['/api/v1/cobranca/assinar','/api/v1/cobranca/sincronizar','/api/v1/cobranca/cancelar'].includes(req.originalUrl.split('?')[0]))){
      const a=await rows('SELECT status,data_fim FROM assinaturas WHERE escritorio_id=? ORDER BY id DESC LIMIT 1',[u[0].escritorio_id]);
      if(!a.length||['SUSPENSA','CANCELADA','ATRASADA'].includes(a[0].status)||a[0].data_fim&&new Date(a[0].data_fim)<new Date())
        return void res.status(402).json({erro:'Assinatura não habilitada para alterações. Entre em contato com o suporte.'});
    }
    next();
  } catch (error) {
    // Não mascarar indisponibilidade do MySQL como senha ou sessão inválida.
    next(error);
  }
};

export function permitir(...papeis:Papel[]):RequestHandler {
  return (req:AuthedRequest,res:Response,next:NextFunction)=>{
    if(!req.sessao || !papeis.includes(req.sessao.papel)) return void res.status(403).json({erro:'Sem permissão para esta ação'});
    next();
  };
}
export function sessao(req:Request): Sessao {return (req as AuthedRequest).sessao!;}
