import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

function substituir(texto,chave,valor){
  const regex=new RegExp('^[ \\t]*(?:export[ \\t]+)?'+chave+'[ \\t]*=.*$','gm');
  const eol=texto.includes('\r\n')?'\r\n':'\n';
  return regex.test(texto)?texto.replace(regex,()=>chave+'='+valor):texto+(texto.endsWith('\n')?'':eol)+chave+'='+valor+eol;
}
function gravar(file,valor,anterior){
  if(fs.lstatSync(file).isSymbolicLink())throw Error('O arquivo de configuração não pode ser um link.');
  if(fs.readFileSync(file,'utf8')!==anterior)throw Error('O arquivo foi alterado durante a configuração. Execute novamente para preservar as alterações.');
  const tmp=path.join(path.dirname(file),'.env.alteracao-'+randomUUID());
  try{fs.writeFileSync(tmp,valor,{flag:'wx',mode:0o600});fs.renameSync(tmp,file);}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
}
export function limparSenhaDoModelo(raiz){
  const file=path.join(raiz,'.env.example');if(!fs.existsSync(file))return;
  const original=fs.readFileSync(file,'utf8');
  let modelo=substituir(original,'SMTP_PASSWORD','');
  if(!modelo.includes('ARQUIVO MODELO'))modelo='# ARQUIVO MODELO: a aplicação lê backend/.env. Não salve senhas neste arquivo.\n'+modelo;
  if(modelo!==original)gravar(file,modelo,original);
}
export async function configurarGmail({raiz,email,senha,verificar}){
  const conta=String(email||'').trim().toLowerCase(),segredo=String(senha||'').replace(/\s/g,'');
  if(!/^[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(conta))throw Error('Informe o e-mail da conta Google que gerou a senha de app.');
  if(!/^[a-zA-Z0-9]{16}$/.test(segredo))throw Error('A senha de app precisa ter 16 caracteres. Não use a senha comum do Google.');
  const file=path.join(raiz,'.env');
  if(!fs.existsSync(file)||fs.lstatSync(file).isSymbolicLink())throw Error('O arquivo backend/.env precisa existir e não pode ser um link.');
  const original=fs.readFileSync(file,'utf8');
  await verificar({host:'smtp.gmail.com',port:465,secure:true,auth:{user:conta,pass:segredo},connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000});
  let novo=original;
  for(const [chave,valor]of Object.entries({EMAIL_FROM:`"LexManager <${conta}>"`,SMTP_HOST:'smtp.gmail.com',SMTP_PORT:'465',SMTP_USER:conta,SMTP_PASSWORD:segredo,SMTP_PASSWORD_FILE:''}))novo=substituir(novo,chave,valor);
  gravar(file,novo,original);
  limparSenhaDoModelo(raiz);
}
