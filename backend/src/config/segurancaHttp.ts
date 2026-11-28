import helmet from 'helmet';

// Desenvolvimento e testes podem servir HTTP dentro da rede local. Forçar
// HTTPS nesses ambientes quebra o acesso por IP e pode afetar o Safari.
// Fora deles, mantemos os cabeçalhos HTTPS de produção.
export function segurancaHttp(env:NodeJS.ProcessEnv=process.env){
 const desenvolvimento=['development','test'].includes(env.NODE_ENV||'');
 return helmet({
  strictTransportSecurity:desenvolvimento?false:undefined,
  contentSecurityPolicy:{directives:{
   defaultSrc:["'self'"],
   scriptSrc:["'self'"],
   styleSrc:["'self'","'unsafe-inline'"],
   fontSrc:["'self'"],
   imgSrc:["'self'",'data:'],
   connectSrc:["'self'"],
   objectSrc:["'none'"],
   baseUri:["'none'"],
   formAction:["'self'"],
   frameAncestors:["'none'"],
   upgradeInsecureRequests:desenvolvimento?null:[]
  }}
 });
}
