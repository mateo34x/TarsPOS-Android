// One binary WebSocket pair per end-to-end TLS stream. No HTTP or app key parsing.
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const live=(b,a)=>b&&!b.revoked&&!b.paused&&b.agentHash===a.agent&&
 b.id===a.id&&(b.product??'pos')===a.product&&hex(a.agent);
function sockets(ctx,id){
 return ctx.getWebSockets(id).filter(s=>s.readyState===1);
}
export function select(ctx,b,role,hash,proof,slot="0"){
 if(!b||!hex(hash)||!['pet','pos'].includes(b.product??'pos'))return 401;
 const a={id:b.id,agent:b.agentHash,product:b.product??'pos',role};
 if(!live(b,a))return 401;
 const all=sockets(ctx,b.id);
 const idle=all.find(s=>{
  const v=s.deserializeAttachment();
  return live(b,v)&&v.role==='agent'&&!v.pair&&(role==='client'?(v.proof===hash):((v.slot??'0')===slot));
 });
 if(role==='agent'){
  if(!/^[012]$/.test(slot)||hash!==a.agent||!hex(proof))return 401;
  if(all.length>=9)return 429;
  return {a:{...a,proof,slot},replace:idle};
 }
 if(role!=='client'||!idle||idle.deserializeAttachment().proof!==hash)return 401;
 return {a,idle};
}
export function attach(ctx,ws,{a,idle,replace}){
 if(replace)replace.close(1000,'reconnected');
 ctx.acceptWebSocket(ws,[a.id]);
 if(idle){
  a.pair=crypto.randomUUID();
  idle.serializeAttachment({...idle.deserializeAttachment(),pair:a.pair});
 }
 ws.serializeAttachment(a);
 if(idle)idle.send('START');
}
function peer(ctx,ws,a){
 return a.pair&&sockets(ctx,a.id).find(s=>{
  const v=s.deserializeAttachment();
  return s!==ws&&v.pair===a.pair&&v.role!==a.role&&v.agent===a.agent;
 });
}
export function disconnect(ctx,ws){
 const a=ws.deserializeAttachment();
 const other=peer(ctx,ws,a);
 if(other)other.close(1000,'disconnected');
 if(ws.readyState===1)ws.close(1000,'disconnected');
}
export function forward(ctx,ws,data,businesses){
 const a=ws.deserializeAttachment(),other=peer(ctx,ws,a);
 if(!other||!live(businesses.find(b=>b.id===a.id),a)||
    !(data instanceof ArrayBuffer)||data.byteLength>131072)return disconnect(ctx,ws);
 try{other.send(data);}catch{disconnect(ctx,ws);}
}
