import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {verificarRepositorio} from '../scripts/verificar-repositorio.mjs';

function fixture(t){
 const raiz=fs.mkdtempSync(path.join(tmpdir(),'lex-repositorio-'));
 t.after(()=>{
  const relativa=path.relative(tmpdir(),raiz);
  if(relativa&&!relativa.startsWith('..')&&!path.isAbsolute(relativa)&&path.basename(raiz).startsWith('lex-repositorio-'))fs.rmSync(raiz,{recursive:true,force:true});
 });
 const gravar=(nome,texto)=>{const arquivo=path.join(raiz,nome);fs.mkdirSync(path.dirname(arquivo),{recursive:true});fs.writeFileSync(arquivo,texto);};
 return {raiz,gravar};
}

test('verificação recusa senha no modelo e coincidência em documentação sem imprimir o segredo',t=>{
 const {raiz,gravar}=fixture(t),segredo=['smtp','apenas','fixture','2026'].join('-');
 gravar('backend/.env','SMTP_PASSWORD='+segredo+'\n');
 gravar('backend/.env.example','SMTP_PASSWORD='+segredo+'\n');
 gravar('docs/guia.md','Credencial copiada por engano: '+segredo);
 const resultado=verificarRepositorio({raiz,arquivos:['backend/.env.example','docs/guia.md']});
 assert.ok(resultado.problemas.some(p=>p.arquivo==='backend/.env.example'&&p.campo==='SMTP_PASSWORD'));
 assert.ok(resultado.problemas.some(p=>p.arquivo==='docs/guia.md'&&p.motivo.includes('ambiente local')));
 assert.ok(!JSON.stringify(resultado).includes(segredo));
});

test('arquivo privado já versionado é recusado mesmo que o gitignore tenha sido adicionado depois',t=>{
 const {raiz,gravar}=fixture(t);
 gravar('backend/.env','SMTP_PASSWORD=\n');
 gravar('.gitignore','**/.env*\n!**/.env.example\n');
 const resultado=verificarRepositorio({raiz,arquivos:['backend/.env']});
 assert.equal(resultado.problemas.length,1);
 assert.match(resultado.problemas[0].motivo,/privado/);
});

test('triagem preserva modelos vazios e ignora ambiente, documentos e builds locais',t=>{
 const {raiz,gravar}=fixture(t);
 gravar('backend/.env','SMTP_PASSWORD=local-interno-fixture\n');
 gravar('backend/.env2','SMTP_PASSWORD=local-interno-fixture\n');
 gravar('backend/.envextra','JWT_SECRET=local-interno-fixture\n');
 gravar('backend/.env.example','SMTP_PASSWORD=\nJWT_SECRET=\nDB_PASSWORD=\nSMTP_PASSWORD_FILE=\n');
 gravar('deploy/production.env.example','MP_ACCESS_TOKEN=\nMP_WEBHOOK_SECRET=\n');
 gravar('backend/arquivos_privados/documento.txt','local-interno-fixture');
 gravar('backend/dist/server.js','local-interno-fixture');
 gravar('README.md','# Projeto de teste\n');
 const resultado=verificarRepositorio({raiz});
 assert.equal(resultado.problemas.length,0);
 assert.equal(resultado.arquivosVerificados,3);
});

test('chave privada e token de provedor são identificados apenas por tipo e caminho',t=>{
 const {raiz,gravar}=fixture(t);
 const chave=['-----BEGIN ','RSA PRIVATE KEY-----'].join('');
 const token=['ghp_','x'.repeat(40)].join('');
 gravar('config.txt',chave+'\n'+token);
 const resultado=verificarRepositorio({raiz,arquivos:['config.txt']});
 assert.deepEqual(resultado.problemas.map(p=>p.motivo),['Chave privada','Token GitHub']);
 assert.ok(!JSON.stringify(resultado).includes(token));
 assert.ok(!JSON.stringify(resultado).includes(chave));
});

test('Git inclui ambiente já rastreado apesar da regra de exclusão',t=>{
 const git=spawnSync('git',['--version'],{encoding:'utf8',windowsHide:true});
 if(git.status!==0){t.skip('Git não está disponível no ambiente local; o caso executa no CI.');return;}
 const {raiz,gravar}=fixture(t);
 const executar=(...args)=>{const r=spawnSync('git',args,{cwd:raiz,encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);};
 executar('init','--quiet');gravar('backend/.env','SMTP_PASSWORD=\n');executar('add','backend/.env');
 gravar('.gitignore','**/.env*\n!**/.env.example\n');gravar('backend/.env.example','SMTP_PASSWORD=\n');
 const resultado=verificarRepositorio({raiz});
 assert.match(resultado.origem,/Git/);
 assert.ok(resultado.problemas.some(p=>p.arquivo==='backend/.env'));
});

test('limpar o arquivo local sem atualizar o índice não esconde a senha preparada no commit',t=>{
 const git=spawnSync('git',['--version'],{encoding:'utf8',windowsHide:true});
 if(git.status!==0){t.skip('Git não está disponível no ambiente local; o caso executa no CI.');return;}
 const {raiz,gravar}=fixture(t);
 const executar=(...args)=>{const r=spawnSync('git',args,{cwd:raiz,encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);};
 executar('init','--quiet');gravar('backend/.env.example','SMTP_PASSWORD=sintetico-preparado-no-indice\n');executar('add','backend/.env.example');
 gravar('backend/.env.example','SMTP_PASSWORD=\n');
 const resultado=verificarRepositorio({raiz});
 assert.ok(resultado.problemas.some(p=>p.arquivo==='backend/.env.example'&&p.campo==='SMTP_PASSWORD'&&p.origem==='índice Git'));
 assert.ok(!JSON.stringify(resultado).includes('sintetico-preparado-no-indice'));
});
