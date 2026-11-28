import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';

const esperar=ms=>new Promise(resolve=>setTimeout(resolve,ms));

class CDP {
 constructor(socket){
  this.socket=socket;this.proximo=0;this.pendentes=new Map();this.erros=[];this.falhasHttp=[];
  socket.addEventListener('message',event=>{
   const mensagem=JSON.parse(String(event.data));
   if(mensagem.id){
    const pendente=this.pendentes.get(mensagem.id);if(!pendente)return;
    this.pendentes.delete(mensagem.id);clearTimeout(pendente.timeout);
    if(mensagem.error)pendente.reject(Error(mensagem.error.message));else pendente.resolve(mensagem.result);
   }else if(mensagem.method==='Runtime.exceptionThrown'){
    const detalhe=mensagem.params.exceptionDetails;
    this.erros.push(detalhe.exception?.description||detalhe.text);
   }else if(mensagem.method==='Runtime.consoleAPICalled'&&mensagem.params.type==='error'){
    this.erros.push(mensagem.params.args.map(a=>a.value||a.description||'').join(' '));
   }else if(mensagem.method==='Network.responseReceived'&&mensagem.params.response.status>=400){
    const resposta=mensagem.params.response;
    // O login consulta a sessão; 401 é a resposta prevista para navegador novo.
    if(!(resposta.status===401&&new URL(resposta.url).pathname==='/api/v1/auth/me'))this.falhasHttp.push(`${resposta.status} ${new URL(resposta.url).pathname}`);
   }
  });
 }
 static async conectar(url){
  const socket=new WebSocket(url);
  await new Promise((resolve,reject)=>{
   socket.addEventListener('open',resolve,{once:true});
   socket.addEventListener('error',()=>reject(Error('Falha ao conectar ao DevTools local.')),{once:true});
  });
  return new CDP(socket);
 }
 enviar(method,params={}){
  const id=++this.proximo;
  return new Promise((resolve,reject)=>{
   const timeout=setTimeout(()=>{this.pendentes.delete(id);reject(Error('DevTools demorou: '+method));},15000);
   this.pendentes.set(id,{resolve,reject,timeout});this.socket.send(JSON.stringify({id,method,params}));
  });
 }
 async avaliar(expression){
  const resultado=await this.enviar('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});
  if(resultado.exceptionDetails)throw Error(resultado.exceptionDetails.exception?.description||resultado.exceptionDetails.text);
  return resultado.result.value;
 }
 async aguardar(expression,mensagem,timeout=15000){
  const inicio=Date.now();let ultimoErro;
  while(Date.now()-inicio<timeout){
   try{if(await this.avaliar(expression))return;}catch(err){ultimoErro=err.message;}
   await esperar(75);
  }
  const estado=await this.avaliar('({url:location.pathname,texto:document.body?.innerText?.slice(-1500)})').catch(()=>({}));
  throw Error(`${mensagem}: ${JSON.stringify(estado)}${ultimoErro?' '+ultimoErro:''}`);
 }
 async navegar(url){
  await this.enviar('Page.navigate',{url});
  const destino=new URL(url);
  await this.aguardar(`location.pathname===${JSON.stringify(destino.pathname)}&&document.readyState==='complete'`,'Página não carregou');
 }
 async preencher(seletor,campos){
  await this.avaliar(`(()=>{const form=document.querySelector(${JSON.stringify(seletor)});for(const [nome,valor] of Object.entries(${JSON.stringify(campos)})){const campo=form.elements.namedItem(nome);if(!campo)throw Error('Campo ausente: '+nome);campo.focus();if(campo.type==='checkbox')campo.checked=Boolean(valor);else campo.value=String(valor);campo.dispatchEvent(new Event('input',{bubbles:true}));campo.dispatchEvent(new Event('change',{bubbles:true}));}})()`);
 }
 async clicar(seletor){
  const ponto=await this.avaliar(`(()=>{const el=document.querySelector(${JSON.stringify(seletor)});if(!el||el.disabled)throw Error('Ação indisponível: '+${JSON.stringify(seletor)});el.scrollIntoView({behavior:'instant',block:'center',inline:'nearest'});const r=[...el.getClientRects()].find(r=>r.width&&r.height);if(!r)throw Error('Ação invisível');const x=r.left+r.width/2,y=r.top+r.height/2,alvo=document.elementFromPoint(x,y);if(alvo!==el&&!el.contains(alvo))throw Error('Ação encoberta: '+${JSON.stringify(seletor)}+' '+JSON.stringify({x,y,alvo:alvo?.outerHTML?.slice(0,300)}));return {x,y};})()`);
  await this.enviar('Input.dispatchMouseEvent',{type:'mousePressed',...ponto,button:'left',clickCount:1});
  await this.enviar('Input.dispatchMouseEvent',{type:'mouseReleased',...ponto,button:'left',clickCount:1});
 }
 async viewport(mobile=false){
  await this.enviar('Emulation.setDeviceMetricsOverride',{width:mobile?390:1440,height:mobile?844:1040,deviceScaleFactor:1,mobile});
  await this.avaliar('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
 }
 async layout(){
  return this.avaliar('({largura:innerWidth,pagina:document.documentElement.scrollWidth,corpo:document.body.scrollWidth})');
 }
 async captura(arquivo){
  await this.avaliar(`(async()=>{await document.fonts.ready;await Promise.all(document.getAnimations().filter(a=>a.effect.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));scrollTo({top:0,left:0,behavior:'instant'});await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));})()`);
  const imagem=await this.enviar('Page.captureScreenshot',{format:'png',captureBeyondViewport:false,fromSurface:true});
  fs.mkdirSync(path.dirname(arquivo),{recursive:true});fs.writeFileSync(arquivo,Buffer.from(imagem.data,'base64'));
 }
 fechar(){this.socket.close();}
}

export function navegadoresDisponiveis(){
 const candidatos=[
  ['chrome',process.env.E2E_CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'],
  ['edge',process.env.E2E_EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe']
 ];
 return candidatos.filter(([,arquivo])=>fs.existsSync(arquivo));
}

export async function iniciarNavegador(executavel,diretorio){
 fs.mkdirSync(diretorio,{recursive:true});
 const child=spawn(executavel,['--headless=new','--disable-gpu','--no-sandbox','--no-first-run','--no-default-browser-check',
  '--disable-background-networking','--disable-extensions','--disable-breakpad','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0',
  '--user-data-dir='+diretorio,'about:blank'],{windowsHide:true,shell:false,stdio:['ignore','pipe','pipe']});
 let saida='',erroInicial;child.stdout.on('data',b=>{saida=(saida+b.toString()).slice(-4000);});
 child.stderr.on('data',b=>{saida=(saida+b.toString()).slice(-4000);});child.once('error',err=>{erroInicial=err;});
 let navegador,porta;
 try{
  const arquivoPorta=path.join(diretorio,'DevToolsActivePort');
  for(let i=0;i<200;i++){
   if(erroInicial)throw erroInicial;
   // O Edge 158+ reinicia a si mesmo: o processo iniciado sai com código 0 e o navegador real
   // continua no mesmo perfil, gravando o DevToolsActivePort. Só uma saída com erro é falha.
   if(child.exitCode!==null&&child.exitCode!==0)throw Error('Navegador encerrou: '+saida);
   if(fs.existsSync(arquivoPorta)){
    const partes=fs.readFileSync(arquivoPorta,'utf8').trim().split(/\r?\n/);
    if(partes.length>=2){porta=Number(partes[0]);navegador=await CDP.conectar(`ws://127.0.0.1:${porta}${partes[1]}`);break;}
   }
   await esperar(75);
  }
  if(!navegador)throw Error('DevTools indisponível após 15 segundos: '+saida);
  return {
   async pagina(){
    const {browserContextId}=await navegador.enviar('Target.createBrowserContext',{disposeOnDetach:true});
    const {targetId}=await navegador.enviar('Target.createTarget',{url:'about:blank',browserContextId});
    const pagina=await CDP.conectar(`ws://127.0.0.1:${porta}/devtools/page/${targetId}`);
    try{await pagina.enviar('Page.enable');await pagina.enviar('Runtime.enable');await pagina.enviar('Network.enable');await pagina.viewport();}
    catch(err){pagina.fechar();throw Error(err.message+'; navegador: '+saida);}
    return pagina;
   },
   async fechar(){
    if(child.exitCode!==null){
     // Navegador relançado (Edge): fecha pelo DevTools; se o perfil continuar preso, encerra os processos dele.
     const pids=await processosDoNavegador(navegador);
     await navegador.enviar('Browser.close').catch(()=>{});navegador.fechar();
     await encerrarProcessos(pids);return;
    }
    const encerrado=once(child,'close');
    await navegador.enviar('Browser.close').catch(()=>{});navegador.fechar();
    const timeout=setTimeout(()=>child.kill('SIGTERM'),5000);
    try{await encerrado;}finally{clearTimeout(timeout);}
   }
  };
 }catch(err){
  const pids=navegador?await processosDoNavegador(navegador):[];
  if(navegador)await navegador.enviar('Browser.close').catch(()=>{});
  navegador?.fechar();if(child.exitCode===null)child.kill('SIGTERM');
  else await encerrarProcessos(pids);
  throw err;
 }
}
// Espera o navegador soltar o perfil (o arquivo lockfile some quando ele encerra), até 10 s.
// Espera os processos do navegador saírem (até 5 s) e encerra os que sobrarem, para o perfil poder ser apagado.
const vivo=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
async function encerrarProcessos(pids){
 for(let i=0;i<50&&pids.some(vivo);i++)await esperar(100);
 for(const pid of pids.filter(vivo)){try{process.kill(pid);}catch{}}
 for(let i=0;i<50&&pids.some(vivo);i++)await esperar(100);
}
// PIDs dos processos do navegador (browser, renderers, GPU), informados pelo próprio DevTools.
async function processosDoNavegador(navegador){
 try{const r=await navegador.enviar('SystemInfo.getProcessInfo');return (r.processInfo||[]).map(p=>Number(p.id)).filter(Number.isSafeInteger);}
 catch{return [];}
}
