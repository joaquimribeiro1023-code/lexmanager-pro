import fs from 'node:fs';
import {createInterface} from 'node:readline/promises';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import {backendDir} from './lib/ambiente.mjs';
import {configurarGmail} from './lib/gmail.mjs';
import {join} from 'node:path';

function senhaOculta(){
  const entrada=process.stdin;process.stdout.write('Senha de app do Google (entrada oculta): ');
  return new Promise((resolve,reject)=>{
    let valor='',concluido=false;
    const terminar=(erro)=>{if(concluido)return;concluido=true;entrada.removeListener('data',receber);entrada.setRawMode(false);entrada.pause();process.stdout.write('\n');erro?reject(erro):resolve(valor);};
    const receber=chunk=>{
      const texto=chunk.toString('utf8').replace(/\x1b\[(?:200|201)~/g,'');
      for(const ch of texto){if(ch==='\u0003'){terminar(Error('Configuração cancelada.'));return;}if(ch==='\r'||ch==='\n'){terminar();return;}if(ch==='\u007f'||ch==='\b')valor=valor.slice(0,-1);else if(/[a-zA-Z0-9 \t]/.test(ch))valor+=ch;}
    };
    entrada.setRawMode(true);entrada.resume();entrada.on('data',receber);
  });
}
try{
  if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error('Execute npm run email:configurar no terminal interativo do VS Code.');
  const dados=dotenv.parse(fs.readFileSync(join(backendDir,'.env')));
  console.log('Configuração assistida do Gmail. A senha não aparece na tela nem no histórico do terminal.');
  const argumentos=process.argv.slice(2);
  if(argumentos.length&&(argumentos.length!==2||argumentos[0]!=='--conta'))throw Error('Uso: npm run email ou npm run email -- --conta endereco@gmail.com');
  let email=argumentos.length?argumentos[1]:dados.SMTP_USER;
  if(!email){
    const leitor=createInterface({input:process.stdin,output:process.stdout});
    try{email=(await leitor.question('E-mail da conta Google remetente (não digite a senha aqui): ')).trim();}
    finally{leitor.close();}
  }
  email=String(email).trim().toLowerCase();
  if(!/^[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email))throw Error('Informe um endereço de e-mail válido para a conta remetente. A senha só é solicitada no campo oculto seguinte.');
  console.log('Conta remetente: '+email);
  console.log('Agora cole somente a senha de app do Google e pressione Enter. Os caracteres não aparecerão.');
  const senha=await senhaOculta();
  console.log('Testando conexão e autenticação antes de salvar...');
  await configurarGmail({raiz:backendDir,email,senha,verificar:async config=>{const transporte=nodemailer.createTransport(config);try{await transporte.verify();}finally{transporte.close();}}});
  console.log('OK: o Gmail aceitou a conta e a senha de app. Configuração salva em backend/.env.');
  console.log('Reinicie npm run dev e clique em Reenviar confirmação. Nenhuma mensagem foi enviada pelo configurador.');
}catch(error){
  const dicas={EAUTH:'O Gmail recusou essa combinação de conta e senha de app. Confira a conta Google e gere uma nova senha de app nela.',EDNS:'Falha de DNS. Confira a conexão com a internet.',ETIMEDOUT:'O Gmail não respondeu no prazo.',ESOCKET:'Falha de conexão segura com o Gmail.',ECONNECTION:'Não foi possível conectar ao Gmail.'};
  console.error('CONFIGURAÇÃO:',error.code?(dicas[error.code]||'O provedor recusou a conexão.'):error.message);
  if(error.code)console.error('Código:',String(error.code).replace(/[^A-Z_]/g,''));
  console.error('Uma falha de autenticação não substitui a configuração anterior. Não envie sua senha pelo chat.');
  process.exitCode=1;
}
