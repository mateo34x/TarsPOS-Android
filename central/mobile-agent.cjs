'use strict';
const fs=require('node:fs'),tls=require('node:tls'),net=require('node:net');
const crypto=require('node:crypto'),path=require('node:path');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const token=(key,id)=>crypto.createHmac('sha256',Buffer.from(key,'hex')).update('TARS/mobile/v1/'+id).digest('hex');
function bridge(ws,stream,secureContext,port){
 const socket=new tls.TLSSocket(stream(ws),{isServer:true,secureContext});
 let upstream;
 const end=()=>{socket.destroy();upstream?.destroy();ws.terminate();};
 socket.setTimeout(10000,end);
 socket.on('error',end);socket.on('close',end);ws.once('close',end);
 socket.once('secure',()=>{
  socket.setTimeout(90000,end);
  upstream=net.connect(port,'127.0.0.1');
  upstream.on('error',end);upstream.on('close',()=>socket.end());
  upstream.pipe(socket).pipe(upstream);
 });
}
function start(root,home,qa=false){
 const pet=fs.existsSync(path.join(root,'pet-mode'));
 const dir=fs.existsSync(path.join(root,'mobile-tls'))?path.join(root,'mobile-tls'):pet?path.join(root,'tls'):path.join(home,'.tars-private');
 const agent=qa?path.join(root,'mobile-qa'):path.join(home,pet?'.tars-pet-central-agent':'.tars-central-agent');
 const WS=require(path.join(root,'node_modules/ws'));
 let stopped=false;
 const timers=new Set();
 function stop(){
  stopped=true;
  for(const timer of timers)clearTimeout(timer);
  for(const ws of active)ws.terminate();
 }
 const active=new Set();
 if(qa){
  const {expires}=JSON.parse(fs.readFileSync(path.join(agent,'config.json')));
  const remaining=expires-Date.now();
  if(!Number.isSafeInteger(expires)||remaining<=0||remaining>86400000)
   throw Error('Vigencia de prueba inválida o vencida');
  timers.add(setTimeout(stop,remaining));
 }
 function lane(slot){
 let failures=0;
 function schedule(ms){
  if(stopped)return;
  const timer=setTimeout(()=>{timers.delete(timer);dial();},ms);
  timers.add(timer);
 }
 function dial(){
  if(stopped)return;
  const cfg=JSON.parse(fs.readFileSync(path.join(agent,'config.json')));
  const origin=new URL(cfg.origin);
  const key=fs.readFileSync(path.join(root,'.setup-iphone-key'),'utf8').trim();
  const valid=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
  if(origin.protocol!=='https:'||origin.origin!==cfg.origin||!valid(cfg.key)||!valid(key)||
     !/^[0-9a-f-]{36}$/.test(cfg.id)||(cfg.product??'pos')!==(pet?'pet':'pos')||
     !require(path.join(root,'access.js')).identify(root,'Bearer '+key))throw Error('Vinculación inválida');
  const cert=fs.readFileSync(path.join(dir,'cert.pem')),x=new crypto.X509Certificate(cert);
  if(!(Date.parse(x.validFrom)<=Date.now()&&Date.now()<Date.parse(x.validTo)))throw Error('Certificado inválido');
  const context=tls.createSecureContext({cert,key:fs.readFileSync(path.join(dir,'key.pem')),minVersion:'TLSv1.2'});
  const ws=new WS('wss://'+origin.host+'/v1/mobile/'+cfg.id+'/agent',{
   handshakeTimeout:8000,maxPayload:131072,perMessageDeflate:false,followRedirects:false,
   headers:{'X-Tars-Slot':String(slot),Authorization:'Bearer '+cfg.key,'X-Tars-Proof':sha(token(key,cfg.id))}});
  active.add(ws);
  let paired=false,alive=true;
  const heartbeat=setInterval(()=>{
   if(!alive)return ws.terminate();
   if(ws.readyState===WS.OPEN){alive=false;ws.ping();}
  },12000);
  ws.on('pong',()=>{alive=true;});
  ws.on('error',()=>ws.terminate());
  ws.once('message',(data,binary)=>{
   if(binary||data.toString()!=='START')return ws.terminate();
   paired=true;failures=0;
   bridge(ws,WS.createWebSocketStream,context,pet?8866:8766);
   schedule(100);
  });
  ws.once('close',()=>{
   clearInterval(heartbeat);active.delete(ws);
   if(!paired&&!stopped)schedule(Math.min(8000,500*2**Math.min(failures++,4))+Math.random()*400);
  });
 }
 dial();
 }
 for(let i=0;i<(qa?3:1);i++)lane(i);
 return stop;
}
module.exports={token,bridge,start};
if(require.main===module){
 const home=require('node:os').homedir(),product=process.argv[2];
 if(!['pos','pet'].includes(product))throw Error('Usa pos o pet');
 const qa=process.argv[3]==='--qa';
 const root=path.join(home,product==='pet'?'.tars-pet':'.tars-pos-installer');
 if(qa){
  const cfg=JSON.parse(fs.readFileSync(path.join(root,'mobile-qa/config.json')));
  if(!/^https:\/\/tars-mobile-qa[.][a-z0-9][a-z0-9-]{0,62}[.]workers[.]dev$/.test(cfg.origin)||cfg.product!==product)throw Error('Registro de prueba inválido');
  if(fs.existsSync(path.join(root,'baileys_auth_info','creds.json')))throw Error('Usa un servidor aislado sin WhatsApp real.');
 }
 const stop=start(root,home,qa);
 process.once('SIGTERM',stop);process.once('SIGINT',stop);
}
