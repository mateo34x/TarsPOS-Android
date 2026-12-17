// Separate namespace, no Central admin, provisioning routes, account API tokens or production bindings.
import {DurableObject} from 'cloudflare:workers';
import {select,attach,forward,disconnect} from './mobile.mjs';
const deny=(status=401)=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
const digest=async s=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(v=>v.toString(16).padStart(2,'0')).join('');
function business(env,id){
 if(!env.QA_REGISTRY)return null;
 let record;
 try{record=JSON.parse(env.QA_REGISTRY)?.[id];}catch{return null;}
 if(!record||!['pos','pet'].includes(record.product)||!/^[a-f0-9]{64}$/.test(record.agentHash)||
    !Number.isSafeInteger(record.expires)||record.expires<=Date.now())return null;
 return {id,product:record.product,agentHash:record.agentHash};
}
export class MobileQA extends DurableObject{
 async fetch(request){
  const match=new URL(request.url).pathname.match(/^\/v1\/mobile\/([a-f0-9-]{36})\/(client|agent)$/);
  const token=request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if(!match||!token)return deny();
  const hash=await digest(token);
  const result=select(this.ctx,business(this.env,match[1]),match[2],hash,request.headers.get('X-Tars-Proof'),request.headers.get('X-Tars-Slot')??'0');
  if(typeof result==='number')return deny(result);
  const browser=request.headers.get('Sec-WebSocket-Protocol')==='tars-qa';
  if(browser && (match[2]!=='client' || result.idle?.deserializeAttachment().slot!=='2'))return deny();
  const [client,server]=Object.values(new WebSocketPair());
  attach(this.ctx,server,result);
  return new Response(null,{status:101,webSocket:client,headers:browser?{'Sec-WebSocket-Protocol':'tars-qa'}:{}});
 }
 webSocketMessage(ws,data){
  const b=business(this.env,ws.deserializeAttachment().id);
  if(!b)return disconnect(this.ctx,ws);
  forward(this.ctx,ws,data,[b]);
 }
 webSocketClose(ws,code,reason){
  // Acknowledge the initiating peer even when it is already CLOSING.
  try{ws.close(code===1005||code===1006||code===1015?1000:code,reason);}catch{}
  disconnect(this.ctx,ws);
 }
 webSocketError(ws){disconnect(this.ctx,ws);}
}
function pairingPage(){
 const nonce=crypto.randomUUID();
 const html=`<!doctype html><html lang="es"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>TARS · Prueba móvil</title>
<style nonce="${nonce}">
body{margin:10vh auto;padding:0 6%;max-width:26rem;font:17px/1.45 system-ui;background:#0b192b;color:#f7fafc}
small{color:#6de5cc;font-weight:700;letter-spacing:.12em}h1{line-height:1.13}
input,button{box-sizing:border-box;width:100%;padding:14px;border-radius:12px;font-size:17px;margin:8px 0;border:0}
button{background:#6de5cc;color:#092036;font-weight:bold}button:disabled{opacity:.55}
output{display:block;margin-top:1rem}
</style>
<small>TARS / QA</small><h1>Conectar con el REDMI</h1>
<p>Escribe los seis grupos del código temporal de Termux. Los espacios son opcionales.</p>
<label>Código privado<input id="code" type="password" autocomplete="off" maxlength="32" autocapitalize="none" spellcheck="false"></label>
<button id="go">Probar conexión</button><output id="status" aria-live="polite"></output>
<script nonce="${nonce}">
const id=location.hash.slice(1), field=document.querySelector('#code'),
  go=document.querySelector('#go'), out=document.querySelector('#status');
if(!/^[a-f0-9-]{36}$/.test(id)){
 go.disabled=true; out.textContent='Abre el enlace completo con el identificador de QA.';
}
go.onclick=async()=>{
 const code=field.value.toLowerCase().replaceAll(' ','');
 if(!/^[a-f0-9]{24}$/.test(code)){out.textContent='Revisa los 24 caracteres.';return}
 go.disabled=true;field.value='';out.textContent='Conectando…';
 let ws,timer,done=false,n=0,probe;
 function finish(ok){
  if(done)return;
  done=true;clearTimeout(timer);
  if(ws && ws.readyState<2)ws.close();
  out.textContent=ok?'PASS · 5 de 5 respuestas verificadas y cierre limpio 1000.':
    'Prueba incompleta. Revisa el código, la red y el estado del agente.';
  go.disabled=ok;
 }
 function send(){
  probe=crypto.getRandomValues(new Uint8Array(17));probe[0]=n+1;
  ws.send(probe);
 }
 try{
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('qa-browser:'+code));
  const token=Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
  ws=new WebSocket('wss://'+location.host+'/v1/mobile/'+id+'/client',['tars-qa','pair.'+token]);
  ws.binaryType='arraybuffer';
  timer=setTimeout(()=>finish(false),18000);
  ws.onopen=()=>ws.protocol==='tars-qa'?send():finish(false);
  ws.onmessage=({data})=>{
   if(done || n>=5 || !(data instanceof ArrayBuffer) || data.byteLength!==17 ||
     !new Uint8Array(data).every((v,i)=>v===probe[i]+(i===0?128:0)))return finish(false);
   out.textContent=(++n)+' de 5 respuestas verificadas';
   if(n===5)ws.close(1000,'QA complete');else send();
  };
  ws.onerror=()=>finish(false);
  ws.onclose=e=>finish(n===5 && e.code===1000 && e.wasClean);
 }catch{finish(false)}
};
</script></html>`;
 return new Response(html,{headers:{
  'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src wss://tars-mobile-qa.mateo15rg.workers.dev"
 }});
}
export default {
 async fetch(req,env){
  const url=new URL(req.url);
  const qa=url.origin==='https://tars-mobile-qa.mateo15rg.workers.dev';
  if(qa && req.method==='GET' && url.pathname==='/qa/pair' && !url.search)return pairingPage();
  const m=url.pathname.match(/^\/v1\/mobile\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\/(client|agent)$/);
  if(!m||url.search||req.method!=='GET'||req.headers.get('Upgrade')?.toLowerCase()!=='websocket')return deny(404);
  if(req.headers.has('Sec-WebSocket-Protocol') && !req.headers.has('Authorization')){
   const pair=req.headers.get('Sec-WebSocket-Protocol').match(/^tars-qa, *pair\.([a-f0-9]{64})$/);
   if(!qa || !pair || m[2]!=='client' || req.headers.get('Origin')!==url.origin)return deny();
   const headers=new Headers(req.headers);
   headers.set('Authorization','Bearer '+pair[1]);
   headers.set('Sec-WebSocket-Protocol','tars-qa');
   req=new Request(req,{headers});
  }
  if(!/^Bearer [a-f0-9]{64}$/.test(req.headers.get('Authorization')||'')||!business(env,m[1]))return deny();
  return env.QA_CHANNEL.get(env.QA_CHANNEL.idFromName(m[1])).fetch(req);
 }
};
