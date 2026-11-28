import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import tls from 'node:tls';
import { randomBytes } from 'node:crypto';
import {certificadoLocal} from './helpers/tls-fixture.mjs';
import { enviarConfirmacao, enviarRecuperacaoSenha, enviarConviteCliente, enviarTexto } from '../dist/services/email.js';

// SMTP local mínimo para exercitar o nodemailer real. Conteúdo, autenticação e
// tokens ficam somente na memória; não há transcript, arquivos ou DNS externo.
async function smtpLocal({starttls=true}={}) {
  const identidade=starttls?certificadoLocal():null;
  const contexto=identidade?tls.createSecureContext(identidade):null;
  const sockets = new Set(), messages = [], failures = [];
  let rejeitarProxima = false, rejeitadas = 0, autenticacoes = 0, fechamento = null;
  let rejeitarAutenticacao = false, autenticacoesRecusadas = 0, rejeitarDestinatario = false, destinatariosRecusados = 0, iniciosData = 0;
  const credenciais = { user: 'usuario-fixture', pass: 'senha-fixture-smtp' };
  const server = net.createServer(socket => {
    sockets.add(socket);
    socket.setTimeout(5000, () => socket.destroy());
    socket.once('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    let canal=socket,buffer = '', auth = '', user = '', authenticated = false, data = null, from = '', recipients = [];
    const reply = text => { if (!canal.destroyed) canal.write(text + '\r\n'); };
    function autenticar(username, password) {
      authenticated = !rejeitarAutenticacao && username === credenciais.user && password === credenciais.pass;
      auth = '';
      if (authenticated) { autenticacoes++; reply('235 2.7.0 Authentication successful'); }
      else { autenticacoesRecusadas++; reply('535 5.7.8 Authentication refused'); }
    }
    function linha(line) {
      if (data) {
        if (line === '.') {
          if (rejeitarProxima) {
            rejeitarProxima = false; rejeitadas++;
            reply('554 5.0.0 Fixture refused message');
          } else {
            messages.push({ from, recipients: [...recipients], raw: data.join('\r\n'), seguro:Boolean(canal.encrypted) });
            reply('250 2.0.0 Fixture accepted message');
          }
          data = null; from = ''; recipients = [];
        } else data.push(line.startsWith('..') ? line.slice(1) : line);
        return;
      }
      if (auth === 'plain') {
        const parts = Buffer.from(line, 'base64').toString('utf8').split('\0');
        autenticar(parts[1], parts[2]); return;
      }
      if (auth === 'user') { user = Buffer.from(line, 'base64').toString('utf8'); auth = 'pass'; reply('334 UGFzc3dvcmQ6'); return; }
      if (auth === 'pass') { autenticar(user, Buffer.from(line, 'base64').toString('utf8')); return; }
      const command = line.split(' ', 1)[0].toUpperCase();
      if (command === 'EHLO' || command === 'HELO') {
        reply(['250-fixture.invalid',...(starttls&&!canal.encrypted?['250-STARTTLS']:[]),'250-AUTH PLAIN LOGIN','250 SIZE 1048576'].join('\r\n'));return;
      }
      if(command==='STARTTLS'){
        if(!contexto||canal.encrypted){reply('502 5.5.1 STARTTLS unavailable');return;}
        reply('220 2.0.0 Ready for TLS');
        canal.removeListener('data',receber);buffer='';
        canal=new tls.TLSSocket(socket,{isServer:true,secureContext:contexto});
        sockets.add(canal);const seguro=canal;
        seguro.once('close',()=>sockets.delete(seguro));seguro.on('error',()=>{});
        seguro.on('data',receber);return;
      }
      if (command === 'AUTH') {
        if(!canal.encrypted){failures.push('auth-sem-tls');reply('530 5.7.0 TLS required');return;}
        const [, method, initial] = line.split(' ');
        if (method?.toUpperCase() === 'PLAIN') {
          auth = 'plain';
          if (initial) linha(initial); else reply('334 ');
        } else if (method?.toUpperCase() === 'LOGIN') { auth = 'user'; reply('334 VXNlcm5hbWU6'); }
        else reply('504 5.5.4 Authentication method unavailable');
        return;
      }
      if (command === 'QUIT') { reply('221 2.0.0 Bye'); canal.end(); return; }
      if (command === 'NOOP') { reply('250 2.0.0 OK'); return; }
      if (command === 'RSET') { from = ''; recipients = []; reply('250 2.0.0 Reset'); return; }
      if (!authenticated) { reply('530 5.7.0 Authentication required'); return; }
      if (command === 'MAIL') {
        from = /<([^>]+)>/.exec(line)?.[1] || '';
        recipients = [];
        reply(from.endsWith('.invalid') ? '250 2.1.0 Sender accepted' : '550 5.1.0 Only fixture addresses allowed');
        return;
      }
      if (command === 'RCPT') {
        const address = /<([^>]+)>/.exec(line)?.[1] || '';
        if (rejeitarDestinatario) { destinatariosRecusados++; reply('550 5.1.1 Fixture recipient refused'); }
        else if (address.endsWith('.invalid')) { recipients.push(address); reply('250 2.1.5 Recipient accepted'); }
        else reply('550 5.1.0 Only fixture addresses allowed');
        return;
      }
      if (command === 'DATA' && from && recipients.length) { iniciosData++; data = []; reply('354 End with a single dot'); return; }
      failures.push('comando-smtp-inesperado');
      reply('500 5.5.1 Command unavailable');
    }
    function receber(chunk) {
      buffer += chunk.toString('utf8');
      if (buffer.length > 1024 * 1024) { failures.push('limite-smtp'); socket.destroy(); return; }
      let end;
      while ((end = buffer.indexOf('\r\n')) !== -1) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        try { linha(line); }
        catch { failures.push('protocolo-smtp'); socket.destroy(); return; }
      }
    }
    socket.on('data', receber);
    reply('220 fixture.invalid ESMTP local fixture');
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    port: server.address().port, messages, failures, credenciais,ca:identidade?.cert,
    get autenticacoes() { return autenticacoes; },
    get rejeitadas() { return rejeitadas; },
    get autenticacoesRecusadas() { return autenticacoesRecusadas; },
    get destinatariosRecusados() { return destinatariosRecusados; },
    get iniciosData() { return iniciosData; },
    rejeitarProxima() { rejeitarProxima = true; },
    rejeitarAutenticacao(value) { rejeitarAutenticacao = value; },
    rejeitarDestinatario(value) { rejeitarDestinatario = value; },
    async close() {
      if (fechamento) return fechamento;
      for (const socket of sockets) socket.destroy();
      fechamento = server.listening ? new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())) : Promise.resolve();
      return fechamento;
    }
  };
}

function quotedPrintable(value) {
  return Buffer.from(value.replace(/=\r?\n/g, '').replace(/=([a-f\d]{2})/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16))), 'latin1').toString('utf8');
}
function mensagem(message) {
  const split = message.raw.indexOf('\r\n\r\n');
  assert.ok(split > 0, 'O SMTP deve receber cabeçalhos e corpo separados.');
  const headers = Object.fromEntries(message.raw.slice(0, split).replace(/\r\n[ \t]+/g, ' ').split('\r\n').map(line => {
    const separator = line.indexOf(':');
    return [line.slice(0, separator).toLowerCase(), line.slice(separator + 1).trim()];
  }));
  const body = message.raw.slice(split + 4);
  const encoding = headers['content-transfer-encoding']?.toLowerCase();
  const text = encoding === 'quoted-printable' ? quotedPrintable(body) : encoding === 'base64' ? Buffer.from(body, 'base64').toString('utf8') : body;
  const subject = (headers.subject || '').replace(/=\?utf-8\?([bq])\?([^?]*)\?=/gi, (_, mode, value) =>
    mode.toLowerCase() === 'b' ? Buffer.from(value, 'base64').toString('utf8') : quotedPrintable(value.replace(/_/g, ' ')));
  return { ...message, text, subject, headers };
}

test('envio de e-mail usa SMTP local real sem expor links privados ou mascarar recusa', { timeout: 20000 }, async t => {
  const smtp = await smtpLocal();
  const casAnteriores=tls.getCACertificates('default');
  tls.setDefaultCACertificates([...casAnteriores,smtp.ca]);
  const publico = 'https://lexmanager.example.invalid';
  const ambiente = { NODE_ENV: 'production', APP_PUBLIC_URL: publico + '/', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.port),
    SMTP_USER: smtp.credenciais.user, SMTP_PASSWORD: smtp.credenciais.pass, EMAIL_FROM: 'LexManager Teste <origem@lexmanager.invalid>', RESEND_API_KEY: '' };
  const anteriores = Object.fromEntries(Object.keys(ambiente).map(key => [key, process.env[key]]));
  Object.assign(process.env, ambiente);
  const aoAbortar = () => { void smtp.close().catch(() => {}); };
  t.signal.addEventListener('abort', aoAbortar, { once: true });
  function ultima(destinatario) {
    const message = mensagem(smtp.messages.at(-1));
    assert.ok(message.from === 'origem@lexmanager.invalid', 'O envelope deve usar o remetente configurado.');
    assert.ok(message.recipients.length === 1 && message.recipients[0] === destinatario, 'O envelope deve usar somente o destinatário de teste.');
    assert.ok(message.headers['content-type'].startsWith('text/plain'), 'As mensagens devem chegar como texto.');
    assert.ok(message.seguro,'A mensagem deve ser recebida somente depois de STARTTLS com certificado validado.');
    return message;
  }
  function conferirLink(text, pathname, token, fragment = false) {
    const encontrada = text.match(/https:\/\/[^\s]+/)?.[0];
    assert.ok(encontrada, 'O corpo SMTP deve conter o link de acesso.');
    const url = new URL(encontrada);
    assert.ok(url.origin === publico, 'O link deve usar APP_PUBLIC_URL.');
    assert.ok(url.pathname === pathname, 'O link deve apontar à página correta.');
    const params = fragment ? new URLSearchParams(url.hash.slice(1)) : url.searchParams;
    assert.ok(params.get('token') === token, 'O link deve preservar o token sem registrá-lo em saída.');
    if (fragment) assert.ok(!url.search, 'A recuperação deve transportar o token no fragmento.');
  }
  try {
    await t.test('confirmação recebe remetente, assunto, link público e validade de 24 horas', async () => {
      const token = randomBytes(32).toString('hex');
      const resultado = await enviarConfirmacao('confirmacao@destinatario.invalid', token);
      assert.ok(resultado === undefined, 'Com SMTP ativo o link privado não deve ser devolvido ao chamador.');
      const message = ultima('confirmacao@destinatario.invalid');
      assert.ok(message.subject.includes('Confirme seu acesso ao LexManager'), 'O assunto de confirmação deve ser preservado.');
      assert.ok(message.text.includes('24 horas'), 'A confirmação deve informar sua validade.');
      conferirLink(message.text, '/verificar-email.html', token, true);
    });
    await t.test('recuperação recebe link com fragmento, validade de uma hora e orientação para pedido desconhecido', async () => {
      const token = randomBytes(32).toString('hex');
      const resultado = await enviarRecuperacaoSenha('recuperacao@destinatario.invalid', token);
      assert.ok(resultado === undefined, 'A recuperação enviada por SMTP não deve retornar seu link.');
      const message = ultima('recuperacao@destinatario.invalid');
      assert.ok(message.subject.includes('Redefinição de senha'), 'O assunto UTF-8 deve ser preservado.');
      assert.ok(message.text.includes('1 hora'), 'A recuperação deve informar sua validade.');
      assert.ok(message.text.includes('Se você não fez este pedido'), 'O destinatário deve receber orientação para um pedido desconhecido.');
      conferirLink(message.text, '/redefinir-senha.html', token, true);
    });
    await t.test('convite do portal preserva nomes UTF-8, validade e uso único', async () => {
      const token = randomBytes(32).toString('hex');
      const resultado = await enviarConviteCliente('portal@destinatario.invalid', token, 'João de Teste', 'Escritório de Teste');
      assert.ok(resultado === undefined, 'O convite enviado por SMTP não deve retornar seu link.');
      const message = ultima('portal@destinatario.invalid');
      assert.ok(message.subject.includes('Portal do Cliente'), 'O convite deve ter o assunto do portal.');
      assert.ok(message.text.includes('João de Teste') && message.text.includes('Escritório de Teste'), 'O corpo deve preservar os nomes em UTF-8.');
      assert.ok(message.text.includes('48 horas') && message.text.includes('apenas uma vez'), 'O convite deve informar validade e uso único.');
      conferirLink(message.text, '/ativar-cliente.html', token, true);
    });
    await t.test('resumo de texto chega com linhas, acentos e SMTP dot-stuffing preservados', async () => {
      await enviarTexto('resumo@destinatario.invalid', 'Avisos de teste', 'Prazo de exemplo\n.Linha iniciada por ponto\nLinha final com ação.');
      const message = ultima('resumo@destinatario.invalid');
      assert.ok(message.subject === 'Avisos de teste', 'O assunto fornecido deve ser preservado.');
      assert.ok(message.text.replace(/\r\n/g, '\n').includes('Prazo de exemplo\n.Linha iniciada por ponto\nLinha final com ação.'), 'O texto deve atravessar o SMTP sem alterar linhas ou acentos.');
      assert.ok(smtp.autenticacoes === 4, 'Todos os envios devem autenticar no SMTP local.');
    });
    await t.test('recusa SMTP propaga falha em vez de simular sucesso ou devolver link de desenvolvimento', async () => {
      const antes = smtp.messages.length;
      smtp.rejeitarProxima();
      const token = randomBytes(32).toString('hex');
      await assert.rejects(enviarConfirmacao('recusado@destinatario.invalid', token), error =>
        error instanceof Error && error.responseCode === 554 && error.code === 'EMESSAGE');
      assert.ok(smtp.rejeitadas === 1, 'O provedor local deve ter recusado a mensagem.');
      assert.ok(smtp.messages.length === antes, 'Uma mensagem recusada não pode contar como entregue.');
      assert.ok(smtp.failures.length === 0, 'O cliente não deve precisar de comandos fora do protocolo simulado.');
    });
    await t.test('autenticação recusada em 535 propaga EAUTH sem devolver link local nem iniciar DATA', async () => {
      const antes = smtp.messages.length, dataAntes = smtp.iniciosData, modoAnterior = process.env.NODE_ENV;
      process.env.NODE_ENV = 'development';
      smtp.rejeitarAutenticacao(true);
      try {
        await assert.rejects(enviarConfirmacao('auth-recusada@destinatario.invalid', randomBytes(32).toString('hex')), error =>
          error instanceof Error && error.responseCode === 535 && error.code === 'EAUTH');
        assert.ok(smtp.autenticacoesRecusadas > 0, 'O servidor local deve recusar a autenticação.');
        assert.ok(smtp.messages.length === antes, 'Falha de autenticação não pode produzir uma mensagem aceita.');
        assert.ok(smtp.iniciosData === dataAntes, 'O corpo da mensagem não deve ser transmitido sem autenticação.');
      } finally {
        smtp.rejeitarAutenticacao(false);
        process.env.NODE_ENV = modoAnterior;
      }
    });
    await t.test('destinatário recusado em RCPT 550 propaga EENVELOPE sem enviar o corpo', async () => {
      const antes = smtp.messages.length, dataAntes = smtp.iniciosData;
      smtp.rejeitarDestinatario(true);
      try {
        await assert.rejects(enviarConfirmacao('rcpt-recusado@destinatario.invalid', randomBytes(32).toString('hex')), error =>
          error instanceof Error && error.responseCode === 550 && error.code === 'EENVELOPE');
        assert.ok(smtp.destinatariosRecusados === 1, 'O envelope deve conter somente o destinatário de teste recusado.');
        assert.ok(smtp.messages.length === antes, 'Destinatário recusado não pode produzir uma mensagem aceita.');
        assert.ok(smtp.iniciosData === dataAntes, 'Uma recusa em RCPT deve interromper antes de transmitir o corpo.');
        assert.ok(smtp.failures.length === 0, 'A recusa do envelope deve manter o protocolo SMTP válido.');
      } finally { smtp.rejeitarDestinatario(false); }
    });
  } finally {
    t.signal.removeEventListener('abort', aoAbortar);
    try { await smtp.close(); }
    finally {
      tls.setDefaultCACertificates(casAnteriores);
      for (const [key, value] of Object.entries(anteriores)) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  }
});

test('SMTP sem STARTTLS em porta alternativa é recusado antes de credenciais e conteúdo', {timeout:10000},async()=>{
  const smtp=await smtpLocal({starttls:false});
  const ambiente={NODE_ENV:'production',SMTP_HOST:'127.0.0.1',SMTP_PORT:String(smtp.port),
    SMTP_USER:smtp.credenciais.user,SMTP_PASSWORD:smtp.credenciais.pass,EMAIL_FROM:'origem@lexmanager.invalid',RESEND_API_KEY:''};
  const anteriores=Object.fromEntries(Object.keys(ambiente).map(key=>[key,process.env[key]]));
  Object.assign(process.env,ambiente);
  try{
    await assert.rejects(enviarTexto('recusado@destinatario.invalid','Teste de transporte','Conteúdo fictício'),erro=>erro?.code==='ETLS');
    assert.equal(smtp.autenticacoes,0);assert.equal(smtp.iniciosData,0);assert.equal(smtp.messages.length,0);
    assert.deepEqual(smtp.failures,[]);
  }finally{
    await smtp.close();
    for(const [key,value]of Object.entries(anteriores)){if(value===undefined)delete process.env[key];else process.env[key]=value;}
  }
});
