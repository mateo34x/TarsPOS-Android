'use strict';
const {createSessionGuard}=require('./session-guard');
function createAdapter(options){
 const guard=createSessionGuard(options);
 let detach=()=>{};
 return {
  snapshot:()=>guard.snapshot(),
  retryDelay:()=>guard.retryDelay(),
  outgoing:()=>guard.outgoing(),
  observeLog(entry){guard.error(entry?.err?.message||entry?.error?.message||entry?.msg||'');},
  attach(socket){
   detach();
   const ev=socket.ev;
   const connection=({connection,lastDisconnect}={})=>{
    if(connection==='open')guard.open();
    if(connection==='close')guard.close({requiresPairing:lastDisconnect?.error?.output?.statusCode===401});
   };
   const messages=({type,messages=[]}={})=>{
    if(type!=='notify')return;
    for(const m of messages){
     const stamp=Number(m.messageTimestamp);
     if(m.message&&!m.message.protocolMessage&&stamp>0&&Math.abs(Date.now()/1000-stamp)<120){guard.incoming();break;}
    }
   };
   ev.on('connection.update',connection);
   ev.on('messages.upsert',messages);
   detach=()=>{ev.off('connection.update',connection);ev.off('messages.upsert',messages);};
  },
  detach(){detach();detach=()=>{};}
 };
}
module.exports={createAdapter};
