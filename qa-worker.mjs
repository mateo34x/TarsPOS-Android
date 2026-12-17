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
  const [client,server]=Object.values(new WebSocketPair());
  attach(this.ctx,server,result);
  return new Response(null,{status:101,webSocket:client});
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
export default {
 async fetch(req,env){
  const url=new URL(req.url);
  const m=url.pathname.match(/^\/v1\/mobile\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\/(client|agent)$/);
  if(!m||url.search||req.method!=='GET'||req.headers.get('Upgrade')?.toLowerCase()!=='websocket')return deny(404);
  if(!/^Bearer [a-f0-9]{64}$/.test(req.headers.get('Authorization')||'')||!business(env,m[1]))return deny();
  return env.QA_CHANNEL.get(env.QA_CHANNEL.idFromName(m[1])).fetch(req);
 }
};
