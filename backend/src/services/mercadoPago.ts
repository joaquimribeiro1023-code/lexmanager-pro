import {createHmac,timingSafeEqual} from 'node:crypto';

const ENDPOINT='https://api.mercadopago.com';
export function mpConfigurado(){return Boolean(process.env.MP_ACCESS_TOKEN && process.env.MP_WEBHOOK_SECRET && process.env.APP_PUBLIC_URL?.startsWith('https://'));}
export class MercadoPagoErro extends Error {
  constructor(public readonly statusCode:number) { super(`Mercado Pago recusou a operação (${statusCode}). Verifique as credenciais e as condições do plano.`); }
  get criacaoRecusada(){return [400,401,403,404,422].includes(this.statusCode);}
}
export function rotaMercadoPagoValida(path:string) {
  if(/^\/(preapproval(?:\/[-\w]{1,128})?|authorized_payments\/\d{1,25})$/.test(path))return true;
  if(!path.startsWith('/')||path.includes('#'))return false;
  const url=new URL(path,ENDPOINT);
  if(url.origin!==ENDPOINT)return false;
  const keys=[...url.searchParams.keys()];
  if(new Set(keys).size!==keys.length)return false;
  if(url.pathname==='/authorized_payments/search'){
    if(!/^[-\w]{1,128}$/.test(url.searchParams.get('preapproval_id')||''))return false;
    if(keys.some(k=>!['preapproval_id','offset','limit'].includes(k)))return false;
  }else if(url.pathname==='/preapproval/search'){
    const email=url.searchParams.get('payer_email')||'';
    if(!email||email.length>191||/[\r\n]/.test(email))return false;
    if(keys.some(k=>!['payer_email','offset','limit'].includes(k)))return false;
  }else return false;
  return (!url.searchParams.has('offset')||/^\d{1,6}$/.test(url.searchParams.get('offset')!))&&
    (!url.searchParams.has('limit')||/^(?:[1-9]|[1-9]\d|100)$/.test(url.searchParams.get('limit')!));
}
export async function mpApi(path:string,init:RequestInit={}) {
  if(!process.env.MP_ACCESS_TOKEN)throw new Error('MP_ACCESS_TOKEN não configurado');
  if(!rotaMercadoPagoValida(path))throw new Error('Rota Mercado Pago não autorizada');
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),12000);
  try{
    const res=await fetch(ENDPOINT+path,{...init,signal:ctl.signal,headers:{Authorization:`Bearer ${process.env.MP_ACCESS_TOKEN}`,'Content-Type':'application/json',...(init.headers||{})}});
    if(!res.ok)throw new MercadoPagoErro(res.status);
    return await res.json() as any;
  }finally{clearTimeout(timer);}
}
export function verificarAssinaturaWebhook(xSignature:string,requestId:string,dataId:string,segredo:string,agora=Date.now()) {
  if(!segredo||!requestId||!/^[-\w]{1,128}$/.test(dataId))return false;
  const pares=Object.fromEntries(xSignature.split(',').map(v=>v.trim().split('=').map(s=>s.trim())));
  if(!/^\d{10,13}$/.test(pares.ts||'')||!/^[0-9a-f]{64}$/i.test(pares.v1||''))return false;
  const when=Number(pares.ts)*(pares.ts.length===10?1000:1);
  if(Math.abs(agora-when)>5*60*1000)return false;
  // Manifesto oficial Mercado Pago para assinatura de Webhooks.
  const manifesto=`id:${dataId.toLowerCase()};request-id:${requestId};ts:${pares.ts};`;
  const esperado=createHmac('sha256',segredo).update(manifesto).digest();
  const recebido=Buffer.from(pares.v1,'hex');
  return recebido.length===esperado.length && timingSafeEqual(recebido,esperado);
}
