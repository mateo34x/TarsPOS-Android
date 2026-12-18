// QA transport: same proof and end-to-end TLS as the native mobile protocol.
// The caller owns a dedicated loopback server; no production ports are assumed.
import tls from 'node:tls';
import net from 'node:net';
import {createHmac,createHash, X509Certificate} from 'node:crypto';
export const digest=v=>createHash('sha256').update(v).digest('hex');
export const clientToken=(key,id)=>createHmac('sha256',Buffer.from(key,'hex')).update('TARS/mobile/v1/'+id).digest('hex');

export function startTransport({cfg,clientKey,cert,key,backend,WS,origin=cfg.origin,now=Date.now}){
  if(!/^[a-f0-9]{64}$/.test(clientKey)||clientKey===cfg.key||
     !Number.isInteger(backend)||backend<1024||backend>65535||cfg.expires<=now())
    throw Error('Invalid QA transport identity');
  const x=new X509Certificate(cert);
  if(!x.checkHost('tars.invalid')||Date.parse(x.validFrom)>now()||Date.parse(x.validTo)<=now())
    throw Error('Invalid QA certificate');
  const secureContext=tls.createSecureContext({cert,key,minVersion:'TLSv1.2'});
  const peers=new Set(),timers=new Set(),intervals=new Set(),sockets=new Set();
  let stopped=false;
  const timer=(fn,ms)=>{const t=setTimeout(()=>{timers.delete(t);fn()},ms);timers.add(t);return t;};
  const stop=()=>{
    if(stopped)return;
    stopped=true;
    for(const t of timers)clearTimeout(t);
    for(const t of intervals)clearInterval(t);
    for(const s of sockets)s.destroy();
    for(const ws of peers)ws.terminate();
  };
  function lane(slot,failures=0){
    if(stopped||cfg.expires<=now())return;
    if(peers.size>=12){timer(()=>lane(slot,failures),500);return;}
    let paired=false,alive=true;
    const ws=new WS(origin.replace(/^https:/,'wss:')+'/v1/mobile/'+cfg.id+'/agent',{
      handshakeTimeout:8000,maxPayload:131072,perMessageDeflate:false,followRedirects:false,
      headers:{'X-Tars-Slot':String(slot),Authorization:'Bearer '+cfg.key,'X-Tars-Proof':digest(clientToken(clientKey,cfg.id))}
    });
    peers.add(ws);
    const heartbeat=setInterval(()=>{if(!alive)ws.terminate();else if(ws.readyState===WS.OPEN){alive=false;ws.ping()}},12000);
    intervals.add(heartbeat);
    ws.on('pong',()=>{alive=true});
    ws.on('error',()=>ws.terminate());
    ws.once('message',(data,binary)=>{
      if(binary||data.toString()!=='START'||stopped||cfg.expires<=now())return ws.terminate();
      paired=true;
      const stream=WS.createWebSocketStream(ws);
      const socket=new tls.TLSSocket(stream,{isServer:true,secureContext});
      sockets.add(socket);
      let upstream;
      const end=()=>{socket.destroy();upstream?.destroy();ws.terminate();};
      socket.setTimeout(10000,end);
      stream.on('error',end);
      socket.on('error',end);
      socket.on('close',()=>{sockets.delete(socket);end()});
      ws.once('close',end);
      socket.once('secure',()=>{
        if(stopped||cfg.expires<=now())return end();
        socket.setTimeout(90000,end);
        upstream=net.connect(backend,'127.0.0.1');
        sockets.add(upstream);
        upstream.on('error',end);
        upstream.once('close',()=>{sockets.delete(upstream);socket.end()});
        upstream.pipe(socket).pipe(upstream);
      });
      // Refill idle slots; cap simultaneous TLS sessions/resources.
      timer(()=>lane(slot),100);
    });
    ws.once('close',()=>{
      clearInterval(heartbeat);intervals.delete(heartbeat);peers.delete(ws);
      if(!stopped && !paired)timer(()=>lane(slot,failures+1),Math.min(8000,500*2**Math.min(failures,4)));
    });
  }
  timer(stop,cfg.expires-now());
  for(let i=0;i<3;i++)lane(i);
  return stop;
}
