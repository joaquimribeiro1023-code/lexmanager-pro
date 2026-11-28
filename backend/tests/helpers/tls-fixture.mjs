import {generateKeyPairSync,randomBytes,sign,X509Certificate} from 'node:crypto';

// Certificado autoassinado efêmero, criado somente em memória. Não há chave
// privada fixa no repositório nem dependência de openssl instalado no runner.
export function certificadoLocal({hostname='localhost',ip=true}={}){
  const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
  function der(tag,...partes){
    const corpo=Buffer.concat(partes.map(p=>Buffer.isBuffer(p)?p:Buffer.from(p)));
    let tamanho;
    if(corpo.length<128)tamanho=Buffer.from([corpo.length]);
    else{let hex=corpo.length.toString(16);if(hex.length%2)hex='0'+hex;const b=Buffer.from(hex,'hex');tamanho=Buffer.concat([Buffer.from([0x80|b.length]),b]);}
    return Buffer.concat([Buffer.from([tag]),tamanho,corpo]);
  }
  const seq=(...p)=>der(0x30,...p);
  const oid=hex=>der(0x06,Buffer.from(hex,'hex'));
  const algoritmo=seq(oid('2a864886f70d01010b'),der(0x05));
  const nome=seq(der(0x31,seq(oid('550403'),der(0x0c,hostname))));
  const serial=randomBytes(16);serial[0]&=0x7f;serial[0]|=1;
  const agora=Date.now();
  const data=d=>{
    const valor=new Date(d),texto=valor.toISOString().replace(/[-:T]/g,'').replace(/\.\d{3}Z$/,'Z');
    return valor.getUTCFullYear()<2050?der(0x17,texto.slice(2)):der(0x18,texto);
  };
  const extensoes=seq(
    seq(oid('551d13'),der(0x01,Buffer.from([0xff])),der(0x04,seq(der(0x01,Buffer.from([0xff]))))),
    seq(oid('551d11'),der(0x04,seq(der(0x82,hostname),...(ip?[der(0x87,Buffer.from([127,0,0,1]))]:[]))))
  );
  const tbs=seq(der(0xa0,der(0x02,Buffer.from([2]))),der(0x02,serial),algoritmo,nome,
    seq(data(agora-86400_000),data(agora+7*86400_000)),nome,
    publicKey.export({type:'spki',format:'der'}),der(0xa3,extensoes));
  const assinatura=sign('sha256',tbs,privateKey);
  const certDer=seq(tbs,algoritmo,der(0x03,Buffer.from([0]),assinatura));
  const cert=`-----BEGIN CERTIFICATE-----\n${certDer.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
  // Valida também a estrutura gerada antes de utilizá-la no servidor local.
  new X509Certificate(cert);
  return {cert,key:privateKey.export({type:'pkcs8',format:'pem'})};
}
