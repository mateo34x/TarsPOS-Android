'use strict';
const assert=require('node:assert/strict');
const {createEmergencyAlerts}=require('../emergency-alert');
(async()=>{
 let t=100000, sends=0, fail=false;const records=new Map();
 const store={async reserve(id){if(records.has(id))return false;records.set(id,'pending');return true;},async finish(id,state){records.set(id,state);},async release(id){records.delete(id);}};
 const options={store,adminJid:'573000000000@s.whatsapp.net',now:()=>t,send:async()=>{sends++;if(fail)throw Error('network');}};
 let a=createEmergencyAlerts(options);
 const c={id:'one',test:false,assigned:'customer',createdAt:t,jid:'573111111111@s.whatsapp.net'};
 t+=59999;await a.tick([c]);assert.equal(sends,0);
 t++;a.contact({test:false,authenticated:true});await a.tick([c]);assert.equal(sends,0);
 t+=25000;await a.tick([{...c,test:true},{...c,assigned:'admin'},{...c,jid:options.adminJid}]);assert.equal(sends,0);
 await Promise.all(Array.from({length:50},()=>a.tick([c])));assert.equal(sends,1);
 a=createEmergencyAlerts(options);await a.tick([c]);assert.equal(sends,1);
 fail=true;await a.tick([{...c,id:'two'}]);await a.tick([{...c,id:'two'}]);assert.equal(sends,2);assert.equal(records.get('two'),'uncertain');
 console.log('PASS emergency alert policy');
})().catch(e=>{console.error(e);process.exitCode=1;});
