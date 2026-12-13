'use strict';
const {normalizeJid}=require('./protocol.cjs');
// Bounded in-memory cache for Baileys' normal decryption retry mechanism.
// No session data, customer data, or credentials are logged or persisted.
function createRetryCache({limit=12,ttl=15*60*1000,clock=Date.now}={}){
 const map=new Map();let allowed=[];
 const peer=key=>allowed.some(j=>[key?.remoteJid,key?.remoteJidAlt].map(normalizeJid).includes(j));
 function setAllowed(jids){allowed=[...new Set(jids.filter(Boolean).map(normalizeJid))];}
 function put(key,message){
  if(key?.fromMe!==true||!peer(key)||typeof key.id!=='string'||!message)return false;
  map.set(key.id,{message,at:clock()});while(map.size>limit)map.delete(map.keys().next().value);return true;
 }
 function get(key){
  if(key?.fromMe!==true||!peer(key))return undefined;
  const row=map.get(key.id);if(!row)return undefined;
  if(clock()-row.at>ttl){map.delete(key.id);return undefined;}return row.message;
 }
 return {setAllowed,put,get,clear:()=>map.clear()};
}
module.exports={createRetryCache};
