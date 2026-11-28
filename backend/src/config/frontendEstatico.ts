import express,{Router,type Response} from 'express';
import compression from 'compression';
import {extname} from 'node:path';
import {constants} from 'node:zlib';

// Montar somente depois das APIs e dos documentos legais renderizados. Dados
// autenticados e arquivos privados não passam por este middleware.
export function frontendEstatico(diretorio:string){
 const router=Router();
 router.use(compression({
  threshold:1024,
  level:4,
  brotli:{params:{[constants.BROTLI_PARAM_QUALITY]:4}},
  filter:(req,res)=>{
   // Esses formatos de fonte já são compactados. Evita gastar CPU para
   // recodificá-los mesmo se uma versão da tabela de MIME os considerar texto.
   if(/\.(?:woff2?|ttf|otf)$/i.test(req.path))return false;
   return compression.filter(req,res);
  }
 }));
 router.use(express.static(diretorio,{
  extensions:['html'],index:'index.html',maxAge:0,immutable:false,
  setHeaders:(res,arquivo)=>{
   const extensao=extname(arquivo).toLowerCase();
   if(extensao==='.woff2')res.setHeader('Cache-Control','public, max-age=86400');
   // O 304 do express.static remove Content-Type antes de a compressão decidir
   // seu filtro. Preserve a negociação também nas respostas de revalidação.
   if(['.html','.htm','.css','.js','.mjs','.json','.svg','.xml','.txt'].includes(extensao)){
    (res as Response).vary('Accept-Encoding');
   }
  }
 }));
 return router;
}
