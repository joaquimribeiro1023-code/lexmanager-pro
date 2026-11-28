// Ferramenta LOCAL do operador SaaS. Não usar como endpoint público.
import { conexaoBanco } from './lib/ambiente.mjs';
import mysql from 'mysql2/promise';
import { verify } from 'node:crypto';
const [nome,preco]=process.argv.slice(2);
const numero=Number(String(preco||'').replace(',','.'));
if(!nome||!Number.isFinite(numero)||numero<1||numero>99999.99 || !/^\d+(?:[.,]\d{1,2})?$/.test(preco||'')){
 console.error('Uso: node scripts/configurar-precos.mjs "Profissional" 99.90');process.exit(1);
}
const conexao=await mysql.createConnection(conexaoBanco());
try{
 const [ret]=await conexao.execute('UPDATE planos SET preco_mensal=? WHERE nome=? AND ativo=1',[numero.toFixed(2),nome]);
 if(!ret.affectedRows){console.error('Plano ativo não localizado:',nome);process.exitCode=1;}
 else console.log(`Preço mensal cadastrado para o plano ${nome}. A mudança NÃO altera assinaturas já autorizadas no Mercado Pago.`);
}finally{await conexao.end();}
