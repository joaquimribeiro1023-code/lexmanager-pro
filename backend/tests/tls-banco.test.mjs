import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import tls from 'node:tls';
import {Duplex} from 'node:stream';
import {randomBytes} from 'node:crypto';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute,basename} from 'node:path';
import mysql from 'mysql2/promise';
import {certificadoLocal} from './helpers/tls-fixture.mjs';

// Servidor mínimo da fase de conexão MySQL: envia o greeting público, recebe
// SSLRequest e só lê o login depois do handshake TLS. Não consulta um banco.
async function mysqlTlsLocal(identidade){
  const sockets=new Set();let autenticacoes=0;
  const contexto=tls.createSecureContext(identidade);
  const pacote=(corpo,sequencia)=>{const cabecalho=Buffer.alloc(4);cabecalho.writeUIntLE(corpo.length,0,3);cabecalho[3]=sequencia;return Buffer.concat([cabecalho,corpo]);};
  const inteiro=(n,tamanho)=>{const b=Buffer.alloc(tamanho);b.writeUIntLE(n,0,tamanho);return b;};
  const capacidades=0x00000200|0x00000800|0x00008000|0x00080000|1|8;
  const server=net.createServer(socket=>{
    sockets.add(socket);socket.on('error',()=>{});socket.once('close',()=>sockets.delete(socket));
    socket.setTimeout(5000,()=>socket.destroy());
    let buffer=Buffer.alloc(0);
    function receber(chunk){
      buffer=Buffer.concat([buffer,chunk]);if(buffer.length<4)return;
      const total=buffer.readUIntLE(0,3)+4;if(buffer.length<total)return;
      if(total!==36||(buffer.readUInt32LE(4)&0x800)===0){socket.destroy();return;}
      socket.pause();socket.removeListener('data',receber);
      // SSLRequest e ClientHello podem chegar no mesmo pacote TCP. O Duplex
      // preserva os bytes já recebidos antes de continuar lendo o socket.
      const restante=buffer.subarray(total);
      const fluxo=new Duplex({read(){},write(parte,encoding,callback){socket.write(parte,encoding,callback);},final(callback){socket.end(callback);}});
      fluxo.on('error',()=>{});
      socket.on('data',parte=>fluxo.push(parte));socket.once('end',()=>fluxo.push(null));
      const seguro=new tls.TLSSocket(fluxo,{isServer:true,secureContext:contexto});
      sockets.add(seguro);seguro.on('error',()=>{});seguro.once('close',()=>sockets.delete(seguro));
      let dados=Buffer.alloc(0),autenticado=false;
      seguro.on('data',parte=>{
        dados=Buffer.concat([dados,parte]);
        while(dados.length>=4){
          const fim=dados.readUIntLE(0,3)+4;if(dados.length<fim)return;
          const comando=dados[4];dados=dados.subarray(fim);
          if(!autenticado){autenticado=true;autenticacoes++;seguro.write(pacote(Buffer.from([0,0,0,2,0,0,0]),3));}
          else if(comando===1)seguro.end();
        }
      });
      if(restante.length)fluxo.push(restante);
      socket.resume();
    }
    socket.on('data',receber);
    const greeting=Buffer.concat([Buffer.from([10]),Buffer.from('8.4.0-fixture\0'),inteiro(1,4),randomBytes(8),Buffer.from([0]),
      inteiro(capacidades&0xffff,2),Buffer.from([45]),inteiro(2,2),inteiro(capacidades>>>16,2),Buffer.from([21]),
      Buffer.alloc(10),randomBytes(12),Buffer.from([0]),Buffer.from('mysql_native_password\0')]);
    socket.write(pacote(greeting,0));
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  return {port:server.address().port,get autenticacoes(){return autenticacoes;},async close(){
    for(const socket of sockets)socket.destroy();
    await new Promise((resolve,reject)=>server.close(erro=>erro?reject(erro):resolve()));
  }};
}

async function ambienteTls(correto,executar){
  const identidade=certificadoLocal({hostname:correto?'localhost':'outro.example.invalid',ip:correto});
  const pasta=await mkdtemp(join(tmpdir(),'lexmanager-tls-test-'));
  const arquivoCa=join(pasta,'ca.pem');await writeFile(arquivoCa,identidade.cert);
  const banco=await mysqlTlsLocal(identidade);
  const ambiente={DB_HOST:'localhost',DB_PORT:String(banco.port),DB_USER:'fixture',DB_PASSWORD:'fixture',
    DB_NAME:'fixture',DB_SSL:'true',DB_SSL_CA_FILE:arquivoCa,DOTENV_CONFIG_PATH:join(pasta,'.env.ausente')};
  const anteriores=Object.fromEntries(Object.keys(ambiente).map(nome=>[nome,process.env[nome]]));
  Object.assign(process.env,ambiente);
  try{await executar(banco);}
  finally{
    await banco.close();
    for(const [nome,valor]of Object.entries(anteriores)){if(valor===undefined)delete process.env[nome];else process.env[nome]=valor;}
    const rel=relative(tmpdir(),pasta);
    assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(pasta).startsWith('lexmanager-tls-test-'));
    await rm(pasta,{recursive:true,force:true});
  }
}

for(const origem of ['API','scripts'])for(const correto of [true,false]){
  test(`TLS ${origem}: ${correto?'aceita certificado do endereço esperado':'recusa certificado confiável emitido para outro endereço'}`,{timeout:10000},async()=>{
    let pool;
    try{
      await ambienteTls(correto,async banco=>{
        const abrir=async()=>{
          if(origem==='API'){
            ({pool}=await import(`../dist/config/database.js?tls=${randomBytes(8).toString('hex')}`));
            return pool.getConnection();
          }
          const {conexaoBanco}=await import('../scripts/lib/ambiente.mjs');
          return mysql.createConnection(conexaoBanco());
        };
        if(correto){
          const conexao=await abrir();assert.equal(banco.autenticacoes,1);
          if(origem==='API')conexao.release();else await conexao.end();
        }else{
          await assert.rejects(abrir,erro=>/Hostname|altnames|ALTNAME/.test(String(erro.message)+' '+String(erro.code)));
          assert.equal(banco.autenticacoes,0,'O cliente não deve transmitir o login a um servidor com identidade divergente.');
        }
      });
    }finally{if(pool)await pool.end();}
  });
}

test('ferramenta de preços utiliza a conexão compartilhada com TLS e identidade verificada',async()=>{
  const ambiente={DB_HOST:'banco.example.invalid',DB_PORT:'3307',DB_USER:'fixture',DB_PASSWORD:'fixture',DB_NAME:'fixture',DB_SSL:'true',DB_SSL_CA_FILE:''};
  const anteriores=Object.fromEntries(Object.keys(ambiente).map(nome=>[nome,process.env[nome]]));
  const argumentos=process.argv;Object.assign(process.env,ambiente);
  let recebida,atualizou=false,encerrou=false;
  const conectar=mock.method(mysql,'createConnection',async config=>{
    recebida=config;return {execute:async(sql,params)=>{assert.match(sql,/^UPDATE planos SET preco_mensal=\?/);assert.deepEqual(params,['99.90','Profissional']);atualizou=true;return [{affectedRows:1}];},end:async()=>{encerrou=true;}};
  });
  const log=mock.method(console,'log',()=>{});
  try{
    process.argv=[process.execPath,'configurar-precos.mjs','Profissional','99.90'];
    await import(`../scripts/configurar-precos.mjs?teste=${randomBytes(8).toString('hex')}`);
    assert.equal(recebida.host,ambiente.DB_HOST);assert.equal(recebida.port,3307);
    assert.equal(recebida.ssl.rejectUnauthorized,true);assert.equal(recebida.ssl.verifyIdentity,true);
    assert.ok(atualizou&&encerrou);
  }finally{
    conectar.mock.restore();log.mock.restore();process.argv=argumentos;
    for(const [nome,valor]of Object.entries(anteriores)){if(valor===undefined)delete process.env[nome];else process.env[nome]=valor;}
  }
});
