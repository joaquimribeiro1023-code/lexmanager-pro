// Somente leitura. Nunca imprime credenciais ou dados de clientes.
import mysql from 'mysql2/promise';
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {arquivoAmbiente,backendDir,conexaoBanco} from './lib/ambiente.mjs';

const schema=JSON.parse(readFileSync(join(backendDir,'schema.json'),'utf8'));
let falhas=0;
console.log('DIAGNÓSTICO DO LEXMANAGER');
console.log('Arquivo de ambiente encontrado:',existsSync(arquivoAmbiente)?'SIM':'NÃO (variáveis do servidor continuam válidas)');
console.log('Ambiente:',process.env.NODE_ENV||'não definido');
if(existsSync(join(backendDir,'.env2')))console.log('AVISO: .env2 não é carregado por padrão; edite .env ou selecione DOTENV_CONFIG_PATH.');
const jwt=process.env.JWT_SECRET||'';
if(jwt.length<32||/COLE|COLOQUE|CHAVE_SEGURA|JWT_SECRET/i.test(jwt)){console.log('FALHA: configure JWT_SECRET.');falhas++;}
if(process.env.DB_USER==='root')console.log('AVISO: conta root no banco; use conta da aplicação com privilégios limitados.');
const email=Boolean(process.env.EMAIL_FROM&&(process.env.RESEND_API_KEY||(process.env.SMTP_HOST&&process.env.SMTP_USER&&process.env.SMTP_PASSWORD)));
console.log('Envio de e-mail:',email?'CONFIGURADO (entrega ainda precisa ser testada)':'NÃO CONFIGURADO');
console.log('Resumo diário:',process.env.NOTIFICACOES_ATIVAS==='false'?'DESLIGADO':email?'SOLICITADO':'DESATIVADO POR AUSÊNCIA DE E-MAIL');
let connection;
try{
  connection=await mysql.createConnection(conexaoBanco());
  console.log('MySQL: CONECTADO');
  const [cols]=await connection.query('SELECT TABLE_NAME,COLUMN_NAME,IS_NULLABLE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE()');
  const presentes=new Set(cols.map(c=>`${c.TABLE_NAME}.${c.COLUMN_NAME}`));
  const faltam=Object.entries(schema).flatMap(([table,names])=>names.filter(n=>!presentes.has(`${table}.${n}`)).map(n=>`${table}.${n}`));
  for(const item of faltam){console.log('FALTA NO ESQUEMA:',item);falhas++;}
  if(!faltam.length)console.log('Tabelas e colunas verificadas: OK');
  if(cols.find(c=>c.TABLE_NAME==='escritorios'&&c.COLUMN_NAME==='documento')?.IS_NULLABLE!=='YES'){console.log('FALHA: escritorios.documento precisa aceitar NULL.');falhas++;}
  if(presentes.has('planos.nome')){
    const [planos]=await connection.query("SELECT COUNT(*) AS total FROM planos WHERE nome='Individual' AND ativo=1");
    if(!Number(planos[0].total)){console.log('FALHA: plano Individual ativo ausente.');falhas++;}
  }
}catch(error){console.log('FALHA MYSQL:',error.code||'ERRO_DESCONHECIDO');falhas++;}
finally{if(connection)await connection.end();}
console.log(falhas?`RESULTADO: ${falhas} pendência(s). Faça backup e aplique as migrações indicadas no README.`:'RESULTADO: ESQUEMA VERIFICADO. Execute npm run prepublicacao antes da publicação.');
process.exitCode=falhas?1:0;
