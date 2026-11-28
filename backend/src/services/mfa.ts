import {randomBytes,createCipheriv,createDecipheriv,createHmac,createHash,timingSafeEqual} from 'node:crypto';
const ABC='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(buf:Buffer){let bits=0,value=0,s='';for(const b of buf){value=(value<<8)|b;bits+=8;while(bits>=5){s+=ABC[(value>>>(bits-=5))&31]}}if(bits>0)s+=ABC[(value<<(5-bits))&31];return s}
function from32(s:string){let bits=0,value=0;const out:number[]=[];for(const ch of s.toUpperCase().replace(/=+$/,'')){const n=ABC.indexOf(ch);if(n<0)throw Error('Segredo MFA inválido');value=(value<<5)|n;bits+=5;if(bits>=8){bits-=8;out.push((value>>>bits)&255);}}return Buffer.from(out)}
function key(){const value=process.env.MFA_ENCRYPTION_KEY||'';if(!/^[a-f0-9]{64}$/i.test(value))throw Error('Configure MFA_ENCRYPTION_KEY com 64 caracteres hexadecimais');return Buffer.from(value,'hex')}
export function segredoNovo(){return base32(randomBytes(20))}
export function cifrar(segredo:string){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv);const out=Buffer.concat([cipher.update(segredo,'utf8'),cipher.final()]);return [iv.toString('hex'),cipher.getAuthTag().toString('hex'),out.toString('hex')].join(':')}
function decifrar(entrada:string){const [ivHex,tagHex,textHex]=entrada.split(':');const d=createDecipheriv('aes-256-gcm',key(),Buffer.from(ivHex,'hex'));d.setAuthTag(Buffer.from(tagHex,'hex'));return Buffer.concat([d.update(Buffer.from(textHex,'hex')),d.final()]).toString('utf8')}
export function totp(segredo:string,at=Date.now()){const ctr=Math.floor(at/1000/30),counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(ctr));const h=createHmac('sha1',from32(segredo)).update(counter).digest();const n=(h[h.length-1]&15),v=((h[n]&127)<<24)|((h[n+1]&255)<<16)|((h[n+2]&255)<<8)|(h[n+3]&255);return String(v%1_000_000).padStart(6,'0')}
// Retorna o contador de 30 s do código aceito (ou null). Usado para impedir reuso do mesmo código.
export function contadorMfa(segredoCifrado:string,codigo:string):number|null{if(!/^\d{6}$/.test(codigo))return null;const segredo=decifrar(segredoCifrado);const base=Math.floor(Date.now()/30000);for(const n of [-1,0,1]){const a=Buffer.from(totp(segredo,(base+n)*30000)),b=Buffer.from(codigo);if(timingSafeEqual(a,b))return base+n}return null}
export function validarMfa(segredoCifrado:string,codigo:string){return contadorMfa(segredoCifrado,codigo)!==null}

// Cada código tem 80 bits aleatórios. O valor legível só é entregue uma vez;
// o banco recebe um hash vinculado ao usuário, nunca o código original.
export function gerarCodigosRecuperacao(quantidade=10):string[]{
 if(!Number.isInteger(quantidade)||quantidade<1||quantidade>20)throw new RangeError('Quantidade de códigos inválida');
 return Array.from({length:quantidade},()=>randomBytes(10).toString('hex').toUpperCase().match(/.{4}/g)!.join('-'));
}
export function normalizarCodigoRecuperacao(codigo:string):string|null{
 const normalizado=codigo.trim().replace(/[-\s]/g,'').toLowerCase();
 return /^[a-f0-9]{20}$/.test(normalizado)?normalizado:null;
}
export function hashCodigoRecuperacao(usuarioId:number,codigo:string):string|null{
 const normalizado=normalizarCodigoRecuperacao(codigo);
 if(!Number.isSafeInteger(usuarioId)||usuarioId<=0||!normalizado)return null;
 return createHash('sha256').update(`lexmanager:mfa:recovery:v1:${usuarioId}:${normalizado}`).digest('hex');
}
