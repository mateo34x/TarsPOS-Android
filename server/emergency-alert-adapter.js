'use strict';
const path=require('node:path');
const {createEmergencyAlerts}=require('./emergency-alert');
const {createAlertStore}=require('./emergency-alert-store');
async function createEmergencyAdapter({privateDir,env=process.env,getSocket,listPending,now=Date.now}){
 if(env.TARS_INBOX_ALERT_ENABLED!=='1')return {enabled:false,contact(){},async tick(){return [];}};
 if(typeof getSocket!=='function'||typeof listPending!=='function')throw Error('Missing commercial adapter');
 const wait=Number(env.TARS_INBOX_ALERT_WAIT_SECONDS||60);
 if(!Number.isInteger(wait)||wait<60||wait>3600)throw Error('Invalid alert delay');
 const store=await createAlertStore(path.join(privateDir,'emergency-alerts'));
 let activeSocket=null,busy=false;
 const policy=createEmergencyAlerts({store,adminJid:env.TARS_INBOX_ALERT_JID,now,waitMs:wait*1000,send:async(jid,text)=>{
 if(!activeSocket||getSocket()!==activeSocket)throw Error('Socket changed');
 await activeSocket.sendMessage(jid,{text});
 }});
 return {enabled:true,contact:policy.contact,async tick(){
 if(busy)return [];const socket=getSocket();if(!socket)return [];
 busy=true;activeSocket=socket;
 try{return await policy.tick(await listPending());}finally{activeSocket=null;busy=false;}
 }};
}
module.exports={createEmergencyAdapter};
