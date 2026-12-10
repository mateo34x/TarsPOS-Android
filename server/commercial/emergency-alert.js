'use strict';
// Adapter contract: store.reserve(id) atomically persists a unique reservation;
// store.finish(id,state) persists outcome; store.release(id) removes an unsent reservation. Never retry an ambiguous WhatsApp send.
function createEmergencyAlerts({store,send,adminJid,now=Date.now,waitMs=60000,leaseMs=25000,eligible=()=>true}){
 if(!store||typeof store.reserve!=='function'||typeof store.finish!=='function'||typeof store.release!=='function'||typeof send!=='function')throw new TypeError('Invalid alert adapter');
 if(!/^\d{7,15}@s\.whatsapp\.net$/.test(adminJid||''))throw new TypeError('Invalid authorized administrator');
 let contact=null;
 return {
  contact({test,authenticated}){if(test===false&&authenticated===true)contact=now();},
  async tick(conversations){
   const result=[];
   for(const c of conversations){
    if(!c||c.test!==false||c.assigned!=='customer'||!c.id||!Number.isFinite(c.createdAt)||c.createdAt<=0||c.createdAt>now()||now()-c.createdAt<waitMs||c.jid===adminJid)continue;
    if(!eligible(c)||(contact!==null&&now()-contact<leaseMs))continue;
    const id=String(c.id);
    if(!await store.reserve(id))continue;
    if(!eligible(c)||(contact!==null&&now()-contact<leaseMs)){await store.release(id);continue;}
    try{await send(adminJid,'TARS POS: hay una solicitud de atención humana pendiente. Abre Inbox para atenderla.');}
    catch(e){await store.finish(id,'uncertain');result.push({id,state:'uncertain'});continue;}
    await store.finish(id,'sent');result.push({id,state:'sent'});
   }
   return result;
  }
 };
}
module.exports={createEmergencyAlerts};
