'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {createEmergencyAdapter}=require('../emergency-alert-adapter');
(async()=>{const dir=await fs.mkdtemp(path.join(os.tmpdir(),'tars-adapter-'));try{
 let sends=0,t=100000,socket=null;
 const opts={privateDir:dir,env:{},now:()=>t,getSocket:()=>socket,listPending:async()=>[{id:'case1',test:false,assigned:'customer',createdAt:1000,jid:'573111111111@s.whatsapp.net'}]};
 const off=await createEmergencyAdapter(opts);assert.equal(off.enabled,false);assert.deepEqual(await off.tick(),[]);
 opts.env={TARS_INBOX_ALERT_ENABLED:'1',TARS_INBOX_ALERT_JID:'573000000000@s.whatsapp.net'};
 const on=await createEmergencyAdapter(opts);assert.deepEqual(await on.tick(),[]);
 socket={async sendMessage(jid,payload){assert.equal(jid,opts.env.TARS_INBOX_ALERT_JID);assert.ok(payload.text);sends++;}};
 on.contact({test:false,authenticated:true});await on.tick();assert.equal(sends,0);
 t+=25000;await Promise.all(Array.from({length:50},()=>on.tick()));assert.equal(sends,1);
 await (await createEmergencyAdapter(opts)).tick();assert.equal(sends,1);
 console.log('PASS emergency adapter');
 }finally{await fs.rm(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
