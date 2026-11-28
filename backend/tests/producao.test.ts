import test from 'node:test';
import assert from 'node:assert/strict';
import {problemasAmbiente,origemPublica,armazenamentoPrivado,backendDir,limiteFuncionariosAtivo,diagnosticarEnderecoPublico,campoAvisoEndereco} from '../src/config/ambiente.js';
import {join} from 'node:path';
import {preencherDocumentoLegal, problemasDocumentosLegais} from '../src/services/documentosLegais.js';

const producao = {NODE_ENV:'production', PORT:'3001', JWT_SECRET:'a'.repeat(64), APP_PUBLIC_URL:'https://lex.example.org',
  DB_USER:'lexmanager_app', DB_PASSWORD:'senha-de-teste', DB_NAME:'lexmanager_express', EMAIL_FROM:'Lex <email@example.org>',
  RESEND_API_KEY:'somente-teste', CLAMSCAN_PATH:'/usr/bin/clamscan', MFA_ENCRYPTION_KEY:'b'.repeat(64), DEV_AUTO_VERIFY_EMAIL:'false'};
test('produção recusa configuração local e URL com credenciais ou caminho', () => {
  assert.deepEqual(problemasAmbiente(producao), []);
  assert.ok(problemasAmbiente({...producao, DB_USER:'root'}).some(e => e.includes('DB_USER')));
  for (const url of ['http://localhost:3001','https://usuario:senha@site.com','https://site.com/app','https://']) {
    assert.ok(problemasAmbiente({...producao, APP_PUBLIC_URL:url}).some(e => e.includes('APP_PUBLIC_URL')));
  }
  assert.ok(problemasAmbiente({...producao, DEV_AUTO_VERIFY_EMAIL:'true'}).some(e => e.includes('DEV_AUTO')));
  assert.ok(problemasAmbiente({...producao, CADASTRO_ESCRITORIO_SEM_EMAIL:'true'}).some(e => e.includes('CADASTRO_ESCRITORIO_SEM_EMAIL')));
  assert.ok(problemasAmbiente({...producao, NODE_ENV:'prod'}).some(e=>e.includes('NODE_ENV')));
  assert.equal(origemPublica({APP_PUBLIC_URL:'https://EXAMPLE.com:443/'}),'https://example.com');
  assert.equal(armazenamentoPrivado(join(backendDir,'../frontend/privado')),false);
  assert.equal(armazenamentoPrivado(join(backendDir,'arquivos_privados')),true);
});
test('endereço dos convites: avisa quando o link só abre neste computador ou na rede local', () => {
  const tipo = (url?: string, PORT = '3001') => diagnosticarEnderecoPublico({...(url ? {APP_PUBLIC_URL: url} : {}), PORT}).tipo;
  // Só abre neste computador.
  for (const url of ['http://localhost:3001','http://127.0.0.1:3001','http://127.8.9.10','http://[::1]:3001','http://app.localhost','https://localhost','http://0.0.0.0:3001']) assert.equal(tipo(url), 'LOCAL', url);
  assert.equal(tipo(undefined), 'LOCAL', 'sem APP_PUBLIC_URL o servidor usa localhost');
  // Só abre no mesmo Wi-Fi/rede.
  for (const url of ['http://192.168.0.121:3001','http://192.168.255.1','http://10.0.0.5','http://10.255.255.255','http://172.16.0.1','http://172.31.255.254',
    'http://169.254.10.10','http://100.64.0.1','http://100.127.255.255','http://[fd12:3456::1]:3001','http://[fe80::1]','http://meu-pc:3001','http://escritorio.local','http://servidor.lan','https://192.168.0.5'])
    assert.equal(tipo(url), 'REDE_PRIVADA', url);
  // Vizinhos das faixas privadas são endereços públicos: sem HTTPS recebem outro aviso.
  for (const url of ['http://172.15.0.1','http://172.32.0.1','http://100.63.0.1','http://100.128.0.1','http://192.169.0.1','http://11.0.0.1','http://app.exemplo.com.br']) assert.equal(tipo(url), 'SEM_HTTPS', url);
  // Público e seguro: sem aviso.
  for (const url of ['https://app.exemplo.com.br','https://lex.example.org:8443','https://8.8.8.8']) {
    const d = diagnosticarEnderecoPublico({APP_PUBLIC_URL: url});
    assert.equal(d.tipo, 'PUBLICO', url);assert.equal(d.aviso, undefined);
    assert.deepEqual(campoAvisoEndereco({APP_PUBLIC_URL: url}), {});
  }
  // O texto cita o endereço real e orienta a corrigir.
  const rede = diagnosticarEnderecoPublico({APP_PUBLIC_URL: 'http://192.168.0.121:3001'});
  assert.equal(rede.origem, 'http://192.168.0.121:3001');
  assert.ok(rede.aviso!.includes('http://192.168.0.121:3001') && rede.aviso!.includes('mesmo Wi-Fi') && rede.aviso!.includes('APP_PUBLIC_URL'));
  assert.ok(diagnosticarEnderecoPublico({APP_PUBLIC_URL: 'http://localhost:3001'}).aviso!.includes('só abre neste computador'));
  assert.ok(diagnosticarEnderecoPublico({APP_PUBLIC_URL: 'http://app.exemplo.com.br'}).aviso!.includes('sem HTTPS'));
  assert.deepEqual(campoAvisoEndereco({APP_PUBLIC_URL: 'http://192.168.0.121:3001'}), {avisoEndereco: rede.aviso});
  // URL inválida não derruba o diagnóstico: problemasAmbiente já recusa a inicialização.
  assert.equal(diagnosticarEnderecoPublico({APP_PUBLIC_URL: 'https://'}).tipo, 'PUBLICO');
});
test('documento público escapa HTML e preserva campos ainda não configurados', () => {
  const html='<p><mark class="preencher">[RAZÃO SOCIAL OU NOME DO OPERADOR]</mark> <mark class="preencher">[CPF/CNPJ]</mark></p>';
  const result=preencherDocumentoLegal(html,{OPERADOR_NOME:'A&B <script>alert(1)</script>'});
  assert.ok(result.includes('A&amp;B &lt;script&gt;'));
  assert.ok(!result.includes('<script>'));
  assert.ok(result.includes('[CPF/CNPJ]'));
  assert.equal(preencherDocumentoLegal('Versão [VERSAO_TERMOS]',{}),'Versão 1.1');
  assert.equal(preencherDocumentoLegal('Versão [VERSAO_TERMOS]',{TERMOS_VERSAO:'2.0'}),'Versão 2.0');
  assert.ok(problemasDocumentosLegais({}).length >= 7);
});

test('suspensão de funcionários exige opção explícita e nunca libera limite em produção',()=>{
  assert.equal(limiteFuncionariosAtivo({NODE_ENV:'development'}),true);
  assert.equal(limiteFuncionariosAtivo({NODE_ENV:'development',LIMITE_FUNCIONARIOS_ATIVO:'false'}),false);
  assert.equal(limiteFuncionariosAtivo({NODE_ENV:'test',LIMITE_FUNCIONARIOS_ATIVO:'false'}),false);
  assert.equal(limiteFuncionariosAtivo({LIMITE_FUNCIONARIOS_ATIVO:'false'}),true);
  assert.equal(limiteFuncionariosAtivo({NODE_ENV:'production',LIMITE_FUNCIONARIOS_ATIVO:'false'}),true);
  assert.equal(limiteFuncionariosAtivo({NODE_ENV:'development',LIMITE_FUNCIONARIOS_ATIVO:'true'}),true);
  assert.ok(problemasAmbiente({...producao,LIMITE_FUNCIONARIOS_ATIVO:'false'}).some(erro=>erro.includes('LIMITE_FUNCIONARIOS_ATIVO')));
});
